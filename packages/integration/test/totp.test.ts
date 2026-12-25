import { createHmac } from 'node:crypto'
import { oidc } from '@easy-cms/auth-oauth'
import {
  createRestHandler,
  defineConfig,
  type EmailMessage,
  type RestHandler,
  type TotpChallenge,
  TotpRequiredError,
  type TotpStatus,
} from '@easy-cms/core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { type MockProvider, startMockProvider } from '../../auth-oauth/test/mock-provider.js'
import { clockHeld, db, open, rawQuery, SECRET, table, tempProject } from './helpers.js'

/**
 * Authenticator apps (#165, ADR-0084): every way of signing in with a password asks for the code,
 * roles that must use one, recovery codes, resets and the login limit.
 */
const ORIGIN = 'http://cms.test'
const API = `${ORIGIN}/api/cms`
const PASSWORD = 'password123'
const NEW_SECRET = 'n'.repeat(16) + SECRET.slice(16)

let mock: MockProvider
let cms: Awaited<ReturnType<typeof open>>
let handle: RestHandler
let cwd: string
let sent: EmailMessage[] = []

/** The app on the phone, written apart from the code under test. `step`: 30 seconds from now. */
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

/** Sends the code of one step ago, which leaves the current one for later in the test. */
const withLastCode = <T>(secret: string, send: (code: string) => Promise<T>) =>
  clockHeld(() => send(app(secret, -1)))

