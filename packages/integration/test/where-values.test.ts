import { createRestHandler, defineConfig } from '@easy-cms/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

// `$me`, `$now`, `$today`, `$startOfWeek` and `$startOfMonth` in a where (ADR-0078, #526).

const DAY = 86_400_000
const config = defineConfig({
  secret: SECRET,
  db: db(),
  timeZone: 'Asia/Bangkok',
  collections: [
    {
      slug: 'deals',
      useAsTitle: 'name',
      access: { read: () => true, create: () => true },
      fields: [
        { name: 'name', type: 'text' },
        { name: 'owner', type: 'relationship', to: 'users' },
        { name: 'closeDate', type: 'date' },
      ],
    },
    {
      // Each user reads only their own notes: a `read` access with `$me`.
      slug: 'notes',
      access: { read: () => ({ owner: { equals: '$me' } }), create: () => true },
      fields: [
        { name: 'name', type: 'text' },
        { name: 'owner', type: 'relationship', to: 'users' },
      ],
    },
  ],
})

let cms: Awaited<ReturnType<typeof open<typeof config>>>
let handle: ReturnType<typeof createRestHandler>
const users: Record<string, { id: number | string; token: string }> = {}
/** A user's id, once `beforeAll` has made them. */
const idOf = (who: string) => (users[who] as { id: number | string }).id

beforeAll(async () => {
  cms = await open(config)
  handle = createRestHandler(cms)
  for (const name of ['ann', 'bob']) {
    const user = await cms.create('users', {
      email: `${name}@x.co`,
      password: 'password123',
      role: 'admin',
    })
    const { token } = await cms.auth.login({ email: `${name}@x.co`, password: 'password123' })
    users[name] = { id: user.id, token }
  }
  const now = Date.now()
  await cms.create('deals', {
    name: 'Ann today',
    owner: idOf('ann'),
    closeDate: new Date(now).toISOString(),
  })
  await cms.create('deals', {
    name: 'Ann long ago',
    owner: idOf('ann'),
    closeDate: new Date(now - 60 * DAY).toISOString(),
  })
  await cms.create('deals', {
    name: 'Bob next week',
    owner: idOf('bob'),
    closeDate: new Date(now + 8 * DAY).toISOString(),
  })
  await cms.create('deals', { name: 'Nobody', closeDate: new Date(now - 3 * DAY).toISOString() })
})
afterAll(() => cms?.destroy())

const names = (docs: readonly { name?: unknown }[]) => docs.map((d) => String(d.name)).sort()

async function rest(who: string, where: unknown): Promise<string[]> {
  const query = encodeURIComponent(JSON.stringify(where))
  const response = await handle(
    new Request(`http://cms.test/api/cms/deals?where=${query}&limit=50`, {
      headers: { authorization: `Bearer ${users[who]?.token}` },
    }),
  )
  expect(response.status).toBe(200)
  return names(((await response.json()) as { docs: { name: string }[] }).docs)
}

describe('where values (#526)', () => {
  it('shows each user their own documents with one where ($me), over REST', async () => {
    const mine = { owner: { equals: '$me' } }
    expect(await rest('ann', mine)).toEqual(['Ann long ago', 'Ann today'])
    expect(await rest('bob', mine)).toEqual(['Bob next week'])
    expect(await rest('bob', { owner: { not_equals: '$me' } })).toEqual([
      'Ann long ago',
      'Ann today',
      'Nobody',
    ])
    expect(await rest('ann', { owner: { in: ['$me', idOf('bob')] } })).toHaveLength(3)
  })

  it('compares dates with the start of today, the week and the month, and now', async () => {
    expect(await rest('ann', { closeDate: { gte: '$today', lt: '$now' } })).toEqual(['Ann today'])
    // Today and after: today's, and next week's.
    expect(await rest('ann', { closeDate: { gte: '$today' } })).toEqual([
      'Ann today',
      'Bob next week',
    ])
    expect(await rest('ann', { closeDate: { lt: '$startOfMonth' } })).toContain('Ann long ago')
    expect(await rest('ann', { closeDate: { lt: '$startOfWeek' } })).not.toContain('Ann today')
  })

  it("puts them in a read access's where too", async () => {
    await cms.create('notes', { name: 'Ann note', owner: idOf('ann') })
    await cms.create('notes', { name: 'Bob note', owner: idOf('bob') })
    const read = async (who: string) => {
      const response = await handle(
        new Request('http://cms.test/api/cms/notes', {
          headers: { authorization: `Bearer ${users[who]?.token}` },
        }),
      )
      return names(((await response.json()) as { docs: { name: string }[] }).docs)
    }
    expect(await read('ann')).toEqual(['Ann note'])
    expect(await read('bob')).toEqual(['Bob note'])
  })

  it('matches nothing on $me without a user, in the Local API', async () => {
    expect((await cms.find('deals', { where: { owner: { equals: '$me' } } })).docs).toEqual([])
    const ann = await cms.findById('users', idOf('ann') as number)
    const found = await cms.find('deals', {
      where: { owner: { equals: '$me' } },
      user: ann as never,
      overrideAccess: false,
    })
    expect(names(found.docs)).toEqual(['Ann long ago', 'Ann today'])
    expect(await cms.count('deals', { where: { owner: { not_equals: '$me' } } })).toBe(4)
  })
})
