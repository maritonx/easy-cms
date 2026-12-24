import { oidc } from '@easy-cms/auth-oauth'
import { createRestHandler, defineConfig, type RestHandler } from '@easy-cms/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type MockProvider, startMockProvider } from '../../auth-oauth/test/mock-provider.js'
import { db, open, SECRET, tempProject } from './helpers.js'

/**
 * The first sign-in with a provider finds an account by its email. Whoever had the account before
 * must not keep a way in to what the owner of that email gets.
 */
const ORIGIN = 'http://cms.test'
const API = `${ORIGIN}/api/cms`
const PASSWORD = 'password123'

let mock: MockProvider
let cms: Awaited<ReturnType<typeof open>>
let handle: RestHandler
type Jar = Map<string, string>

async function call(path: string, jar: Jar, json?: unknown, method = json ? 'POST' : 'GET') {
  const response = await handle(
    new Request(path.startsWith('http') ? path : `${API}${path}`, {
      method,
      ...(json ? { body: JSON.stringify(json) } : {}),
      headers: {
        cookie: [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '),
        origin: ORIGIN,
        ...(json ? { 'content-type': 'application/json' } : {}),
        ...(jar.has('ecms-csrf') ? { 'x-csrf-token': jar.get('ecms-csrf') as string } : {}),
      },
    }),
  )
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(';')[0] as string
    const eq = pair.indexOf('=')
    const value = decodeURIComponent(pair.slice(eq + 1))
    if (value === '' || /max-age=0/i.test(header)) jar.delete(pair.slice(0, eq))
    else jar.set(pair.slice(0, eq), value)
  }
  return response
}
async function password(email: string) {
  const jar: Jar = new Map()
  const { status } = await call('/auth/login', jar, { email, password: PASSWORD })
  return { jar, status }
}
async function signIn(email: string, groups: string[]) {
  const jar: Jar = new Map()
  const start = await call('/auth/acme/login', jar)
  mock.signInAs({ sub: `sub-${email}`, email, claims: { groups } })
  const atProvider = await fetch(String(start.headers.get('location')), { redirect: 'manual' })
  await call(String(atProvider.headers.get('location')), jar)
  return jar
}
const roleOf = async (jar: Jar) =>
  ((await (await call('/auth/me', jar)).json()) as { user: { role: string } | null }).user?.role

/** Someone signs in, and changes their own email to the one given. */
async function takeEmail(from: string, role: string, to: string) {
  const { id } = await cms.create('users', { email: from, password: PASSWORD, role } as never)
  const { jar } = await password(from)
  const changed = await call(`/users/${id}`, jar, { email: to, currentPassword: PASSWORD }, 'PATCH')
  expect(changed.status).toBe(200)
  const { key } = await cms.createApiKey({
    name: 'k',
    user: id as number,
    permissions: { collections: { posts: ['read'] } },
  })
  return { jar, key }
}

beforeAll(async () => {
  mock = await startMockProvider()
  cms = await open(
    defineConfig({
      secret: SECRET,
      db: db(),
      serverURL: ORIGIN,
      apiKeys: true,
      auth: {
        roles: ['admin', 'editor', 'customer'],
        members: { roles: ['customer'] },
        providers: [
          oidc({
            id: 'acme',
            name: 'Acme',
            issuer: mock.url,
            clientId: mock.clientId,
            clientSecret: mock.clientSecret,
            linkByEmail: true,
          }),
        ],
        providerRoles: {
          acme: {
            groups: [
              { group: 'admins', role: 'admin' },
              { group: 'editors', role: 'editor' },
            ],
          },
        },
      },
      collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
    }),
    tempProject(),
  )
  handle = createRestHandler(cms)
  await cms.create('users', { email: 'root@x.co', password: PASSWORD, role: 'admin' })
})
afterAll(async () => {
  await cms.destroy()
  await mock.close()
})

describe('an account whose email someone changed to another person’s', () => {
  for (const role of ['customer', 'editor'])
    it(`goes to that person alone, when it was a ${role}'s`, async () => {
      const email = `boss-${role}@corp.test`
      const before = await takeEmail(`mallory-${role}@evil.test`, role, email)
      expect(await roleOf(before.jar)).toBe(role)

      expect(await roleOf(await signIn(email, ['admins']))).toBe('admin')

      expect(await roleOf(before.jar)).toBeUndefined()
      expect((await password(email)).status).toBe(401)
      const withKey = await handle(
        new Request(`${API}/posts`, { headers: { authorization: `Bearer ${before.key}` } }),
      )
      expect(withKey.status).toBe(401)
    })
})

describe('staff who link by email', () => {
  it('keep their password when their role stays, or when they were admins', async () => {
    await cms.create('users', { email: 'ed@x.co', password: PASSWORD, role: 'editor' })
    expect(await roleOf(await signIn('ed@x.co', ['editors']))).toBe('editor')
    expect((await password('ed@x.co')).status).toBe(200)
    await cms.create('users', { email: 'ada@x.co', password: PASSWORD, role: 'admin' })
    expect(await roleOf(await signIn('ada@x.co', ['editors']))).toBe('editor')
    expect((await password('ada@x.co')).status).toBe(200)
  })
})
