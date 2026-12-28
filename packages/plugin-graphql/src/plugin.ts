import { writeFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import {
  type CliCommand,
  type Config,
  ConfigError,
  definePlugin,
  type EasyCMS,
  type Endpoint,
  type Plugin,
  type ResolvedConfig,
  resolveConfig,
} from '@easy-cms/core'
import { API_KEYS, checkRenamedOptions, INTERNAL_COLLECTIONS } from '@easy-cms/core/internal'
import { type GraphQLSchema, printSchema, validateSchema } from 'graphql'
import { DEFAULT_DOCUMENTS } from './context.js'
import { handleGraphQL } from './http.js'
import { INFO } from './info.js'
import { DEFAULT_DEPTH } from './limits.js'
import { buildGraphQLSchema, checkNames, type SchemaOptions } from './schema.js'

export interface GraphQLPluginOptions extends SchemaOptions {
  /** Path under the REST API. Default `/graphql`, so the endpoint is `/api/cms/graphql`. */
  readonly path?: string
  readonly limits?: {
    /** Most levels of fields in one query. Default 7. */
    readonly depth?: number
    /** Most documents one request loads, relationships included. Default 2000. */
    readonly documents?: number
  }
  /**
   * Let clients read the schema (`__schema`), as GraphiQL and codegen against the endpoint do.
   * Default: outside production. `easy-cms generate:graphql` writes the schema for codegen anyway.
   */
  readonly introspection?: boolean
  /**
   * GraphiQL for browsers that open the endpoint. Default: outside production
   * (`NODE_ENV !== 'production'`).
   */
  readonly graphiql?: boolean
}

/** Every option, `limits` and `names` inside too: a misspelled one stops the app. */
const OPTIONS: Readonly<Record<keyof GraphQLPluginOptions, true>> = {
  path: true,
  names: true,
  collections: true,
  globals: true,
  limits: true,
  introspection: true,
  graphiql: true,
  extend: true,
}
const LIMITS = ['depth', 'documents']
const NAMES = ['type', 'one', 'many']

function checkOptions(options: GraphQLPluginOptions): void {
  const unknown = (keys: object | undefined, known: readonly string[], at = '') => {
    for (const key of Object.keys(keys ?? {}))
      if (!known.includes(key))
        throw new Error(`graphqlPlugin: no option "${at}${key}" (there are: ${known.join(', ')})`)
  }
  unknown(options, Object.keys(OPTIONS))
  unknown(options.limits, LIMITS, 'limits.')
  for (const [slug, names] of Object.entries(options.names ?? {}))
    unknown(names, NAMES, `names.${slug}.`)
  for (const [name, limit] of Object.entries(options.limits ?? {}))
    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0))
      throw new Error(`graphqlPlugin: limits.${name} must be a whole number, 1 or more`)
}

/** Slugs that don't exist stop the app, rather than leave something out without a word. */
function checkSlugs(config: Config, options: GraphQLPluginOptions): void {
  const collections = allCollections(config)
  const globals = new Set((config.globals ?? []).map((g) => g.slug))
  const after = 'when a plugin adds it, list graphqlPlugin after that plugin'
  for (const slug of options.collections ?? []) {
    if (NEVER.has(slug))
      throw new Error(`graphqlPlugin: collections: "${slug}" is never in the schema`)
    if (!collections.has(slug))
      throw new Error(`graphqlPlugin: collections: no collection "${slug}"; ${after}`)
  }
  for (const slug of options.globals ?? [])
    if (!globals.has(slug)) throw new Error(`graphqlPlugin: globals: no global "${slug}"; ${after}`)
  for (const slug of Object.keys(options.names ?? {}))
    if (!collections.has(slug) && !globals.has(slug))
      throw new Error(`graphqlPlugin: names: no collection or global "${slug}"; ${after}`)
}

const NEVER: ReadonlySet<string> = new Set([...INTERNAL_COLLECTIONS, API_KEYS])

/** The config's collections and the built-in ones, which are added to it later. */
function allCollections(config: Config): Set<string> {
  return new Set([
    'users',
    'media',
    ...(config.upload?.folders === true ? ['media-folders'] : []),
    ...(config.collections ?? []).map((c) => c.slug),
  ])
}

