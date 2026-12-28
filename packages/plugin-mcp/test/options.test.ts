import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEasyCMS, createRestHandler, defineConfig, type Logger } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type McpPluginOptions, mcpPlugin } from '../src/index.js'
import { INFO } from '../src/info.js'

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

/** A CMS with the plugin's options, and calls to its MCP server over the REST handler. */
async function start(options: McpPluginOptions = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'easy-cms-mcp-options-'))
  const errors: string[] = []
  const logger: Logger = { info() {}, warn() {}, error: (message) => void errors.push(message) }
  const cms = await createEasyCMS(
    defineConfig({
      secret: 'x'.repeat(32),
      db: sqlite({ url: 'file:./cms.db' }),
      apiKeys: true,
      upload: { maxFileSize: 5_000_000, mimeTypes: ['text/plain'] },
      collections: [
        { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
        { slug: 'notes', fields: [{ name: 'text', type: 'text' }] },
        {
          slug: 'broken',
          hooks: {
            beforeChange: [
              () => {
                throw new Error('connect ECONNREFUSED db.internal')
              },
            ],
          },
          fields: [{ name: 'text', type: 'text' }],
        },
        {
          slug: 'tickets',
          fields: [{ name: 'title', type: 'text' }],
          stateMachine: {
            initial: 'open',
            states: { open: {}, closed: {} },
            transitions: {
              close: {
                from: 'open',
                to: 'closed',
                fields: [{ name: 'reason', type: 'text', required: true }],
              },
            },
          },
        },
      ],
      globals: [
        { slug: 'site', fields: [{ name: 'name', type: 'text' }] },
        { slug: 'footer', fields: [{ name: 'text', type: 'text' }] },
      ],
      plugins: [mcpPlugin(options)],
    }),
    { cwd: dir, schema: 'push', logger, scheduler: false },
  )
  cleanups.push(async () => {
    await cms.destroy()
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch {
      // Windows may still hold the SQLite file; the OS cleans temp.
    }
  })
  const admin = await cms.create('users', {
    email: 'admin@x.co',
    password: 'password123',
    role: 'admin',
  })
  const collections = ['posts', 'notes', 'broken', 'tickets', 'media']
  const { key } = await cms.createApiKey({
    name: 'assistant',
    user: admin.id,
    permissions: {
      collections: Object.fromEntries(collections.map((c) => [c, ['read', 'create', 'update']])),
      globals: { site: ['read'], footer: ['read'] },
    },
  })
  const handle = createRestHandler(cms)
  const request = (method: string, params: object = {}, path = '/mcp') =>
    handle(
      new Request(`http://cms.test/api/cms${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      }),
    )
  const rpc = async (method: string, params?: object, path?: string) =>
    (await (await request(method, params, path)).json()).result
  const call = async (name: string, args: object) => {
    const result = await rpc('tools/call', { name, arguments: args })
    return { error: result.isError === true, text: result.content[0].text as string }
  }
  const names = async () =>
    ((await rpc('tools/list')).tools as { name: string }[]).map((t) => t.name).sort()
  const initialize = (path?: string) =>
    rpc(
      'initialize',
      {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      },
      path,
    )
  return { cms, admin, errors, request, call, names, initialize }
}

describe('options', () => {
  it('`path` moves the server', async () => {
    const { request, initialize } = await start({ path: '/assistant' })
    expect((await initialize('/assistant')).serverInfo.name).toBe('easy-cms')
    expect((await request('tools/list', {}, '/mcp')).status).toBe(404)
  })

  it("`name` is the server's name, next to the plugin's version", async () => {
    const { initialize } = await start({ name: 'acme-blog' })
    expect((await initialize()).serverInfo).toEqual({
      name: 'acme-blog',
      version: INFO.version ?? '0.0.0',
    })
  })

  it('without `instructions` the assistant still gets the built-in notes', async () => {
    const { initialize } = await start()
    const { instructions } = await initialize()
    expect(instructions).toContain('ask before publishing')
    expect(instructions).toContain("don't make up facts")
  })

  it('`collections` limits the tools of a key that may do more', async () => {
    const { names } = await start({ collections: ['notes'] })
    expect(await names()).toEqual([
      'create_notes',
      'find_notes',
      'get_global_footer',
      'get_global_site',
      'get_notes',
      'update_notes',
    ])
  })

  it('`globals` limits the globals', async () => {
    const { names } = await start({ collections: [], globals: ['footer'] })
    expect(await names()).toEqual(['get_global_footer'])
  })
})

describe('errors of the server itself', () => {
  it('are logged, and shown outside production', async () => {
    const { call, errors } = await start()
    const failed = await call('create_broken', { data: { text: 'x' } })
    expect(failed).toEqual({ error: true, text: 'Failed: connect ECONNREFUSED db.internal' })
    expect(errors).toEqual(['MCP tool create_broken failed: connect ECONNREFUSED db.internal'])
  })

  it('are only logged in production; what the assistant can fix is still said', async () => {
    const { call, errors } = await start()
    vi.stubEnv('NODE_ENV', 'production')
    const failed = await call('create_broken', { data: { text: 'x' } })
    expect(failed.error).toBe(true)
    expect(failed.text).not.toContain('db.internal')
    expect(errors).toHaveLength(1)
    expect((await call('get_posts', { id: 999 })).text).toBe('No posts document with id 999')
    expect(errors).toHaveLength(1)
  })
})

describe('upload_media', () => {
  const file = (bytes: number) => Buffer.alloc(bytes, 'a').toString('base64')

  it('takes a file of `upload.maxFileSize`, and says when one is larger', async () => {
    const { call } = await start()
    const uploaded = await call('upload_media', { filename: 'a.txt', base64: file(5_000_000) })
    expect(uploaded.error).toBe(false)
    expect(JSON.parse(uploaded.text).filesize).toBe(5_000_000)
    expect(await call('upload_media', { filename: 'b.txt', base64: file(5_000_001) })).toEqual({
      error: true,
      text: 'File is larger than 5000000 bytes',
    })
  })

  it('refuses a request far over the limit', async () => {
    const { request } = await start()
    const response = await request('tools/call', {
      name: 'upload_media',
      arguments: { filename: 'c.txt', base64: file(10_000_000) },
    })
    expect(response.status).toBe(413)
  })

  it('keeps the smaller limit where files are not offered', async () => {
    const { request } = await start({ collections: ['posts'] })
    const response = await request('tools/call', {
      name: 'create_posts',
      arguments: { data: { title: file(4_000_000) } },
    })
    expect(response.status).toBe(413)
  })
})

it("transition_ passes the transition's input", async () => {
  const { cms, call } = await start()
  const { id } = await cms.create('tickets', { title: 'Typo' })
  const without = await call('transition_tickets', { id, transition: 'close' })
  expect(without).toMatchObject({ error: true, text: expect.stringContaining('reason') })
  const closed = await call('transition_tickets', {
    id,
    transition: 'close',
    input: { reason: 'Fixed' },
  })
  expect(closed.error).toBe(false)
  expect((await cms.findById('tickets', id))?.state).toBe('closed')
})
