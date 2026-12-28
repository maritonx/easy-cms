import {
  type Config,
  type EasyCMS,
  EasyCMSError,
  type Endpoint,
  type Plugin,
  ValidationError,
} from '@easy-cms/core'
import { errorText, MEDIA_FOLDERS } from '@easy-cms/core/internal'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { INFO } from './info.js'
import { buildTools, NEVER, type Tool, type ToolOptions } from './tools.js'

export interface McpPluginOptions extends ToolOptions {
  /** Path under the REST API. Default `/mcp`, so the server is at `/api/cms/mcp`. */
  readonly path?: string
  /** Name the assistant sees for this server. Default `easy-cms`. */
  readonly name?: string
  /** Extra guidance for the assistant, e.g. your house style. Added to the built-in notes. */
  readonly instructions?: string
}

const DEFAULT_INSTRUCTIONS = `Tools read and change the content of an Easy CMS site. Each collection has its own tools, named after it (find_posts, create_posts…), and only what this API key allows is listed.
- Collections with drafts: create and update save drafts that visitors don't see. Only publish_<collection> puts a document live; ask before publishing unless you were told to.
- Relationship and upload fields take document ids: find the related document first, or upload a file with upload_media.
- Rich text fields accept plain text (blank lines separate paragraphs).
- Write content when asked to, but don't make up facts. When a tool needs one you weren't given and can't find, such as the reason for closing a ticket, ask for it before calling the tool.
- Deleting cannot be undone.`

/**
 * An MCP server (Streamable HTTP, stateless) for AI assistants such as Claude, Cursor or
 * VS Code. Clients authenticate with an Easy CMS API key and get tools for exactly what the
 * key allows. Needs `apiKeys: true`.
 */
export function mcpPlugin(options: McpPluginOptions = {}): Plugin {
  const plugin: Plugin = (config: Config): Config => {
    if (!config.apiKeys)
      throw new Error('mcpPlugin: set `apiKeys: true`; assistants connect with an API key')
    checkNames(config, options)
    const endpoint: Endpoint = {
      path: options.path ?? '/mcp',
      method: 'post',
      handler: async ({ request, user, context, cms }) => {
        if (!user?.apiKey) {
          return Response.json(
            { errors: [{ message: 'Connect with an API key: Authorization: Bearer ecms_…' }] },
            { status: 401, headers: { 'www-authenticate': 'Bearer' } },
          )
        }
        const tools = buildTools(cms, user, options, context)
        const server = new Server(
          { name: options.name ?? 'easy-cms', version: INFO.version ?? '0.0.0' },
          {
            capabilities: { tools: {} },
            instructions: options.instructions
              ? `${DEFAULT_INSTRUCTIONS}\n\n${options.instructions}`
              : DEFAULT_INSTRUCTIONS,
          },
        )
        server.setRequestHandler(ListToolsRequestSchema, async () => ({
          tools: tools.map(({ name, description, inputSchema, annotations }) => ({
            name,
            description,
            annotations: { ...annotations },
            inputSchema: inputSchema as { type: 'object' },
          })),
        }))
        server.setRequestHandler(CallToolRequestSchema, async (call) => {
          const tool = tools.find((t) => t.name === call.params.name)
          if (!tool)
            return failure(`Unknown tool "${call.params.name}", or this API key may not use it`)
          try {
            const args = (call.params.arguments ?? {}) as Record<string, unknown>
            const result = await tool.run(args)
            const text = JSON.stringify(result ?? null, null, 2)
            const note = await noteOf(cms, tool, args)
            return { content: [text, ...(note ? [note] : [])].map(textBlock) }
          } catch (error) {
            return failure(describe(cms, call.params.name, error))
          }
        })
        // Stateless (no session id generator): a new server and transport per request, answered
        // with plain JSON.
        const transport = new WebStandardStreamableHTTPServerTransport({
          enableJsonResponse: true,
          maxRequestBodySize: maxRequestSize(
            tools.some((t) => t.name === 'upload_media') ? cms.config.upload.maxFileSize : 0,
          ),
        })
        await server.connect(transport)
        try {
          return await transport.handleRequest(request)
        } finally {
          await server.close()
        }
      },
    }
    return { ...config, endpoints: [...(config.endpoints ?? []), endpoint] }
  }
  return Object.assign(plugin, { info: INFO })
}

/** Slugs that don't exist, and tools that would share a name, stop the app from starting. */
function checkNames(config: Config, { collections, globals }: ToolOptions): void {
  // Every app has a media library, also when the config doesn't list it.
  const slugs = new Set([
    'media',
    ...(config.upload?.folders ? [MEDIA_FOLDERS] : []),
    ...(config.collections ?? []).map((c) => c.slug),
  ])
  const globalSlugs = new Set((config.globals ?? []).map((g) => g.slug))
  for (const slug of collections ?? []) {
    if (NEVER.has(slug)) throw new Error(`mcpPlugin: collections: "${slug}" is never offered`)
    if (!slugs.has(slug))
      throw new Error(
        `mcpPlugin: collections: no collection "${slug}"; when a plugin adds it, list mcpPlugin after that plugin`,
      )
  }
  for (const slug of globals ?? [])
    if (!globalSlugs.has(slug))
      throw new Error(
        `mcpPlugin: globals: no global "${slug}"; when a plugin adds it, list mcpPlugin after that plugin`,
      )
  for (const slug of globals ?? globalSlugs)
    if ((collections ?? [...slugs]).includes(`global_${slug}`))
      throw new Error(
        `mcpPlugin: the collection "global_${slug}" and the global "${slug}" would both have a tool "get_global_${slug}"; rename one, or leave one out with \`collections\` or \`globals\``,
      )
}

const textBlock = (text: string) => ({ type: 'text' as const, text })

function failure(text: string) {
  return { isError: true, content: [textBlock(text)] }
}

/** The tool's note. It has done its work by now, so a note that fails doesn't fail the call. */
async function noteOf(cms: EasyCMS, tool: Tool, args: Record<string, unknown>) {
  try {
    return await tool.note?.(args)
  } catch (error) {
    cms.logger.warn(`MCP tool ${tool.name}: no note with its answer: ${errorText(error)}`)
    return undefined
  }
}

/** What a request may hold besides an uploaded file, also the MCP SDK's own limit: 4 MiB. */
const BASE_REQUEST_SIZE = 4 * 1024 * 1024

/** Room for the largest file allowed, which base64 makes a third larger. */
function maxRequestSize(maxFileSize: number): number {
  return BASE_REQUEST_SIZE + Math.ceil(maxFileSize / 3) * 4
}

/**
 * Messages the assistant can act on: field errors in full, other Easy CMS errors by message.
 * Anything else is logged and, in production, not shown, as in the REST API: it can hold
 * addresses or credentials.
 */
function describe(cms: EasyCMS, tool: string, error: unknown): string {
  if (error instanceof ValidationError)
    return `Invalid data: ${error.errors.map((e) => `${e.field}: ${e.message}`).join('; ')}`
  if (error instanceof EasyCMSError && error.status < 500) return error.message
  const text = errorText(error, Number.POSITIVE_INFINITY)
  cms.logger.error(`MCP tool ${tool} failed: ${text}`, { error })
  return process.env.NODE_ENV === 'production'
    ? 'Failed: an error on the server, which its log has'
    : `Failed: ${text}`
}
