import {
  type AdminSchema,
  type AdminWidgetData,
  createRestHandler,
  defineConfig,
} from '@easy-cms/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

// Dashboards made in the config (ADR-0078, #527): stats and lists from the collections, the
// built-in panels by name, per role, within each user's read access; and admin.home.

const DAY = 86_400_000
const config = defineConfig({
  secret: SECRET,
  db: db(),
  timeZone: 'Asia/Bangkok',
  auth: { roles: ['admin', 'editor', 'sales', 'manager'] },
  admin: {
    home: ({ user }) => (user.role === 'sales' ? '/collections/deals?board=1' : undefined),
    dashboard: [
      {
        type: 'stat',
        id: 'mine',
        label: 'My open deals',
        collection: 'deals',
        where: { owner: { equals: '$me' }, stage: { not_in: ['won', 'lost'] } },
      },
      {
        type: 'stat',
        id: 'pipeline',
        label: 'Pipeline',
        collection: 'deals',
        sum: 'value',
        where: { stage: { not_in: ['won', 'lost'] } },
        roles: ['manager', 'admin'],
      },
      { type: 'stat', label: 'Average deal', collection: 'deals', avg: 'value' },
      {
        type: 'list',
        id: 'closing',
        label: 'Closing from today',
        collection: 'deals',
        where: { closeDate: { gte: '$today' } },
        sort: 'closeDate',
        limit: 2,
        fields: ['closeDate', 'owner', 'stage'],
      },
      { panel: 'recent', roles: ['manager'] },
      'collections',
    ],
  },
  collections: [
    {
      slug: 'deals',
      useAsTitle: 'name',
      access: {
        // Sales see their own deals; others, all.
        read: ({ user }) => (user?.role === 'sales' ? { owner: { equals: '$me' } } : !!user),
        create: () => true,
      },
      fields: [
        { name: 'name', type: 'text' },
        { name: 'owner', type: 'relationship', to: 'users' },
        { name: 'value', type: 'number' },
        { name: 'stage', type: 'select', options: ['lead', 'proposal', 'won', 'lost'] },
        { name: 'closeDate', type: 'date' },
      ],
    },
  ],
})

let cms: Awaited<ReturnType<typeof open<typeof config>>>
let handle: ReturnType<typeof createRestHandler>
const users: Record<string, { id: number | string; token: string }> = {}
const idOf = (who: string) => (users[who] as { id: number | string }).id

async function get<T>(who: string, path: string): Promise<T> {
  const response = await handle(
    new Request(`http://cms.test/api/cms${path}`, {
      headers: { authorization: `Bearer ${users[who]?.token}` },
    }),
  )
  expect(response.status).toBe(200)
  return (await response.json()) as T
}

beforeAll(async () => {
  cms = await open(config)
  handle = createRestHandler(cms)
  for (const [name, role] of [
    ['admin', 'admin'],
    ['sam', 'sales'],
    ['sue', 'sales'],
    ['max', 'manager'],
  ] as const) {
    const user = await cms.create('users', {
      email: `${name}@x.co`,
      password: 'password123',
      role,
      name,
    })
    const { token } = await cms.auth.login({ email: `${name}@x.co`, password: 'password123' })
    users[name] = { id: user.id, token }
  }
  const now = Date.now()
  const deal = (
    name: string,
    owner: string,
    value: number,
    stage: 'lead' | 'proposal' | 'won' | 'lost',
    days: number,
  ) =>
    cms.create('deals', {
      name,
      owner: idOf(owner),
      value,
      stage,
      closeDate: new Date(now + days * DAY).toISOString(),
    })
  await deal('Sam A', 'sam', 100, 'lead', 2)
  await deal('Sam B', 'sam', 300, 'proposal', 9)
  await deal('Sam won', 'sam', 1000, 'won', -3)
  await deal('Sue A', 'sue', 50, 'lead', 1)
})
afterAll(() => cms?.destroy())

