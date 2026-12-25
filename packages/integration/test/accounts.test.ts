import { createHash, createHmac } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { oidc } from '@easy-cms/auth-oauth'
import {
  type AdminStatus,
  createEasyCMS,
  createRestHandler,
  defineConfig,
  type EmailMessage,
  type OwnSessions,
  type RestHandler,
} from '@easy-cms/core'
import { multiTenantPlugin } from '@easy-cms/plugin-multi-tenant'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { type MockProvider, startMockProvider } from '../../auth-oauth/test/mock-provider.js'
import { clockHeld, db, open, SECRET, tempProject } from './helpers.js'

/** Sessions that idle, confirming who you are, breached passwords and the setup code (#170). */
const ORIGIN = 'http://cms.test'
const API = `${ORIGIN}/api/cms`
const PASSWORD = 'a-long-test-pass'
const MINUTE = 60_000

let cms: Awaited<ReturnType<typeof open>>
let handle: RestHandler
let sent: EmailMessage[] = []
let mock: MockProvider
const mail = { name: 'test', from: 'cms@x.co', send: async (m: EmailMessage) => void sent.push(m) }

beforeAll(async () => {
  mock = await startMockProvider()
})
afterAll(() => mock.close())
afterEach(() => {
  vi.useRealTimers()
  sent = []
})

