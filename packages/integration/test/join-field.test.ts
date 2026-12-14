import {
  type AdminSchema,
  type AuthUser,
  ConfigError,
  createRestHandler,
  defineConfig,
  resolveConfig,
} from '@easy-cms/core'
import { generateTypes } from '@easy-cms/core/internal'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

const ann: AuthUser = { id: 1, email: 'ann@x.co', role: 'editor' }
const bob: AuthUser = { id: 2, email: 'bob@x.co', role: 'editor' }

const config = defineConfig({
  secret: SECRET,
  db: db(),
  collections: [
    {
      slug: 'deals',
      access: { read: () => true, create: () => true, update: () => true },
      fields: [
        { name: 'name', type: 'text' },
        { name: 'activities', type: 'join', collection: 'activities', on: 'deal', limit: 2 },
        {
          name: 'secret',
          type: 'join',
          collection: 'activities',
          on: 'deal',
          access: { read: () => false },
        },
        { name: 'tagged', type: 'join', collection: 'activities', on: 'deals', sort: 'note' },
      ],
    },
    {
      slug: 'activities',
      access: {
        // Each salesperson reads their own; trusted calls read all.
        read: ({ user }) => (user ? { owner: { equals: user.id } } : false),
        create: () => true,
      },
      fields: [
        { name: 'note', type: 'text' },
        { name: 'owner', type: 'number' },
        { name: 'deal', type: 'relationship', to: 'deals', index: true },
        { name: 'deals', type: 'relationship', to: 'deals', hasMany: true },
      ],
    },
  ],
})

async function seed() {
  const cms = await open(config)
  const deal = await cms.create('deals', { name: 'Big' })
  const other = await cms.create('deals', { name: 'Small' })
  // Created one after another: newest first is c, b, a.
  for (const [note, owner] of [
    ['a', 1],
    ['b', 2],
    ['c', 1],
  ] as const)
    await cms.create('activities', { note, owner, deal: deal.id, deals: [deal.id, other.id] })
  await cms.create('activities', { note: 'elsewhere', owner: 1, deal: other.id })
  return { cms, deal, other }
}

const notes = (value: unknown) =>
  (value as { docs: { note: string }[] }).docs.map((doc) => doc.note)

