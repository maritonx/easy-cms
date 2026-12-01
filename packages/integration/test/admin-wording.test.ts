import {
  type AdminNavNode,
  type AdminSchema,
  type Config,
  createRestHandler,
  defineConfig,
} from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

// An admin that reads as the system it runs (ADR-0078, #525): the config's texts and brand in
// the schema, and the media library where the config puts it.

async function schemaOf(config: Config): Promise<AdminSchema> {
  const cms = await open(config)
  try {
    await cms.create('users', { email: 'admin@x.co', password: 'password123', role: 'admin' })
    const { token } = await cms.auth.login({ email: 'admin@x.co', password: 'password123' })
    const response = await createRestHandler(cms)(
      new Request('http://cms.test/api/cms/admin/ui/schema', {
        headers: { authorization: `Bearer ${token}` },
      }),
    )
    return (await response.json()) as AdminSchema
  } finally {
    await cms.destroy()
  }
}

const slugsIn = (nodes: readonly AdminNavNode[]): string[] =>
  nodes.flatMap((n) =>
    n.kind === 'group' ? slugsIn(n.items) : n.kind === 'collection' ? [n.slug] : [],
  )
const top = (nodes: readonly AdminNavNode[]) =>
  nodes.flatMap((n) => (n.kind === 'collection' ? [n.slug] : []))
const group = (nodes: readonly AdminNavNode[], id: string) =>
  nodes.find((n) => n.kind === 'group' && n.id === id) as
    | Extract<AdminNavNode, { kind: 'group' }>
    | undefined

const deals = { slug: 'deals', fields: [{ name: 'name', type: 'text' as const }] }

describe('the admin for any system (#525)', () => {
  it("sends the config's texts and brand with the schema", async () => {
    const schema = await schemaOf(
      defineConfig({
        secret: SECRET,
        db: db(),
        admin: {
          brand: { name: 'Acme Sales', color: '#1d4ed8' },
          messages: { th: { 'dashboard.subtitle': 'งานของทีมขายวันนี้' } },
        },
        collections: [deals],
      }),
    )
    expect(schema.brand).toEqual({ name: 'Acme Sales', color: '#1d4ed8' })
    expect(schema.messages).toEqual({ th: { 'dashboard.subtitle': 'งานของทีมขายวันนี้' } })

    const plain = await schemaOf(defineConfig({ secret: SECRET, db: db(), collections: [deals] }))
    expect(plain.brand).toEqual({})
    expect(plain.messages).toBeUndefined()
  })

  it('keeps the media library on its own by default, and where the config puts it', async () => {
    const byDefault = await schemaOf(
      defineConfig({ secret: SECRET, db: db(), collections: [deals] }),
    )
    expect(top(byDefault.nav)).toEqual(['media'])

    const inSettings = await schemaOf(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [deals, { slug: 'media', admin: { group: 'settings' }, fields: [] }],
      }),
    )
    expect(top(inSettings.nav)).toEqual([])
    expect(slugsIn(group(inSettings.nav, 'settings')?.items ?? [])).toContain('media')

    const hidden = await schemaOf(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [deals, { slug: 'media', admin: { group: false }, fields: [] }],
      }),
    )
    expect(slugsIn(hidden.nav)).not.toContain('media')
    // Still there for fields that upload.
    expect(hidden.collections.some((c) => c.slug === 'media')).toBe(true)
  })

  it('checks admin.messages in the config', async () => {
    const bad = (messages: unknown) =>
      open(
        defineConfig({
          secret: SECRET,
          db: db(),
          admin: { messages: messages as never },
          collections: [deals],
        }),
      )
    await expect(bad({ de: { 'list.new': 'Neu' } })).rejects.toThrow(
      /admin\.messages\.de: is not a language of the admin/,
    )
    await expect(bad({ th: 'ภาษาไทย' })).rejects.toThrow(/admin\.messages\.th: must be an object/)
    await expect(bad({ en: { 'list.new': 3 } })).rejects.toThrow(
      /admin\.messages\.en\.list\.new: must be a string/,
    )
  })
})