describe('dashboards from the config (#527)', () => {
  it("gives each user the dashboard's items their role may see, in order", async () => {
    const sales = await get<AdminSchema>('sam', '/admin/ui/schema')
    expect(sales.dashboard.layout).toBe(true)
    expect(sales.dashboard.items.map((i) => (i.kind === 'panel' ? i.panel : i.kind))).toEqual([
      'attention', // admins see it whatever the list says; it comes first
      'stat',
      'stat',
      'list',
      'collections',
    ])
    const stat = sales.dashboard.items[1]
    expect(stat).toMatchObject({
      kind: 'stat',
      id: 'mine',
      href: '/collections/deals?where[and][0][owner][equals]=%24me&where[and][1][stage][not_in]=won%2Clost',
    })
    const manager = await get<AdminSchema>('max', '/admin/ui/schema')
    expect(
      manager.dashboard.items.flatMap((i) =>
        i.kind === 'stat' || i.kind === 'list' ? [i.id] : i.kind === 'panel' ? [i.panel] : [],
      ),
    ).toEqual(['attention', 'mine', 'pipeline', 'stat-2', 'closing', 'recent', 'collections'])
    expect(manager.dashboard.items.find((i) => i.kind === 'list')).toMatchObject({
      fields: ['closeDate', 'owner', 'stage'],
      width: 'half',
    })
  })

  it("computes the numbers and documents within the user's read access", async () => {
    const sam = await get<Record<string, AdminWidgetData>>('sam', '/admin/ui/dashboard')
    expect(sam.mine).toEqual({ value: 2 })
    expect(sam.pipeline).toBeUndefined() // not for sales
    // Sam reads only his own deals: 100, 300, 1000.
    expect(sam['stat-2']).toEqual({ value: (100 + 300 + 1000) / 3 })
    const closing = sam.closing as { docs: Record<string, unknown>[]; total: number }
    expect(closing.total).toBe(2)
    expect(closing.docs.map((d) => d.name)).toEqual(['Sam A', 'Sam B'])
    expect(closing.docs[0]).toMatchObject({ stage: 'lead', owner: { id: idOf('sam') } })
    expect(Object.keys(closing.docs[0] ?? {}).sort()).toEqual(
      ['closeDate', 'id', 'name', 'owner', 'stage'].sort(),
    )

    const max = await get<Record<string, AdminWidgetData>>('max', '/admin/ui/dashboard')
    expect(max.mine).toEqual({ value: 0 })
    expect(max.pipeline).toEqual({ value: 100 + 300 + 50 })
    expect((max.closing as { total: number }).total).toBe(3)
  })

  it('opens each user on their home page', async () => {
    expect((await get<AdminSchema>('sam', '/admin/ui/schema')).home).toBe(
      '/collections/deals?board=1',
    )
    expect((await get<AdminSchema>('max', '/admin/ui/schema')).home).toBeUndefined()
  })

  it('sums and averages in the Local API, within read access', async () => {
    expect(await cms.aggregate('deals', { sum: 'value' })).toBe(1450)
    expect(
      await cms.aggregate('deals', { avg: 'value', where: { owner: { equals: idOf('sue') } } }),
    ).toBe(50)
    expect(
      await cms.aggregate('deals', { sum: 'value', where: { stage: { equals: 'nope' } } }),
    ).toBeNull()
    const sue = await cms.findById('users', idOf('sue') as number)
    expect(
      await cms.aggregate('deals', { sum: 'value', user: sue as never, overrideAccess: false }),
    ).toBe(50)
    await expect(cms.aggregate('deals', { sum: 'name' })).rejects.toThrow(
      /"name" of "deals" is not a top-level number field/,
    )
  })

  it('keeps the page as it was for widgets alone, after the built-in panels', async () => {
    const plain = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        admin: { dashboard: [{ type: 'stat', label: 'Deals', collection: 'deals' }] },
        collections: [{ slug: 'deals', fields: [{ name: 'name', type: 'text' }] }],
      }),
    )
    try {
      await plain.create('users', { email: 'a@x.co', password: 'password123', role: 'admin' })
      const { token } = await plain.auth.login({ email: 'a@x.co', password: 'password123' })
      const response = await createRestHandler(plain)(
        new Request('http://cms.test/api/cms/admin/ui/schema', {
          headers: { authorization: `Bearer ${token}` },
        }),
      )
      const schema = (await response.json()) as AdminSchema
      expect(schema.dashboard).toEqual({
        items: [
          {
            kind: 'stat',
            id: 'stat-0',
            label: 'Deals',
            collection: 'deals',
            href: '/collections/deals',
          },
        ],
        layout: false,
      })
      expect(schema.home).toBeUndefined()
    } finally {
      await plain.destroy()
    }
  })

  it('checks the dashboard and home in the config', async () => {
    const bad = (admin: Record<string, unknown>) =>
      open(
        defineConfig({
          secret: SECRET,
          db: db(),
          admin: admin as never,
          collections: [
            {
              slug: 'deals',
              fields: [
                { name: 'name', type: 'text' },
                { name: 'value', type: 'number' },
              ],
            },
          ],
        }),
      )
    await expect(bad({ dashboard: ['charts'] })).rejects.toThrow(/must be a built-in panel/)
    await expect(bad({ dashboard: ['recent', { panel: 'recent' }] })).rejects.toThrow(
      /"recent" is in the dashboard twice/,
    )
    await expect(
      bad({ dashboard: [{ type: 'stat', label: 'X', collection: 'nope' }] }),
    ).rejects.toThrow(/no collection "nope"/)
    await expect(
      bad({ dashboard: [{ type: 'stat', label: 'X', collection: 'deals', sum: 'name' }] }),
    ).rejects.toThrow(/"name" is not a top-level number field of "deals"/)
    await expect(
      bad({ dashboard: [{ type: 'list', label: 'X', collection: 'deals', limit: 50 }] }),
    ).rejects.toThrow(/limit: must be a whole number from 1 to 20/)
    await expect(
      bad({ dashboard: [{ type: 'list', label: 'X', collection: 'deals', fields: ['ghost'] }] }),
    ).rejects.toThrow(/"ghost" is not a top-level field of "deals"/)
    await expect(
      bad({
        dashboard: [
          { type: 'stat', id: 'a', label: 'X', collection: 'deals' },
          { type: 'list', id: 'a', label: 'Y', collection: 'deals' },
        ],
      }),
    ).rejects.toThrow(/another widget is "a"/)
    await expect(bad({ dashboard: [{ type: 'stat', collection: 'deals' }] })).rejects.toThrow(
      /label: is required/,
    )
    await expect(bad({ home: 'https://x.co' })).rejects.toThrow(/admin.home: must be a path/)
  })
})