type Jar = Map<string, string>
async function call(
  method: string,
  path: string,
  jar: Jar = new Map(),
  json?: unknown,
  headers: Record<string, string> = {},
) {
  const response = await handle(
    new Request(path.startsWith('http') ? path : `${API}${path}`, {
      method,
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
      headers: {
        cookie: [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '),
        origin: ORIGIN,
        ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(jar.has('ecms-csrf') ? { 'x-csrf-token': jar.get('ecms-csrf') as string } : {}),
        ...headers,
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
  const text = await response.text()
  return {
    status: response.status,
    location: response.headers.get('location') ?? '',
    body: (text.startsWith('{') ? JSON.parse(text) : {}) as Record<string, any>,
  }
}
async function login(email: string, headers: Record<string, string> = {}) {
  const jar: Jar = new Map()
  const { status } = await call('POST', '/auth/login', jar, { email, password: PASSWORD }, headers)
  expect(status).toBe(200)
  return jar
}
const signedIn = async (jar: Jar, headers = {}) =>
  !!(await call('GET', '/auth/me', jar, undefined, headers)).body.user
const start = async (config: Parameters<typeof open>[0]) => {
  cms = await open(config)
  handle = createRestHandler(cms)
}
const user = async (email: string, more = {}) =>
  (await cms.create('users', { email, password: PASSWORD, role: 'admin', ...more } as never)) as {
    id: number
  }
/** Only the clock moves; timers and the database go on. */
const later = (ms: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms })
/** The authenticator app. `step`: 30 seconds from now. */
function app(secret: string, step = 0): string {
  const bits = [...secret]
    .map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'))
    .join('')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step))
  const mac = createHmac('sha1', key).update(counter).digest()
  const at = (mac[19] as number) & 15
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
async function enrol(jar: Jar): Promise<string> {
  const setup = await call('POST', '/auth/totp/setup', jar, { password: PASSWORD })
  const { secret, token } = setup.body
  const done = await clockHeld(() =>
    call('POST', '/auth/totp/confirm', jar, { token, code: app(secret, -1) }),
  )
  expect(done.status).toBe(200)
  return secret
}
const provider = (more = {}) =>
  oidc({
    id: 'acme',
    name: 'Acme',
    issuer: mock.url,
    clientId: mock.clientId,
    clientSecret: mock.clientSecret,
    linkByEmail: true,
    ...more,
  })
async function signInAtProvider(email: string, jar: Jar = new Map(), claims = {}) {
  const started = await call('GET', '/auth/acme/login', jar)
  mock.signInAs({ sub: `sub-${email}`, email, claims })
  const at = await fetch(started.location, { redirect: 'manual' })
  return { jar, ...(await call('GET', String(at.headers.get('location')), jar)) }
}

describe('a session nobody uses', () => {
  const config = (auth = {}) =>
    defineConfig({
      secret: SECRET,
      db: db(),
      auth: { roles: ['admin', 'customer'], members: { roles: ['customer'] }, ...auth },
      collections: [],
    })

  it('ends after 24 hours for staff, not for site members', async () => {
    await start(config())
    await user('ann@x.co')
    await user('buyer@x.co', { role: 'customer' })
    const [ann, buyer] = [await login('ann@x.co'), await login('buyer@x.co')]
    later(23 * 60 * MINUTE)
    expect(await signedIn(ann)).toBe(true)
    later(23 * 60 * MINUTE)
    // Used in between.
    expect(await signedIn(ann)).toBe(true)
    later(25 * 60 * MINUTE)
    expect(await signedIn(ann)).toBe(false)
    expect(await signedIn(buyer)).toBe(true)
  })

  it("isn't kept by the admin's own timers", async () => {
    await start(config({ idleTimeout: 3600 }))
    await user('ann@x.co')
    const ann = await login('ann@x.co')
    later(40 * MINUTE)
    expect(await signedIn(ann, { 'x-ecms-idle': '1' })).toBe(true)
    later(40 * MINUTE)
    expect(await signedIn(ann)).toBe(false)
  })

  it('goes on with `idleTimeout: false`, and when it is from before the update', async () => {
    await start(config({ idleTimeout: false }))
    await user('ann@x.co')
    const ann = await login('ann@x.co')
    later(5 * 24 * 60 * MINUTE)
    expect(await signedIn(ann)).toBe(true)
    vi.useRealTimers()

    await start(config())
    await user('ann@x.co')
    const old = await login('ann@x.co')
    const [row] = (await cms.db.find({ collection: 'sessions', sort: [], limit: 0, page: 1 })).docs
    const { id, ...rest } = row as { id: number }
    await cms.db.update({ collection: 'sessions', id, data: { ...rest, lastUsedAt: null } })
    later(2 * 24 * 60 * MINUTE)
    expect(await signedIn(old)).toBe(true)
  })
})

describe("a user's sessions", () => {
  it('lists them, and ends one or all others after confirming', async () => {
    await start(defineConfig({ secret: SECRET, db: db(), audit: true, collections: [] }))
    await user('ann@x.co')
    await user('bob@x.co')
    const here = await login('ann@x.co', { 'user-agent': 'Here' })
    const phone = await login('ann@x.co', { 'user-agent': 'Phone' })
    const third = await login('ann@x.co')
    const bob = await login('bob@x.co')
    const list = async () => (await call('GET', '/auth/sessions', here)).body as OwnSessions
    const { docs, confirm } = await list()
    expect(confirm).toEqual({ password: true, code: false })
    expect(docs).toHaveLength(3)
    expect(docs.find((s) => s.current)).toMatchObject({ userAgent: 'Here', method: 'password' })
    expect(JSON.stringify(docs)).not.toMatch(/tokenHash/i)

    const theirs = docs.find((s) => s.userAgent === 'Phone')?.id
    later(11 * MINUTE)
    const refused = await call('DELETE', `/auth/sessions/${theirs}`, here)
    expect(refused.status).toBe(403)
    expect(refused.body.errors[0].code).toBe('CONFIRM_REQUIRED')
    expect((await call('POST', '/auth/confirm', here, { password: 'no' })).status).toBe(400)
    expect((await call('POST', '/auth/confirm', here, { password: PASSWORD })).status).toBe(200)
    expect((await call('DELETE', `/auth/sessions/${theirs}`, here)).body).toEqual({ ended: 1 })
    expect(await signedIn(phone)).toBe(false)

    // Not somebody else's.
    const others = (await call('GET', '/auth/sessions', bob)).body as OwnSessions
    expect((await call('DELETE', `/auth/sessions/${others.docs[0]?.id}`, here)).status).toBe(404)
    expect((await call('DELETE', '/auth/sessions', here)).body).toEqual({ ended: 1 })
    expect([await signedIn(here), await signedIn(third), await signedIn(bob)]).toEqual([
      true,
      false,
      true,
    ])
    expect((await cms.audit.list({ action: 'sessions.end' } as never)).docs).toHaveLength(2)
  })

  it('end when an admin deactivates them, and stay ended', async () => {
    await start(defineConfig({ secret: SECRET, db: db(), collections: [] }))
    await user('root@x.co')
    const ann = await user('ann@x.co')
    const jar = await login('ann@x.co')
    await cms.update('users', ann.id, { active: false } as never)
    await cms.update('users', ann.id, { active: true } as never)
    expect(await signedIn(jar)).toBe(false)
  })
})

describe('changing how an account is signed in to', () => {
  it('needs the code with the password when there is an app, and tells the owner', async () => {
    await start(defineConfig({ secret: SECRET, db: db(), email: mail, collections: [] }))
    const { id } = await user('ann@x.co')
    const jar = await login('ann@x.co')
    const secret = await enrol(jar)
    await cms.flushEmails()
    sent = []
    const change = (body: object) => call('PATCH', `/users/${id}`, jar, body)
    const email = { email: 'ann@new.co', currentPassword: PASSWORD }
    const without = await change(email)
    expect(without.status).toBe(400)
    expect(without.body.errors[0].field).toBe('currentCode')
    expect((await change({ ...email, currentCode: '000000' })).status).toBe(400)
    expect((await change({ ...email, currentCode: app(secret) })).status).toBe(200)
    // To the address it had.
    await cms.flushEmails()
    expect(sent.map((m) => m.to)).toEqual(['ann@x.co'])
  })

  it('limits guesses of the current password', async () => {
    await start(defineConfig({ secret: SECRET, db: db(), collections: [] }))
    const { id } = await user('ann@x.co')
    const jar = await login('ann@x.co')
    const statuses: number[] = []
    for (let i = 0; i < 6; i++)
      statuses.push(
        (
          await call('PATCH', `/users/${id}`, jar, {
            password: `${PASSWORD}2`,
            currentPassword: 'x',
          })
        ).status,
      )
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429])
  })

  it('needs a recent sign-in to link, unlink and set a first password', async () => {
    await start(
      defineConfig({
        secret: SECRET,
        db: db(),
        email: mail,
        auth: { providers: [provider()] },
        collections: [],
      }),
    )
    const ann = (await cms.create('users', { email: 'ann@x.co', role: 'admin' } as never)) as {
      id: number
    }
    const { jar } = await signInAtProvider('ann@x.co')
    expect((await call('GET', '/auth/sessions', jar)).body.confirm.password).toBe(false)
    const first = () => call('PATCH', `/users/${ann.id}`, jar, { password: PASSWORD })
    later(11 * MINUTE)
    expect((await first()).body.errors[0].code).toBe('CONFIRM_REQUIRED')
    expect((await call('POST', '/auth/acme/link', jar)).body.errors[0].code).toBe(
      'CONFIRM_REQUIRED',
    )
    // Signing in with the provider again is how they confirm, and it is told to ask.
    const again = await call('GET', '/auth/acme/login?again', new Map())
    expect(new URL(again.location).searchParams.get('prompt')).toBe('login')
    vi.useRealTimers()
    await signInAtProvider('ann@x.co', jar)
    expect((await first()).status).toBe(200)

    const other = await signInAtProvider('ann@x.co')
    sent = []
    const mine = await login('ann@x.co')
    const [identity] = await cms.auth.sso.identities(ann.id)
    expect((await call('DELETE', `/auth/identities/${identity?.id}`, mine)).status).toBe(200)
    // What was signed in with it ends too.
    expect(await signedIn(other.jar)).toBe(false)
    expect(await signedIn(mine)).toBe(true)
    await cms.flushEmails()
    expect(sent.map((m) => m.text).join()).toContain('Acme')
  })
})

describe('roles that must use an authenticator app', () => {
  it("lets a provider vouch for a second factor, or refuses who didn't use one", async () => {
    await start(
      defineConfig({
        secret: SECRET,
        db: db(),
        auth: { providers: [provider({ mfa: 'claims' })], totp: { requiredRoles: ['admin'] } },
        collections: [],
      }),
    )
    await user('ann@x.co')
    await user('ed@x.co', { role: 'editor' })
    const plain = await signInAtProvider('ann@x.co', new Map(), { amr: ['pwd'] })
    expect(plain.location).toContain('sso=no-mfa')
    expect(await signedIn(plain.jar)).toBe(false)
    const strong = await signInAtProvider('ann@x.co', new Map(), { amr: ['pwd', 'otp'] })
    expect(await signedIn(strong.jar)).toBe(true)
    expect(await signedIn((await signInAtProvider('ed@x.co')).jar)).toBe(true)
  })

  it('counts a role someone has in a tenant only', async () => {
    await start(
      defineConfig({
        secret: SECRET,
        db: db(),
        auth: { roles: ['admin', 'editor', 'publisher'], totp: { requiredRoles: ['publisher'] } },
        collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
        plugins: [multiTenantPlugin({ collections: ['posts'] } as never)],
      }),
    )
    const tenant = await cms.create('tenants' as never, { name: 'A', slug: 'a' } as never)
    const try_ = (email: string) =>
      call('POST', '/auth/login', new Map(), { email, password: PASSWORD })
    await user('ed@x.co', { role: 'editor' })
    await user('pub@x.co', {
      role: 'editor',
      tenants: [{ tenant: (tenant as { id: number }).id, role: 'publisher' }],
    })
    expect((await try_('ed@x.co')).status).toBe(200)
    expect((await try_('pub@x.co')).body.totp).toMatchObject({ step: 'setup' })
  })
})

describe('passwords known from data breaches', () => {
  let server: Server
  const asked: string[] = []
  const LEAKED = 'correct horse battery'
  beforeAll(async () => {
    const digest = createHash('sha1').update(LEAKED).digest('hex').toUpperCase()
    server = createServer((req, res) => {
      asked.push(String(req.url))
      const mine = req.url?.endsWith(digest.slice(0, 5))
      res.end(`${'0'.repeat(35)}:0\r\n${mine ? `${digest.slice(5)}:42` : `${'1'.repeat(35)}:3`}`)
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  })
  afterAll(() => server.close())
  const config = (url: string) =>
    defineConfig({
      secret: SECRET,
      db: db(),
      auth: { breachedPasswords: { url } },
      collections: [],
    })

  it('are refused, asking with 5 characters of the hash only', async () => {
    await start(config(`http://127.0.0.1:${(server.address() as AddressInfo).port}/range`))
    await expect(user('ann@x.co', { password: LEAKED })).rejects.toMatchObject({
      errors: [{ field: 'password' }],
    })
    await user('ann@x.co')
    expect(asked.length).toBeGreaterThan(0)
    for (const url of asked) expect(url).toMatch(/^\/range\/[0-9A-F]{5}$/)
  })

  it('are accepted when the service is away', async () => {
    await start(config('http://127.0.0.1:1'))
    await user('ann@x.co', { password: LEAKED })
  })
})

describe('the first admin in production', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })
  const boot = async (auth = {}) => {
    const lines: string[] = []
    const logger = { info() {}, error() {}, warn: (m: string) => void lines.push(m) }
    const made = await createEasyCMS(
      defineConfig({
        secret: SECRET,
        db: db(),
        auth,
        serverURL: 'http://cms.test',
        collections: [],
      }),
      { cwd: tempProject(), schema: 'push', logger },
    )
    handle = createRestHandler(made)
    return { made, log: lines.join('\n') }
  }
  const register = (setupCode?: string) =>
    call('POST', '/auth/first-register', new Map(), {
      email: 'me@x.co',
      password: PASSWORD,
      ...(setupCode ? { setupCode } : {}),
    })

  it('needs the code from the log', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { made, log } = await boot()
    const code = /[0-9A-F]{4}(-[0-9A-F]{4}){2}/.exec(log)?.[0] as string
    expect((await call('GET', '/auth/init')).body).toMatchObject({
      setupCode: true,
      setupCodeInLog: true,
    })
    expect((await register()).status).toBe(400)
    expect((await register('0000-0000-0000')).status).toBe(400)
    expect((await register(code.toLowerCase())).status).toBe(200)
    // And then admins without an app are pointed out.
    const jar = new Map<string, string>()
    await call('POST', '/auth/login', jar, { email: 'me@x.co', password: PASSWORD })
    const status = (await call('GET', '/admin/status', jar)).body as AdminStatus
    expect(status.attention).toContainEqual({
      id: 'admins-without-app',
      count: 1,
      emails: ['me@x.co'],
    })
    await made.destroy()
  })

  it('needs none with `setupCode: false`, or while developing', async () => {
    const dev = await boot()
    expect((await call('GET', '/auth/init')).body).toMatchObject({ setupCode: false })
    await dev.made.destroy()
    vi.stubEnv('NODE_ENV', 'production')
    const { made, log } = await boot({ setupCode: false })
    expect(log).toContain('whoever opens the admin first')
    expect((await register()).status).toBe(200)
    await made.destroy()
  })
})
