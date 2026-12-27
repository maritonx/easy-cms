import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type Config,
  createEasyCMS,
  defineConfig,
  resolveConfig,
  silentLogger,
} from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as entry from '../src/index.js'
import { type McpPluginOptions, mcpPlugin } from '../src/index.js'
import { buildTools, type Tool } from '../src/tools.js'

const base = {
  secret: 'x'.repeat(32),
  db: sqlite({ url: 'file:./cms.db' }),
  apiKeys: true,
  localization: { locales: ['th', 'en'] },
  upload: { mimeTypes: ['text/plain'] },
  collections: [
    { slug: 'media', fields: [{ name: 'credit', type: 'text', localized: true }] },
    {
      slug: 'posts',
      drafts: true,
      versions: true,
      fields: [
        { name: 'title', type: 'text' },
        { name: 'internal', type: 'text', hidden: true },
        { name: 'seo', type: 'group', fields: [{ name: 'description', type: 'text' }] },
        { name: 'links', type: 'array', fields: [{ name: 'url', type: 'text' }] },
        {
          name: 'layout',
          type: 'blocks',
          blocks: [{ slug: 'quote', fields: [{ name: 'text', type: 'text' }] }],
        },
      ],
    },
    {
      slug: 'tickets',
      fields: [{ name: 'title', type: 'text' }],
      stateMachine: {
        initial: 'open',
        states: { open: {}, closed: {} },
        transitions: {
          close: { from: 'open', to: 'closed', fields: [{ name: 'reason', type: 'text' }] },
        },
      },
    },
  ],
  globals: [{ slug: 'site', fields: [{ name: 'name', type: 'text' }] }],
} satisfies Config

let dir: string
let cms: Awaited<ReturnType<typeof createEasyCMS>>
let tools: Tool[]
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'easy-cms-mcp-strict-'))
  cms = (await createEasyCMS(defineConfig({ ...base, plugins: [mcpPlugin()] }), {
    cwd: dir,
    schema: 'push',
    logger: silentLogger,
    scheduler: false,
  })) as unknown as typeof cms
  const admin = await cms.create('users', {
    email: 'admin@x.co',
    password: 'password123',
    role: 'admin',
  })
  tools = buildTools(cms, admin as never)
})
afterAll(async () => {
  await cms.destroy()
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {
    // Windows may still hold the SQLite file; the OS cleans temp.
  }
})

const run = async (name: string, args: Record<string, unknown> = {}) => {
  const tool = tools.find((t) => t.name === name)
  if (!tool) throw new Error(`no tool ${name}`)
  return (await tool.run(args)) as Record<string, unknown>
}

describe('arguments a tool does not have', () => {
  it('are refused by name', async () => {
    await expect(run('find_posts', { filter: {} })).rejects.toThrow(
      'Invalid arguments: filter: unknown (use: where, sort, limit, page, locale)',
    )
    await expect(run('publish_global_site')).rejects.toThrow('no tool')
    await expect(run('find_posts', { where: '{"title":"x"}' })).rejects.toThrow(
      'where: must be an object',
    )
  })

  it('are refused in fields, at every level, and nothing is saved', async () => {
    const { id } = await run('create_posts', { data: { title: 'A' } })
    const update = (data: unknown) => run('update_posts', { id, data })
    await expect(update({ title: 'B', titel: 'x' })).rejects.toThrow(
      'Invalid arguments: data.titel: unknown (use: title, seo, links, layout)',
    )
    await expect(update('{"title":"B"}')).rejects.toThrow('data: must be an object')
    await expect(update({ title: 'B', seo: { desc: 'x' } })).rejects.toThrow('data.seo.desc')
    await expect(update({ links: [{ url: '/' }, { href: '/' }] })).rejects.toThrow(
      'data.links[1].href: unknown (use: id, url)',
    )
    await expect(update({ layout: [{ blockType: 'quote', txt: 'x' }] })).rejects.toThrow(
      'data.layout[0].txt',
    )
    // A hidden field is as unknown as one that doesn't exist.
    await expect(update({ internal: 'x' })).rejects.toThrow('data.internal: unknown')
    await expect(update({ status: 'published' })).rejects.toThrow('publish_posts does it')
    expect(await run('get_posts', { id })).toMatchObject({ title: 'A', status: 'draft' })
  })

  it('leaves what is right alone, also rows and blocks as they were read', async () => {
    const { id } = await run('create_posts', {
      data: {
        title: 'C',
        seo: null,
        links: [{ url: '/' }],
        layout: [{ blockType: 'quote', text: 'Hi' }],
      },
    })
    const { links, layout } = await run('get_posts', { id })
    const saved = await run('update_posts', { id, data: { links, layout }, locale: 'en' })
    expect(saved).toMatchObject({ links, layout })
  })

  it('says what is missing', async () => {
    await expect(run('get_posts')).rejects.toThrow('Invalid arguments: id: is required')
    await expect(run('update_posts', { id: 1 })).rejects.toThrow('data: is required')
  })

  it("covers a transition's input, and points to it for the state", async () => {
    const { id } = await run('create_tickets', { data: { title: 'T' } })
    await expect(run('update_tickets', { id, data: { state: 'closed' } })).rejects.toThrow(
      'transition_tickets does it',
    )
    const close = (input: unknown) => run('transition_tickets', { id, transition: 'close', input })
    await expect(close({ why: 'x' })).rejects.toThrow('input.why: unknown (use: reason)')
    await expect(run('transition_tickets', { id, transition: 'burn' })).rejects.toThrow()
    expect(await close({ reason: 'x' })).toMatchObject({ state: 'closed' })
  })
})