/**
 * Builds the schema once as the app starts, so a mistake in `extend` or two types of one name
 * show then and not in the first request. Plugins after this one may still add to the config:
 * when it isn't complete yet, the schema is checked on first use.
 */
async function checkSchema(config: Config, options: GraphQLPluginOptions): Promise<void> {
  let complete: ResolvedConfig
  try {
    complete = await resolveConfig({ ...config, plugins: [] })
  } catch (error) {
    // Reported by Easy CMS itself, with everything else that is wrong in the config.
    if (error instanceof ConfigError) return
    throw error
  }
  const problems = validateSchema(buildGraphQLSchema(complete, options))
  if (problems.length > 0)
    throw new Error(
      `graphqlPlugin: the schema is not valid:\n${problems.map((p) => `  • ${p.message}`).join('\n')}`,
    )
}

/** Slugs the schema will have, from a config before the built-in collections are added. */
function plannedSlugs(config: Config, options: GraphQLPluginOptions) {
  const only = (list: readonly string[] | undefined) => (slug: string) =>
    list === undefined || list.includes(slug)
  return {
    collections: [...allCollections(config)]
      .filter((slug) => !NEVER.has(slug))
      .filter(only(options.collections)),
    globals: (config.globals ?? []).map((g) => g.slug).filter(only(options.globals)),
  }
}

/**
 * A GraphQL API at `/api/cms/graphql`: a type per collection and global, queries and mutations
 * through the Local API with the same access rules as REST (sessions, Bearer tokens and API
 * keys), batched relationship loading, and limits on depth and documents per request.
 */
export function graphqlPlugin(options: GraphQLPluginOptions = {}): Plugin {
  checkRenamedOptions('graphqlPlugin', options, {
    exclude: 'collections (and `globals`): the ones in the schema, not the ones left out',
  })
  checkOptions(options)
  return definePlugin(async (config: Config): Promise<Config> => {
    checkSlugs(config, options)
    // Clashing names stop the app from starting; plugins after this one are checked on first use.
    const planned = plannedSlugs(config, options)
    const machines = (config.collections ?? []).filter((c) => c.stateMachine).map((c) => c.slug)
    checkNames(planned.collections, planned.globals, options.names, new Set(machines))
    await checkSchema(config, options)

    const schemas = new WeakMap<ResolvedConfig, GraphQLSchema>()
    const schemaOf = (cms: EasyCMS) => {
      let schema = schemas.get(cms.config)
      if (!schema) {
        schema = buildGraphQLSchema(cms.config, options)
        schemas.set(cms.config, schema)
      }
      return schema
    }
    const handler: Endpoint['handler'] = (args) =>
      handleGraphQL(args, {
        schema: schemaOf(args.cms),
        depth: options.limits?.depth ?? DEFAULT_DEPTH,
        documents: options.limits?.documents ?? DEFAULT_DOCUMENTS,
        introspection: options.introspection ?? process.env.NODE_ENV !== 'production',
        graphiql: options.graphiql ?? process.env.NODE_ENV !== 'production',
      })
    const path = options.path ?? '/graphql'

    const generate: CliCommand = {
      name: 'generate:graphql',
      description: 'Write the GraphQL schema (SDL) to a file, for codegen',
      help: `Usage: easy-cms generate:graphql [file] [options]

Writes the schema of the GraphQL API (graphqlPlugin) as SDL, for GraphQL Code Generator and
other tools. Default file: schema.graphql. Opens the database like the other commands.
`,
      run: async ({ cms, args, log }) => {
        const out = args[0] ?? 'schema.graphql'
        const file = isAbsolute(out) ? out : resolve(cms.cwd, out)
        await writeFile(file, `${printSchema(schemaOf(cms))}\n`)
        log(`Wrote ${file}`)
        return 0
      },
    }

    return {
      ...config,
      endpoints: [
        ...(config.endpoints ?? []),
        { path, method: 'get', handler },
        { path, method: 'post', handler },
      ],
      cliCommands: [...(config.cliCommands ?? []), generate],
    }
  }, INFO)
}