describe('join fields (ADR-0082)', () => {
  it('list the documents pointing here on single reads: newest first, up to limit', async () => {
    const { cms, deal } = await seed()
    const doc = (await cms.findById('deals', deal.id)) as Record<string, unknown>
    expect(doc.activities).toEqual({
      docs: [expect.objectContaining({ note: 'c' }), expect.objectContaining({ note: 'b' })],
      hasNextPage: true,
      totalDocs: 3,
    })
    // Its documents are read at depth 0: their relationships are ids.
    expect((doc.activities as { docs: { deal: unknown }[] }).docs[0]?.deal).toBe(deal.id)
    // A hasMany relationship, and a sort of the join's own.
    expect(notes(doc.tagged)).toEqual(['a', 'b', 'c'])
    await cms.destroy()
  })

  it('are not filled by find, nor at depth 0', async () => {
    const { cms, deal } = await seed()
    const found = await cms.find('deals', {})
    expect(found.docs[0]).not.toHaveProperty('activities')
    expect(await cms.findById('deals', deal.id, { depth: 0 })).not.toHaveProperty('activities')
    await cms.destroy()
  })

  it('read as the caller: only what they may read, counted after access', async () => {
    const { cms, deal } = await seed()
    const asAnn = (await cms.findById('deals', deal.id, {
      overrideAccess: false,
      user: ann,
    })) as Record<string, unknown>
    expect(asAnn.activities).toMatchObject({ hasNextPage: false, totalDocs: 2 })
    expect(notes(asAnn.activities)).toEqual(['c', 'a'])
    const asBob = (await cms.findById('deals', deal.id, {
      overrideAccess: false,
      user: bob,
    })) as Record<string, unknown>
    expect(notes(asBob.activities)).toEqual(['b'])
    // Visitors may not read activities at all: an empty list, and no count of what is hidden.
    const asVisitor = (await cms.findById('deals', deal.id, { overrideAccess: false })) as Record<
      string,
      unknown
    >
    expect(asVisitor.activities).toEqual({ docs: [], hasNextPage: false, totalDocs: 0 })
    // The join field's own read access.
    expect(asAnn).not.toHaveProperty('secret')
    await cms.destroy()
  })

  it('come with GET /:id, and values sent for them are dropped', async () => {
    const { cms, deal } = await seed()
    const handle = createRestHandler(cms)
    const read = (await (
      await handle(new Request(`http://cms.test/api/cms/deals/${deal.id}`))
    ).json()) as Record<string, unknown>
    // A visitor: activities need a user.
    expect(read.activities).toEqual({ docs: [], hasNextPage: false, totalDocs: 0 })
    const response = await handle(
      new Request('http://cms.test/api/cms/deals', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'New', activities: { docs: [{ note: 'x' }] } }),
      }),
    )
    const body = (await response.json()) as { doc?: Record<string, unknown> }
    const created = body.doc ?? (body as Record<string, unknown>)
    expect(created).not.toHaveProperty('activities')
    expect((await cms.find('activities', {})).totalDocs).toBe(4)
    await cms.destroy()
  })

  it('reach the admin with what it needs to list them, where they were placed', async () => {
    const cms = await open(config)
    await cms.create('users', { email: 'admin@x.co', password: 'password123', role: 'admin' })
    const { token } = await cms.auth.login({ email: 'admin@x.co', password: 'password123' })
    const handle = createRestHandler(cms)
    const schema = (await (
      await handle(
        new Request('http://cms.test/api/cms/admin/ui/schema', {
          headers: { authorization: `Bearer ${token}` },
        }),
      )
    ).json()) as AdminSchema
    const fields = schema.collections.find((c) => c.slug === 'deals')?.fields ?? []
    // `secret` may not be read: left out.
    expect(fields.map((f) => f.name)).toEqual(['name', 'activities', 'tagged'])
    expect(fields[1]).toMatchObject({
      type: 'join',
      readOnly: true,
      noFilter: true,
      join: { collection: 'activities', on: 'deal', sort: '-createdAt', limit: 2 },
    })
    expect(fields[2]?.join).toMatchObject({ on: 'deals', sort: 'note', limit: 10 })
    await cms.destroy()
  })

  it("can't be filtered or sorted by", async () => {
    const { cms } = await seed()
    await expect(
      cms.find('deals', { where: { activities: { exists: true } } as never }),
    ).rejects.toThrow(/"activities" can't be filtered or sorted by: it is a join field/)
    await expect(cms.find('deals', { sort: '-activities' as never })).rejects.toThrow(/join field/)
    await cms.destroy()
  })

  it('are optional in the generated types, typed with the other collection', async () => {
    const types = generateTypes(await resolveConfig(config))
    expect(types).toContain(
      'activities?: { docs: Activity[]; hasNextPage: boolean; totalDocs: number }',
    )
  })

  it('are checked: top level of a collection, and `on` a relationship back to it', async () => {
    const base = { secret: SECRET, db: db() }
    const notes = {
      slug: 'notes',
      fields: [
        { name: 'text', type: 'text' },
        { name: 'deal', type: 'relationship', to: 'deals' },
        { name: 'about', type: 'relationship', to: ['deals', 'notes'] },
        { name: 'other', type: 'relationship', to: 'notes' },
        { name: 'local', type: 'relationship', to: 'deals', localized: true },
      ],
    }
    const withDeals = (fields: unknown[], extra: object = {}) =>
      resolveConfig(
        defineConfig({
          ...base,
          localization: { locales: ['en', 'th'], defaultLocale: 'en' },
          collections: [{ slug: 'deals', fields: fields as never }, notes as never],
          ...extra,
        }),
      )
    const join = (options: object) => [
      { name: 'name', type: 'text' },
      { name: 'notes', type: 'join', collection: 'notes', on: 'deal', ...options },
    ]
    await expect(withDeals(join({}))).resolves.toBeDefined()
    await expect(withDeals(join({ collection: 'nope' }))).rejects.toThrow(
      /deals\.fields\.notes\.collection.*unknown collection "nope"/,
    )
    await expect(withDeals(join({ on: 'missing' }))).rejects.toThrow(
      /"notes" has no top-level field "missing"/,
    )
    await expect(withDeals(join({ on: 'text' }))).rejects.toThrow(
      /must be a relationship of "notes" to "deals" only \(got text\)/,
    )
    await expect(withDeals(join({ on: 'about' }))).rejects.toThrow(/to "deals" only/)
    await expect(withDeals(join({ on: 'other' }))).rejects.toThrow(/to "deals" only/)
    await expect(withDeals(join({ on: 'local' }))).rejects.toThrow(/is localized/)
    await expect(withDeals(join({ limit: 0 }))).rejects.toThrow(/limit.*1 to 100/)
    await expect(withDeals(join({ limit: 101 }))).rejects.toThrow(/limit.*1 to 100/)
    await expect(withDeals(join({ sort: '-nope' }))).rejects.toThrow(
      /sort.*no top-level field "nope"/,
    )
    await expect(withDeals(join({ sort: '-text' }))).resolves.toBeDefined()
    await expect(withDeals(join({ required: true }))).rejects.toThrow(
      /required.*no effect on a join field/,
    )
    await expect(
      withDeals([
        { name: 'name', type: 'text' },
        {
          name: 'g',
          type: 'group',
          fields: [
            { name: 'x', type: 'text' },
            { name: 'notes', type: 'join', collection: 'notes', on: 'deal' },
          ],
        },
      ]),
    ).rejects.toThrow(/g\.fields\.notes.*can't be inside a group/)
    await expect(
      withDeals([{ name: 'name', type: 'text' }], {
        globals: [
          {
            slug: 'site',
            fields: [
              { name: 'title', type: 'text' },
              { name: 'notes', type: 'join', collection: 'notes', on: 'deal' },
            ],
          },
        ],
      }),
    ).rejects.toThrow(ConfigError)
  })
})
