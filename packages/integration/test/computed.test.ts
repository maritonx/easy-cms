import {
  type CollectionConfig,
  ConfigError,
  createRestHandler,
  defineConfig,
  QueryError,
  resolveConfig,
} from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

type Row = { price?: number; qty?: number; lineTotal?: number }
const num = (value: unknown) => (typeof value === 'number' ? value : 0)

const quotes = (discountFormula: (d: Record<string, unknown>) => number): CollectionConfig => ({
  slug: 'quotes',
  access: { read: () => true, create: () => true, update: () => true },
  fields: [
    { name: 'title', type: 'text' },
    {
      name: 'items',
      type: 'array',
      fields: [
        { name: 'price', type: 'number' },
        { name: 'qty', type: 'number' },
        {
          name: 'lineTotal',
          type: 'number',
          computed: {
            mode: 'stored',
            deps: ['price', 'qty'],
            compute: ({ siblingData }) => num(siblingData.price) * num(siblingData.qty),
          },
        },
      ],
    },
    { name: 'discount', type: 'number' },
    // Declared before `subtotal`, which it depends on: worked out after it all the same.
    {
      name: 'total',
      type: 'number',
      index: true,
      computed: {
        mode: 'stored',
        deps: ['subtotal', 'discount'],
        compute: ({ data }) => num(data.subtotal) - discountFormula(data),
      },
    },
    {
      name: 'subtotal',
      type: 'number',
      computed: {
        mode: 'stored',
        deps: ['items'],
        compute: ({ data }) =>
          ((data.items ?? []) as Row[]).reduce((sum, row) => sum + num(row.lineTotal), 0),
      },
    },
    {
      name: 'label',
      type: 'text',
      computed: {
        mode: 'virtual',
        deps: ['title', 'total'],
        compute: ({ data }) => `${data.title ?? ''}: ${data.total}`,
      },
    },
    {
      name: 'meta',
      type: 'group',
      fields: [
        { name: 'first', type: 'text' },
        { name: 'last', type: 'text' },
        {
          name: 'full',
          type: 'text',
          computed: {
            mode: 'stored',
            deps: ['first', 'last'],
            compute: ({ siblingData }) =>
              [siblingData.first, siblingData.last].filter(Boolean).join(' ') || null,
          },
        },
      ],
    },
  ],
})

const config = (discount = (d: Record<string, unknown>) => num(d.discount)) =>
  defineConfig({
    secret: SECRET,
    db: db(),
    collections: [quotes(discount)],
    globals: [
      {
        slug: 'pricing',
        access: { read: () => true, update: () => true },
        fields: [
          { name: 'base', type: 'number' },
          {
            name: 'withTax',
            type: 'number',
            computed: {
              mode: 'stored',
              deps: ['base'],
              compute: ({ data }) => num(data.base) * 1.07,
            },
          },
        ],
      },
    ],
  })

const input = {
  title: 'Q1',
  items: [
    { price: 100, qty: 2 },
    { price: 50, qty: 1 },
  ],
  discount: 30,
  meta: { first: 'Ada', last: 'Lovelace' },
}

