import { createRestHandler, defineConfig, type RestHandler } from '@easy-cms/core'
import { multiTenantPlugin } from '@easy-cms/plugin-multi-tenant'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

/** The steps of a bulk operation run without the request, and may do only what it could. */
const PASSWORD = 'password123'
const fields = [{ name: 'n', type: 'number' }] as const

let cms: Awaited<ReturnType<typeof open>>
let handle: RestHandler

async function call(
  path: string,
  token: string,
  method = 'GET',
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const response = await handle(
    new Request(`http://cms.test/api/cms${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  )
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

/** Starts an operation on every match and waits until it is over, however far it got. */
async function bulk(slug: string, token: string, body: unknown, headers?: Record<string, string>) {
  const started = await call(`/${slug}/bulk`, token, 'POST', body, headers)
  expect(started.status).toBe(202)
  return over(started.body.id as number)
}
async function over(id: number) {
  const until = Date.now() + 30_000
  for (;;) {
    const row = await cms.db.findById({ collection: 'bulk-operations', id })
    if (!['pending', 'running', 'cancelling'].includes(String(row?.state))) return row
    if (Date.now() > until) throw new Error(`still ${row?.state}`)
    await new Promise((r) => setTimeout(r, 20))
  }
}
const login = async (email: string) => (await cms.auth.login({ email, password: PASSWORD })).token

describe('started with an API key', () => {
  let owner: number
  beforeEach(async () => {
    cms = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        apiKeys: true,
        collections: [{ slug: 'posts', fields: [...fields] }],
      }),
    )
    handle = createRestHandler(cms)
    owner = (await cms.create('users', { email: 'a@x.co', password: PASSWORD, role: 'admin' }))
      .id as number
    for (let n = 0; n < 3; n++) await cms.create('posts', { n })
  })
  const key = async (operations: ('read' | 'delete')[]) =>
    cms.createApiKey({
      name: 'k',
      user: owner,
      permissions: { collections: { posts: operations } },
    } as never)

  it('may do only what the key lists', async () => {
    const reads = (await key(['read'])).key
    expect((await call('/posts/1', reads, 'DELETE')).status).toBe(403)
    expect(await bulk('posts', reads, { action: 'delete' })).toMatchObject({ done: 0, skipped: 3 })
    expect(await cms.count('posts')).toBe(3)
    const deletes = (await key(['read', 'delete'])).key
    expect(await bulk('posts', deletes, { action: 'delete' })).toMatchObject({ done: 3 })
    expect(await cms.count('posts')).toBe(0)
  })

  it('stops when the key is deleted or expires', async () => {
    await key(['read', 'delete'])
    const stored = (await cms.find('api-keys' as never)).docs[0] as { id: number }
    const later = async () => {
      const now = new Date().toISOString()
      const row = await cms.db.create({
        collection: 'bulk-operations',
        data: {
          collection: 'posts',
          action: 'delete',
          query: { startedAs: { key: stored.id }, where: null },
          user: String(owner),
          state: 'pending',
          total: 3,
          done: 0,
          skipped: 0,
          failed: 0,
          problems: [],
          createdAt: now,
          updatedAt: now,
        },
      })
      await cms.runJobs()
      return cms.db.findById({ collection: 'bulk-operations', id: row.id })
    }
    await cms.update('api-keys' as never, stored.id, {
      expiresAt: '2020-01-01T00:00:00.000Z',
    } as never)
    expect(await later()).toMatchObject({ state: 'failed', done: 0 })
    await cms.delete('api-keys' as never, stored.id)
    expect(await later()).toMatchObject({ state: 'failed', done: 0 })
    expect(await cms.count('posts')).toBe(3)
  })
})

describe('started in a tenant', () => {
  const tenants: number[] = []
  beforeEach(async () => {
    cms = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        plugins: [multiTenantPlugin({ collections: ['posts'] })],
        collections: [
          { slug: 'posts', fields: [...fields] },
          { slug: 'shared', fields: [...fields] },
        ],
      }),
    )
    handle = createRestHandler(cms)
    tenants.length = 0
    for (const name of ['one', 'two'])
      tenants.push((await cms.create('tenants' as never, { name } as never)).id as number)
    await cms.create('users', { email: 'super@x.co', password: PASSWORD, role: 'admin' })
    await cms.create('users', {
      email: 'editor@x.co',
      password: PASSWORD,
      role: 'editor',
      tenants: [{ tenant: tenants[0], role: 'editor' }],
    } as never)
    for (const tenant of tenants)
      for (let n = 0; n < 2; n++) await cms.create('posts', { n, tenant } as never)
    for (let n = 0; n < 2; n++) await cms.create('shared', { n })
  })
  const inTenant = (tenant: number | undefined) =>
    cms.count('posts', { where: { tenant: { equals: tenant } } })

  it('leaves what the tenant only reads, and other tenants, alone', async () => {
    const editor = await login('editor@x.co')
    expect((await call('/shared/1', editor, 'DELETE')).status).toBe(403)
    expect(await bulk('shared', editor, { action: 'delete' })).toMatchObject({ done: 0 })
    expect(await cms.count('shared')).toBe(2)
    expect(await bulk('posts', editor, { action: 'delete' })).toMatchObject({ done: 2 })
    expect([await inTenant(tenants[0]), await inTenant(tenants[1])]).toEqual([0, 2])
  })

  it('stays in the tenant someone with access to all of them chose', async () => {
    const op = await bulk(
      'posts',
      await login('super@x.co'),
      { action: 'delete' },
      {
        'x-easy-cms-tenant': String(tenants[0]),
      },
    )
    expect(op).toMatchObject({ done: 2 })
    expect([await inTenant(tenants[0]), await inTenant(tenants[1])]).toEqual([0, 2])
  })
})