describe('upload_media', () => {
  const base64 = Buffer.from('hello').toString('base64')

  it("takes the media document's own fields, by language", async () => {
    const { id } = await run('upload_media', {
      filename: 'a.txt',
      base64,
      data: { alt: 'A', credit: 'Ann' },
      locale: 'en',
    })
    expect(await run('get_media', { id, locale: 'all' })).toMatchObject({
      alt: 'A',
      filesize: 5,
      credit: { en: 'Ann' },
    })
  })

  it('refuses the old shape, what the file decides, and what is not base64', async () => {
    const upload = (args: object) => run('upload_media', { filename: 'a.txt', ...args })
    await expect(upload({ data: base64, alt: 'A' })).rejects.toThrow(
      'base64: is required; data: must be an object; alt: unknown',
    )
    await expect(upload({ base64, data: { mimeType: 'text/html' } })).rejects.toThrow(
      'data.mimeType: unknown (use: alt, credit)',
    )
    await expect(upload({ base64: `data:text/plain;base64,${base64}` })).rejects.toThrow(
      'without a "data:" prefix',
    )
  })
})

it('tells the client what each tool may do', () => {
  const hints = Object.fromEntries(
    tools.map(({ name, annotations: a }) => [
      name,
      a.readOnlyHint ? 'reads' : a.destructiveHint ? 'changes' : 'adds',
    ]),
  )
  expect(hints).toEqual({
    find_media: 'reads',
    get_media: 'reads',
    update_media: 'changes',
    delete_media: 'changes',
    upload_media: 'adds',
    find_posts: 'reads',
    get_posts: 'reads',
    create_posts: 'adds',
    // Drafts with versions: the live page stays until publish_posts.
    update_posts: 'adds',
    delete_posts: 'changes',
    publish_posts: 'changes',
    unpublish_posts: 'changes',
    find_tickets: 'reads',
    get_tickets: 'reads',
    create_tickets: 'adds',
    update_tickets: 'changes',
    transition_tickets: 'changes',
    delete_tickets: 'changes',
    get_global_site: 'reads',
    update_global_site: 'changes',
  })
})

describe('config', () => {
  const resolve = (options: McpPluginOptions, extra: Partial<Config> = {}) =>
    resolveConfig({ ...base, ...extra, plugins: [mcpPlugin(options)] } as Config)

  it('names a collection or global that does not exist', async () => {
    await expect(resolve({ collections: ['post'] })).rejects.toThrow('no collection "post"')
    await expect(resolve({ globals: ['sites'] })).rejects.toThrow('no global "sites"')
    await expect(resolve({ collections: ['users'] })).rejects.toThrow('"users" is never offered')
    await resolve({ collections: ['posts', 'media'], globals: ['site'] })
    // The media library is there without being listed.
    await resolve({ collections: ['media'] }, { collections: [] })
    await resolve({ collections: ['media-folders'] }, { upload: { folders: true } })
  })

  it('refuses two tools of the same name, unless one is left out', async () => {
    const collections = [{ slug: 'global_site', fields: [{ name: 'a', type: 'text' }] }]
    const extra = { collections } as Partial<Config>
    await expect(resolve({}, extra)).rejects.toThrow('would both have a tool "get_global_site"')
    await resolve({ globals: [] }, extra)
    await resolve({ collections: ['media'] }, extra)
  })

  it('exports only the plugin', () => {
    expect(Object.keys(entry)).toEqual(['mcpPlugin'])
  })
})