describe('computed fields (ADR-0075)', () => {
  it('works stored values out on create and update, rows first, in dependency order', async () => {
    const cms = await open(config())
    const created = (await cms.create('quotes', input)) as Record<string, unknown>
    expect((created.items as Row[]).map((r) => r.lineTotal)).toEqual([200, 50])
    expect(created).toMatchObject({ subtotal: 250, total: 220, meta: { full: 'Ada Lovelace' } })

    const updated = (await cms.update('quotes', created.id as number, {
      items: [{ price: 10, qty: 3 }],
    })) as Record<string, unknown>
    expect(updated).toMatchObject({ subtotal: 30, total: 0 })
    // Read back from the database, not only from the save's result.
    expect(await cms.findById('quotes', created.id as number)).toMatchObject({
      subtotal: 30,
      total: 0,
    })
    await cms.destroy()
  })

  it('drops values sent for computed fields', async () => {
    const cms = await open(config())
    const created = (await cms.create('quotes', {
      ...input,
      total: 999,
      subtotal: 1,
      label: 'nope',
      items: [{ price: 1, qty: 1, lineTotal: 500 }],
    } as never)) as Record<string, unknown>
    expect(created).toMatchObject({ subtotal: 1, total: -29, label: 'Q1: -29' })
    expect((created.items as Row[])[0]?.lineTotal).toBe(1)

    const handle = createRestHandler(cms)
    const response = await handle(
      new Request(`http://cms.test/api/cms/quotes/${created.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ total: 5, discount: 0 }),
      }),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ total: 1 })
    await cms.destroy()
  })

  it('filters and sorts by stored values in the database, and refuses virtual ones', async () => {
    const cms = await open(config())
    for (const discount of [0, 100, 200]) await cms.create('quotes', { ...input, discount })
    const found = await cms.find('quotes', { where: { total: { gte: 150 } }, sort: '-total' })
    expect(found.docs.map((d) => (d as Record<string, unknown>).total)).toEqual([250, 150])
    expect(found.totalDocs).toBe(2)

    // Virtual values have no column: refused with a message that says what to do.
    await expect(
      cms.find('quotes', { where: { label: { equals: 'x' } }, overrideAccess: true }),
    ).rejects.toThrow(QueryError)
    await expect(cms.find('quotes', { sort: 'label' })).rejects.toThrow(/mode: 'stored'/)
    await expect(cms.count('quotes', { where: { label: { exists: true } } })).rejects.toThrow(
      /virtual computed field/,
    )
    await cms.destroy()
  })

  it('works virtual values out when read', async () => {
    const cms = await open(config())
    const created = await cms.create('quotes', input)
    const read = (await cms.findById('quotes', created.id)) as Record<string, unknown>
    expect(read.label).toBe('Q1: 220')
    const list = await cms.find('quotes', {})
    expect((list.docs[0] as Record<string, unknown>).label).toBe('Q1: 220')
    await cms.destroy()
  })

  it('works values out for unsaved data with compute, writing nothing', async () => {
    const cms = await open(config())
    const created = await cms.create('quotes', input)
    const doc = (await cms.compute('quotes', created.id, { discount: 50 })) as Record<
      string,
      unknown
    >
    expect(doc).toMatchObject({ total: 200, label: 'Q1: 200' })
    expect(await cms.findById('quotes', created.id)).toMatchObject({ total: 220 })

    const fresh = (await cms.compute('quotes', null, {
      items: [{ price: 7, qty: 3 }],
    })) as Record<string, unknown>
    expect(fresh).toMatchObject({ subtotal: 21, total: 21 })
    expect(await cms.count('quotes')).toBe(1)

    const handle = createRestHandler(cms)
    const post = (path: string, body: unknown) =>
      handle(
        new Request(`http://cms.test/api/cms${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      )
    const existing = await post(`/quotes/${created.id}/compute`, { discount: 0 })
    expect(existing.status).toBe(200)
    expect(await existing.json()).toMatchObject({ doc: { total: 250 } })
    const unsaved = await post('/quotes/compute', { items: [{ price: 2, qty: 2 }] })
    expect(await unsaved.json()).toMatchObject({ doc: { total: 4 } })
    const global = await post('/globals/pricing/compute', { base: 100 })
    expect(await global.json()).toMatchObject({ doc: { withTax: 107 } })
    await cms.destroy()
  })

  it('works out stored values of globals', async () => {
    const cms = await open(config())
    expect(await cms.updateGlobal('pricing', { base: 200 })).toMatchObject({ withTax: 214 })
    expect(await cms.findGlobal('pricing')).toMatchObject({ withTax: 214 })
    await cms.destroy()
  })

  it('recomputes stored values after a formula changes, leaving updatedAt alone', async () => {
    const first = await open(config())
    const ids: number[] = []
    for (let i = 0; i < 5; i++) ids.push((await first.create('quotes', input)).id as number)
    const before = (await first.findById('quotes', ids[0] as number)) as Record<string, unknown>
    await first.destroy()

    // The same database, with a discount that now counts double.
    const second = await open(
      config((d) => num(d.discount) * 2),
      first.cwd,
    )
    expect(await second.findById('quotes', ids[0] as number)).toMatchObject({ total: 220 })
    const batches: number[] = []
    const done = await second.recompute('quotes', {
      batch: 2,
      onBatch: ({ scanned }) => batches.push(scanned),
    })
    expect(done).toEqual({ scanned: 5, updated: 5, last: ids[4] })
    expect(batches).toEqual([2, 4, 5])
    const after = (await second.findById('quotes', ids[0] as number)) as Record<string, unknown>
    expect(after.total).toBe(190)
    expect(after.updatedAt).toBe(before.updatedAt)
    // Nothing left to change; and it carries on after a given id.
    expect(await second.recompute('quotes')).toMatchObject({ scanned: 5, updated: 0 })
    expect(await second.recompute('quotes', { after: ids[2] as number })).toMatchObject({
      scanned: 2,
    })
    await second.destroy()
  })

  it('says what is wrong with a computed field when the config loads', async () => {
    const posts = (fields: unknown[]) =>
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [{ slug: 'posts', fields: fields as never }],
      })
    const compute = () => 1
    const cases: [unknown[], RegExp][] = [
      [
        [{ name: 'a', type: 'number', computed: { mode: 'stored', deps: ['nope'], compute } }],
        /no field named "nope" beside it/,
      ],
      [
        [
          { name: 'a', type: 'number', computed: { mode: 'stored', deps: ['b'], compute } },
          { name: 'b', type: 'number', computed: { mode: 'stored', deps: ['a'], compute } },
        ],
        /depend on each other: a → b → a/,
      ],
      [
        [
          {
            name: 'a',
            type: 'number',
            index: true,
            computed: { mode: 'virtual', deps: [], compute },
          },
        ],
        /virtual computed field has no column/,
      ],
      [
        [
          {
            name: 'a',
            type: 'number',
            required: true,
            computed: { mode: 'stored', deps: [], compute },
          },
        ],
        /required.*can't be set on a computed field/,
      ],
      [
        [
          {
            name: 'a',
            type: 'relationship',
            to: 'posts',
            computed: { mode: 'stored', deps: [], compute },
          },
        ],
        /a relationship field can't be computed/,
      ],
      [[{ name: 'a', type: 'number', computed: { mode: 'later', deps: [], compute } }], /mode/],
    ]
    for (const [fields, message] of cases) {
      const attempt = resolveConfig(posts(fields))
      await expect(attempt).rejects.toThrow(ConfigError)
      await expect(attempt).rejects.toThrow(message)
    }
    // The admin's own views and sort can't use a virtual field either.
    const label = {
      name: 'label',
      type: 'text',
      computed: { mode: 'virtual', deps: [], compute },
    }
    const withAdmin = (admin: unknown) =>
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [{ slug: 'posts', admin: admin as never, fields: [label as never] }],
      })
    await expect(
      resolveConfig(
        withAdmin({ views: [{ id: 'a', label: 'A', where: { label: { equals: 'x' } } }] }),
      ),
    ).rejects.toThrow(/views\[0\].*virtual computed field/)
    await expect(resolveConfig(withAdmin({ list: { sort: '-label' } }))).rejects.toThrow(
      /list\.sort.*mode: 'stored'/,
    )
  })
})