type Jar = Map<string, string>
async function call(path: string, jar: Jar = new Map(), json?: unknown, method = 'POST') {
  const get = json === undefined && method === 'POST'
  const response = await handle(
    new Request(path.startsWith('http') ? path : `${API}${path}`, {
      method: get ? 'GET' : method,
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
      headers: {
        cookie: [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '),
        origin: ORIGIN,
        ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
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
interface Answer {
  user?: { email: string }
  totp?: TotpChallenge
  recoveryCodes?: string[]
  errors?: { message: string; field?: string }[]
}
async function post(path: string, json: unknown, jar: Jar = new Map()) {
  const response = await call(path, jar, json)
  return { status: response.status, body: (await response.json()) as Answer, jar }
}
const login = (email: string, password = PASSWORD) => post('/auth/login', { email, password })
const signedIn = async (jar: Jar) =>
  ((await (await call('/auth/me', jar)).json()) as { user: { email: string } | null }).user !== null
const status = async (jar: Jar, user?: unknown) =>
  (await (
    await call(`/auth/totp${user === undefined ? '' : `?user=${user}`}`, jar)
  ).json()) as TotpStatus

let count = 0
/** A new account, with nothing left of others' failed attempts. */
async function account(role: string, extra: Record<string, unknown> = {}) {
  const email = `${role}${++count}@acme.test`
  const user = await cms.create('users', { email, password: PASSWORD, role, ...extra } as never)
  return { email, id: (user as { id: number }).id }
}
/** Signs in and sets an app up on the Account page, one step ago. */
async function enrol(email: string) {
  const { jar } = await login(email)
  const setup = await post('/auth/totp/setup', { password: PASSWORD }, jar)
  const { secret, token } = setup.body as unknown as { secret: string; token: string }
  const done = await withLastCode(secret, (code) =>
    post('/auth/totp/confirm', { token, code }, jar),
  )
  expect(done.status).toBe(200)
  return { jar, secret, codes: done.body.recoveryCodes as string[] }
}
const mustUse = (...roles: string[]) =>
  cms.signIn.rules.set({ id: 0, email: 'root@acme.test', role: 'admin' } as never, { totp: roles })
const linkIn = (message: EmailMessage | undefined) =>
  decodeURIComponent(/token=([^\s"&]+)/.exec(String(message?.text))?.[1] ?? '')
const audited = async (action: string) =>
  (await cms.audit.list({ action, limit: 100 } as never)).docs

const config = (secret = SECRET, previousSecrets?: string[], requiredRoles?: string[]) =>
  defineConfig({
    secret,
    ...(previousSecrets ? { previousSecrets } : {}),
    serverURL: ORIGIN,
    db: db(),
    audit: true,
    admin: { brand: { name: 'Acme News' } },
    email: {
      name: 'memory',
      from: 'cms@acme.test',
      send: async (message: EmailMessage) => {
        sent.push(message)
      },
    } as never,
    auth: {
      roles: ['admin', 'editor', 'writer', 'customer'],
      members: { roles: ['customer'], signUp: { role: 'customer', verifyEmail: false } },
      providers: [
        oidc({
          id: 'acme',
          name: 'Acme',
          issuer: mock.url,
          clientId: mock.clientId,
          clientSecret: mock.clientSecret,
        }),
      ],
      ...(requiredRoles ? { totp: { requiredRoles } } : {}),
    },
    collections: [{ slug: 'notes', fields: [{ name: 'text', type: 'text' }] }],
  })

beforeAll(async () => {
  mock = await startMockProvider()
  cwd = tempProject()
  cms = await open(config(), cwd)
  handle = createRestHandler(cms, { basePath: '/api/cms' })
  await cms.create('users', { email: 'root@acme.test', password: PASSWORD, role: 'admin' } as never)
})
afterEach(async () => {
  await mustUse()
  sent = []
})
afterAll(async () => {
  await cms.destroy()
  await mock.close()
})

describe('an authenticator app (#165)', () => {
  it('is set up on the Account page, then asked for at every sign-in', async () => {
    const { email } = await account('editor')
    const first = await login(email)
    const other = await login(email)
    expect(first.status).toBe(200)

    expect((await post('/auth/totp/setup', { password: 'wrong' }, first.jar)).body.errors).toEqual([
      expect.objectContaining({ field: 'password' }),
    ])
    const setup = (await post('/auth/totp/setup', { password: PASSWORD }, first.jar))
      .body as unknown as { secret: string; token: string; uri: string }
    expect(setup.uri).toContain('otpauth://totp/Acme%20News:')
    // Nothing is on until a code is right.
    const guess = app(setup.secret)
    const wrong = guess === '000000' ? '000001' : '000000'
    const refused = await post('/auth/totp/confirm', { token: setup.token, code: wrong }, first.jar)
    expect(refused.status).toBe(400)
    expect(await status(first.jar)).toMatchObject({ enabled: false, required: false })
    const done = await withLastCode(setup.secret, (code) =>
      post('/auth/totp/confirm', { token: setup.token, code }, first.jar),
    )
    expect(done.body.recoveryCodes).toHaveLength(10)
    expect(await status(first.jar)).toMatchObject({ enabled: true, recoveryCodesLeft: 10 })
    // This session stays; the others end. The owner hears about it.
    expect(await signedIn(other.jar)).toBe(false)
    expect(sent.filter((m) => m.to === email).map((m) => m.subject)).toEqual([
      'An authenticator app was turned on',
    ])

    const asked = await login(email)
    expect(asked.status).toBe(401)
    expect(asked.body.totp).toMatchObject({ step: 'code' })
    expect(asked.body.totp).not.toHaveProperty('secret')
    expect(asked.jar.size).toBe(0)
    const token = asked.body.totp?.token
    expect((await post('/auth/totp', { token, code: wrong })).status).toBe(400)
    // Made now, not at the start: by then it could be the code that turned the app on.
    const code = app(setup.secret)
    const entered = await post('/auth/totp', { token, code })
    expect(entered.status).toBe(200)
    expect(await signedIn(entered.jar)).toBe(true)
    // A code works once, also with a new token.
    expect((await post('/auth/totp', { token, code })).status).toBe(400)
    const again = (await login(email)).body.totp?.token
    expect((await post('/auth/totp', { token: again, code })).status).toBe(400)
    expect((await audited('login')).map((e) => e.detail)).toContainEqual({ totp: 'app' })
  })

  it('keeps the secret encrypted, codes hashed, and neither in the user', async () => {
    const { email, id } = await account('editor')
    const { secret, codes, jar } = await enrol(email)
    const rows = JSON.stringify(
      await rawQuery(cwd, `select * from ${table(cwd, 'user_totp')} where "user" = ${id}`).catch(
        () => rawQuery(cwd, `select * from ${table(cwd, 'user_totp')}`),
      ),
    )
    expect(rows).toContain('revision')
    expect(rows).not.toContain(secret)
    for (const code of codes) expect(rows).not.toContain(code.replace('-', ''))
    const seen = JSON.stringify([
      await cms.findById('users', id),
      await (await call('/auth/me', jar)).json(),
      await status(jar),
      await cms.audit.list({ limit: 100 }),
    ])
    expect(seen).not.toContain(secret)
    expect(seen).not.toMatch(/recoveryCodes"|recoverySalt/)
    expect((await call('/user-totp', jar)).status).toBe(404)
  })

  it('takes each recovery code once, and tells the owner', async () => {
    const { email } = await account('editor')
    const { codes } = await enrol(email)
    sent = []
    const enter = async () =>
      post('/auth/totp', {
        token: (await login(email)).body.totp?.token,
        code: codes[0]?.toLowerCase().replace('-', ' '),
      })
    const first = await enter()
    expect(first.status).toBe(200)
    expect(await status(first.jar)).toMatchObject({ recoveryCodesLeft: 9 })
    expect(sent.map((m) => m.subject)).toEqual(['A recovery code was used'])
    expect((await enter()).status).toBe(400)
  })

  it('lets one of two requests use a code', async () => {
    const { email } = await account('editor')
    const { secret } = await enrol(email)
    const token = (await login(email)).body.totp?.token
    const code = app(secret)
    const both = await Promise.all([1, 2].map(() => post('/auth/totp', { token, code })))
    expect(both.map((r) => r.status).sort()).toEqual([200, 400])
  })

  it('replaces an app, makes new codes and turns it off only with a code', async () => {
    const { email } = await account('editor')
    const again = await enrol(email)
    const body = { password: PASSWORD }
    for (const action of ['setup', 'recovery-codes', 'off'])
      expect((await post(`/auth/totp/${action}`, body, again.jar)).status).toBe(400)
    const renewed = await post(
      '/auth/totp/recovery-codes',
      { ...body, code: app(again.secret) },
      again.jar,
    )
    expect(renewed.body.recoveryCodes).toHaveLength(10)
    // The old ones are gone.
    expect(
      (await post('/auth/totp/off', { ...body, code: again.codes[0] }, again.jar)).status,
    ).toBe(400)
    const next = renewed.body.recoveryCodes as string[]
    const setup = (await post('/auth/totp/setup', { ...body, code: next[0] }, again.jar))
      .body as unknown as { secret: string; token: string }
    expect(
      (
        await withLastCode(setup.secret, (code) =>
          post('/auth/totp/confirm', { token: setup.token, code }, again.jar),
        )
      ).status,
    ).toBe(200)
    // The new phone's code; the old phone's doesn't work.
    const token = (await login(email)).body.totp?.token
    expect((await post('/auth/totp', { token, code: app(again.secret, 1) })).status).toBe(400)
    expect(
      (await post('/auth/totp/off', { ...body, code: app(setup.secret) }, again.jar)).status,
    ).toBe(200)
    expect((await login(email)).status).toBe(200)
  })

  it('refuses a setup token from before an app was set up', async () => {
    const { email } = await account('editor')
    const { jar } = await login(email)
    const [stale, used] = await Promise.all(
      [1, 2].map(
        async () =>
          (await post('/auth/totp/setup', { password: PASSWORD }, jar)).body as unknown as {
            secret: string
            token: string
          },
      ),
    )
    const confirm = (s: typeof stale) =>
      withLastCode(String(s?.secret), (code) =>
        post('/auth/totp/confirm', { token: s?.token, code }, jar),
      )
    expect((await confirm(used)).status).toBe(200)
    expect((await confirm(stale)).body.errors?.[0]?.field).toBe('token')
  })
})

describe('the ways around it', () => {
  it('asks after a forgotten password too', async () => {
    const { email, id } = await account('editor')
    const { secret } = await enrol(email)
    sent = []
    await cms.auth.requestPasswordReset({ email })
    const token = linkIn(sent[0])
    const reset = await post('/auth/reset-password', { token, password: 'a new password' })
    expect(reset.status).toBe(401)
    expect(reset.jar.size).toBe(0)
    expect(reset.body.totp?.step).toBe('code')
    // The password did change, and its owner hears so.
    expect((await login(email)).status).toBe(401)
    expect(sent.map((m) => m.subject)).toContain('Your password was changed')
    const sessions = await cms.db.count({
      collection: 'sessions',
      where: { user: { equals: id } },
    })
    expect(sessions).toBe(0)
    const code = app(secret)
    expect((await post('/auth/totp', { token: reset.body.totp?.token, code })).status).toBe(200)
  })

  it('has an invited person with a role that must use one set it up first', async () => {
    await mustUse('writer')
    const { id } = await account('writer', { password: undefined }).catch(() => account('writer'))
    sent = []
    await cms.auth.sendPasswordLink(id)
    const taken = await post('/auth/reset-password', { token: linkIn(sent[0]), password: PASSWORD })
    expect(taken.status).toBe(401)
    expect(taken.jar.size).toBe(0)
    const totp = taken.body.totp as Required<TotpChallenge>
    expect(totp.step).toBe('setup')
    const done = await post('/auth/totp', { token: totp.token, code: app(totp.secret) })
    expect(done.status).toBe(200)
    expect(done.body.recoveryCodes).toHaveLength(10)
    expect(await signedIn(done.jar)).toBe(true)
  })

  it("doesn't take a token that is changed, of another step, or from before a new password", async () => {
    const { email, id } = await account('editor')
    const { secret } = await enrol(email)
    const other = await account('editor')
    const token = String((await login(email)).body.totp?.token)
    const [payload = '', signature] = token.split('.')
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString())
    const forge = (change: object) =>
      `${Buffer.from(JSON.stringify({ ...claims, ...change })).toString('base64url')}.${signature}`
    for (const bad of [
      forge({ u: String(other.id) }),
      forge({ s: 'setup' }),
      forge({ e: claims.e + 1 }),
      `${payload}.x`,
      '',
    ])
      expect((await post('/auth/totp', { token: bad, code: app(secret) })).status).toBe(400)
    // Signing-in tokens don't confirm an app, nor the other way round.
    const { jar } = await login(other.email)
    expect((await post('/auth/totp/confirm', { token, code: app(secret) }, jar)).status).toBe(400)
    const own = (await post('/auth/totp/setup', { password: PASSWORD }, jar)).body as unknown as {
      token: string
      secret: string
    }
    expect((await post('/auth/totp', { token: own.token, code: app(own.secret) })).status).toBe(400)
    await cms.update('users', id, { password: 'another password' } as never)
    expect((await post('/auth/totp', { token, code: app(secret) })).status).toBe(400)
  })

  it('counts wrong codes, however many come at once and from wherever', async () => {
    const { email } = await account('editor')
    const { secret } = await enrol(email)
    const code = app(secret)
    const wrong = code === '000000' ? '000001' : '000000'
    const token = (await login(email)).body.totp?.token
    const guesses = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        cms.auth
          .confirmTotp({ token: String(token), code: wrong, ip: `203.0.113.${i}` })
          .then(() => 200)
          .catch((e: { status: number }) => e.status),
      ),
    )
    expect(guesses.filter((s) => s === 400).length).toBeLessThanOrEqual(5)
    expect(guesses).toContain(429)
    // Locked for a right code as well, from any address and with a new token.
    const next = await cms.auth
      .login({ email, password: PASSWORD, ip: '203.0.113.99' })
      .catch((e) => e)
    expect(next).toBeInstanceOf(TotpRequiredError)
    await expect(
      cms.auth.confirmTotp({ token: next.totp.token, code, ip: '203.0.113.99' }),
    ).rejects.toMatchObject({ status: 429 })
  })

  it("doesn't let the right password forget wrong codes", async () => {
    const { email } = await account('editor')
    await enrol(email)
    let last = 0
    for (let i = 0; i < 6; i++) {
      const { status: at, body } = await login(email)
      last = at
      if (at === 429) break
      last = (await post('/auth/totp', { token: body.totp?.token, code: '00000A0000' })).status
    }
    expect(last).toBe(429)
  })
})

describe('roles that must use one', () => {
  it('ends their password sessions and has them set one up to sign in', async () => {
    const { email } = await account('writer')
    const editor = await account('editor')
    const [writerIn, editorIn] = [await login(email), await login(editor.email)]
    const root = (await login('root@acme.test')).jar
    const rules = (json: unknown, dry = '') =>
      call(`/admin/sign-in/rules${dry}`, root, json, 'PUT').then((r) => r.json())
    expect(await rules({ totp: ['writer'] }, '?dryRun=1')).toMatchObject({ sessionsEnded: 1 })
    expect(await signedIn(writerIn.jar)).toBe(true)
    expect(await rules({ totp: ['writer'] })).toMatchObject({ sessionsEnded: 1 })
    expect(await signedIn(writerIn.jar)).toBe(false)
    expect(await signedIn(editorIn.jar)).toBe(true)

    const asked = await login(email)
    expect(asked.status).toBe(401)
    expect(asked.jar.size).toBe(0)
    const totp = asked.body.totp as Required<TotpChallenge>
    const done = await withLastCode(totp.secret, (code) =>
      post('/auth/totp', { token: totp.token, code }),
    )
    expect(done.status).toBe(200)
    // It can't be turned off, and the setup token is spent.
    const off = { password: PASSWORD, code: app(totp.secret) }
    expect((await post('/auth/totp/off', off, done.jar)).body.errors?.[0]?.message).toContain(
      'role',
    )
    expect((await post('/auth/totp', { token: totp.token, code: app(totp.secret) })).status).toBe(
      400,
    )
    expect((await audited('totp.policy'))[0]?.detail).toMatchObject({ to: ['writer'] })
  })

  it('refuses unknown roles and those of members', async () => {
    await expect(mustUse('nobody')).rejects.toThrow(/no role/)
    await expect(mustUse('customer')).rejects.toThrow(/site members/)
  })

  it('ends a password session when the user gets such a role', async () => {
    await mustUse('writer')
    const { email, id } = await account('editor')
    const { jar } = await login(email)
    await cms.update('users', id, { name: 'Same role' } as never)
    expect(await signedIn(jar)).toBe(true)
    await cms.update('users', id, { role: 'writer' } as never)
    expect(await signedIn(jar)).toBe(false)
  })

  it('leaves single sign-on, members and API keys alone', async () => {
    await mustUse('writer', 'editor')
    const { email } = await account('writer')
    // Linked by an earlier sign-in at the provider.
    const { docs } = await cms.db.find({
      collection: 'users',
      where: { email: { equals: email } },
      sort: [],
      limit: 1,
      page: 1,
    })
    const now = new Date().toISOString()
    await cms.db.create({
      collection: 'user-identities',
      data: {
        user: docs[0]?.id,
        provider: 'acme',
        subject: 'w1',
        email,
        createdAt: now,
        updatedAt: now,
      },
    })
    const jar: Jar = new Map()
    const start = await call('/auth/acme/login', jar)
    mock.signInAs({ sub: 'w1', email })
    const at = await fetch(String(start.headers.get('location')), { redirect: 'manual' })
    await call(String(at.headers.get('location')), jar)
    expect(await signedIn(jar)).toBe(true)
    // Changing the password there doesn't make it a password session, which the rule would end.
    const changed = await call(
      `/users/${docs[0]?.id}`,
      jar,
      { password: 'another password', currentPassword: PASSWORD },
      'PATCH',
    )
    expect(changed.status).toBe(200)
    const sessions = await cms.db.find({
      collection: 'sessions',
      where: { user: { equals: docs[0]?.id as number } },
      sort: [],
      limit: 0,
      page: 1,
    })
    expect(sessions.docs.map((s) => s.method)).toEqual(['acme'])

    const customer = await account('customer')
    const member = await login(customer.email)
    expect(member.status).toBe(200)
    expect((await post('/auth/totp/setup', { password: PASSWORD }, member.jar)).status).toBe(403)
  })

  it('refuses to sign in when the rules can’t be read', async () => {
    const { email } = await account('editor')
    const find = cms.db.find
    const broken = async (args: { collection: string }) => {
      if (args.collection === 'admin-settings') throw new Error('down')
      return find.call(cms.db, args as never)
    }
    Object.assign(cms.db, { find: broken })
    try {
      expect((await login(email)).status).toBe(500)
    } finally {
      Object.assign(cms.db, { find })
    }
  })
})

describe('a lost phone', () => {
  it('is reset by another admin, never by oneself', async () => {
    const { email, id } = await account('editor')
    const { jar } = await enrol(email)
    const admin = await account('admin')
    const own = await enrol(admin.email)
    sent = []
    expect((await post('/auth/totp/reset', { user: id }, jar)).status).toBe(403)
    expect((await post('/auth/totp/reset', { user: admin.id }, own.jar)).status).toBe(403)
    expect(await status(own.jar, id)).toMatchObject({ enabled: true })
    expect((await call(`/auth/totp?user=${admin.id}`, jar)).status).toBe(403)
    expect((await post('/auth/totp/reset', { user: id }, own.jar)).body).toEqual({ reset: true })
    expect(await signedIn(jar)).toBe(false)
    expect((await login(email)).status).toBe(200)
    expect(sent.map((m) => [m.to, m.subject])).toEqual([
      [email, 'Your authenticator app was reset'],
    ])
    expect((await audited('totp.reset'))[0]).toMatchObject({
      actor: { email: admin.email },
      title: email,
    })
  })

  it('goes with its deleted user', async () => {
    const { email, id } = await account('editor')
    await enrol(email)
    await cms.delete('users', id)
    expect(await cms.db.count({ collection: 'user-totp', where: { user: { equals: id } } })).toBe(0)
  })
})

describe('across restarts', () => {
  it('asks the first admin, follows the config, and survives a new secret', async () => {
    const dir = tempProject()
    let site = await open(config(SECRET, undefined, ['admin']), dir)
    const first = await site.auth
      .registerFirstUser({ email: 'one@acme.test', password: PASSWORD })
      .catch((e: unknown) => e as TotpRequiredError)
    expect(first).toBeInstanceOf(TotpRequiredError)
    const { totp } = first as TotpRequiredError
    expect(await site.db.count({ collection: 'sessions' })).toBe(0)
    const { recoveryCodes } = await withLastCode(String(totp.secret), (code) =>
      site.auth.confirmTotp({ token: totp.token, code }),
    )
    // An editor signs in before the config asks it of editors.
    await site.create('users', {
      email: 'e@acme.test',
      password: PASSWORD,
      role: 'editor',
    } as never)
    const { token } = await site.auth.login({ email: 'e@acme.test', password: PASSWORD })
    await site.destroy()

    const enter = async (code: string) => {
      const asked = await site.auth
        .login({ email: 'one@acme.test', password: PASSWORD })
        .catch((e: unknown) => e as TotpRequiredError)
      return site.auth.confirmTotp({ token: (asked as TotpRequiredError).totp.token, code })
    }
    site = await open(config(NEW_SECRET, [SECRET], ['admin', 'editor']), dir)
    expect(await site.auth.verify(token)).toBeNull()
    await enter(app(String(totp.secret)))
    // The sign-in encrypted it again already.
    expect(await site.auth.totp.rotate()).toEqual({ resealed: 0 })
    await site.destroy()

    site = await open(config(NEW_SECRET, undefined, ['admin']), dir)
    await enter(app(String(totp.secret), 1))
    await site.destroy()

    // The secret is lost: the app can't be read, recovery codes still work.
    site = await open(config('z'.repeat(40), undefined, ['admin']), dir)
    await expect(enter('123456')).rejects.toThrow(/code/)
    expect((await enter(String(recoveryCodes?.[0]))).user.email).toBe('one@acme.test')
    await site.destroy()
  })
})
