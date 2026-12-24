import { oidc } from '@easy-cms/auth-oauth'
import {
  type AdminSso,
  createRestHandler,
  defineConfig,
  type ProviderRoleRule,
  type RestHandler,
  type UserIdentity,
} from '@easy-cms/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  type MockAccount,
  type MockProvider,
  startMockProvider,
} from '../../auth-oauth/test/mock-provider.js'
import { db, open, SECRET, tempProject } from './helpers.js'

/** Roles from the identity provider's groups (#164, ADR-0083), set in the config or the admin. */
let mock: MockProvider
let cms: Awaited<ReturnType<typeof open>>
let handle: RestHandler

const ORIGIN = 'http://cms.test'
const API = `${ORIGIN}/api/cms`
const ADMINS = '6F9619FF-8B86-D011-B42D-00C04FC964FF'

const RULE: ProviderRoleRule = {
  groups: [
    { group: ADMINS, role: 'admin', name: 'CMS admins' },
    { group: 'editors', role: 'editor' },
    { group: 'readers', role: 'viewer' },
  ],
}

const provider = (id: string, groupsClaim?: string | false) =>
  oidc({
    id,
    name: id,
    issuer: mock.url,
    clientId: mock.clientId,
    clientSecret: mock.clientSecret,
    linkByEmail: true,
    ...(groupsClaim === undefined ? {} : { groupsClaim }),
  })

type Jar = Map<string, string>
function keep(jar: Jar, response: Response) {
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(';')[0] as string
    const eq = pair.indexOf('=')
    const value = decodeURIComponent(pair.slice(eq + 1))
    if (value === '' || /max-age=0/i.test(header)) jar.delete(pair.slice(0, eq))
    else jar.set(pair.slice(0, eq), value)
  }
}
async function call(path: string, jar: Jar, init: { method?: string; json?: unknown } = {}) {
  const response = await handle(
    new Request(path.startsWith('http') ? path : `${API}${path}`, {
      method: init.method ?? 'GET',
      ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
      headers: {
        cookie: [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '),
        origin: ORIGIN,
        ...(init.json !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(jar.has('ecms-csrf') ? { 'x-csrf-token': jar.get('ecms-csrf') as string } : {}),
      },
    }),
  )
  keep(jar, response)
  return response
}
async function passwordLogin(email: string): Promise<Jar> {
  const jar: Jar = new Map()
  await call('/auth/login', jar, { method: 'POST', json: { email, password: 'password123' } })
  return jar
}
/** Signs in at a provider as an account in `groups` (`undefined`: the claim is left out). */
async function signIn(
  email: string,
  groups: unknown,
  { id = 'acme', ...more }: Partial<MockAccount> & { id?: string } = {},
) {
  const jar: Jar = new Map()
  const start = await call(`/auth/${id}/login`, jar)
  mock.signInAs({
    sub: `sub-${email}`,
    email,
    ...(groups === undefined ? {} : { claims: { groups } }),
    ...more,
  })
  const atProvider = await fetch(String(start.headers.get('location')), { redirect: 'manual' })
  const back = await call(String(atProvider.headers.get('location')), jar)
  return { jar, location: String(back.headers.get('location')) }
}
const me = async (jar: Jar) =>
  ((await (await call('/auth/me', jar)).json()) as { user: { email: string; role: string } | null })
    .user
const userOf = async (email: string) =>
  (await cms.find('users', { where: { email: { equals: email } } })).docs[0]
const audit = async (action: string) =>
  (
    await cms.db.find({
      collection: 'audit-logs',
      where: { action: { equals: action } },
      sort: ['id'],
      limit: 0,
      page: 1,
    })
  ).docs
const rules = (jar: Jar, json: unknown, dryRun = false) =>
  call(`/admin/sign-in/rules${dryRun ? '?dryRun=1' : ''}`, jar, { method: 'PUT', json })
const sso = async (jar: Jar) => (await (await call('/admin/ui/sso', jar)).json()) as AdminSso
const messages = async (response: Response) =>
  ((await response.json()) as { errors: { message: string }[] }).errors
    .map((e) => e.message)
    .join('; ')

let admin: Jar

beforeAll(async () => {
  mock = await startMockProvider()
  cms = await open(
    defineConfig({
      secret: SECRET,
      db: db(),
      serverURL: ORIGIN,
      audit: {},
      auth: {
        roles: ['admin', 'editor', 'viewer'],
        providers: [provider('acme'), provider('plain'), provider('nogroups', false)],
        providerSignUp: { domains: ['acme.test'], role: 'viewer' },
        providerRoles: { acme: RULE },
      },
      collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
    }),
    tempProject(),
  )
  handle = createRestHandler(cms)
  for (const [email, role] of [
    ['admin@x.co', 'admin'],
    ['ann@x.co', 'editor'],
    ['bob@x.co', 'editor'],
  ] as const)
    await cms.create('users', { email, password: 'password123', role })
  admin = await passwordLogin('admin@x.co')
})
afterAll(async () => {
  await cms.destroy()
  await mock.close()
})

describe('the role at each sign-in', () => {
  it('follows the groups, up and down, and is recorded', async () => {
    const up = await signIn('ann@x.co', ['other', ADMINS.toLowerCase(), 'readers'])
    expect(await me(up.jar)).toMatchObject({ email: 'ann@x.co', role: 'admin' })
    expect((await audit('sso.role')).at(-1)?.detail).toEqual({
      provider: 'acme',
      from: 'editor',
      to: 'admin',
      group: ADMINS,
    })
    const count = (await audit('sso.role')).length
    const down = await signIn('ann@x.co', ['readers'])
    expect((await me(down.jar))?.role).toBe('viewer')
    // The session she already had has the new role too.
    expect((await me(up.jar))?.role).toBe('viewer')
    // The same role again changes nothing.
    await signIn('ann@x.co', ['readers'])
    expect(await audit('sso.role')).toHaveLength(count + 1)
  })

  it('takes the first match in the order of the rule, not of the groups', async () => {
    expect((await me((await signIn('ann@x.co', ['readers', 'editors'])).jar))?.role).toBe('editor')
    // Names are compared exactly.
    expect((await signIn('ann@x.co', ['Editors'])).location).toBe('/admin/login?sso=no-role')
  })

  it('gives new people the role of their group, and refused people no account', async () => {
    const { jar } = await signIn('new@acme.test', ['editors'])
    expect((await me(jar))?.role).toBe('editor')
    expect((await signIn('out@acme.test', ['other'])).location).toBe('/admin/login?sso=no-role')
    expect(await userOf('out@acme.test')).toBeUndefined()
    // A group gives a role, not an account: that stays with the sign-up domains.
    expect((await signIn('eve@elsewhere.test', ['editors'])).location).toBe(
      '/admin/login?sso=no-account',
    )
  })
})

describe('people who get no role', () => {
  it('in none of the groups: refused and signed out everywhere, the role kept', async () => {
    // Her first sign-in here changed her role, which took the password she had before.
    const ann = await userOf('ann@x.co')
    await cms.update('users', ann?.id as number, { password: 'password123' })
    const before = await signIn('ann@x.co', ['editors'])
    const password = await passwordLogin('ann@x.co')
    expect((await signIn('ann@x.co', [])).location).toBe('/admin/login?sso=no-role')
    expect(await me(before.jar)).toBeNull()
    expect(await me(password)).toBeNull()
    expect((await userOf('ann@x.co'))?.role).toBe('editor')
    expect((await audit('sso.failed')).at(-1)?.detail).toMatchObject({
      outcome: 'no-role',
      reason: 'no-group',
      sessionsEnded: 2,
    })
  })

  it('groups left out, or too many to send: refused, nothing else changes', async () => {
    const { jar } = await signIn('ann@x.co', ['editors'])
    expect((await signIn('ann@x.co', undefined)).location).toBe('/admin/login?sso=no-groups')
    expect((await audit('sso.failed')).at(-1)?.detail).toMatchObject({ reason: 'groups-missing' })
    // As Entra ID answers over 200 groups.
    const overage = await signIn('ann@x.co', undefined, {
      claims: {
        _claim_names: { groups: 'src1' },
        _claim_sources: { src1: { endpoint: 'https://graph.example/getMemberObjects' } },
      },
    })
    expect(overage.location).toBe('/admin/login?sso=no-groups')
    expect((await audit('sso.failed')).at(-1)?.detail).toMatchObject({ reason: 'groups-overage' })
    expect(await me(jar)).toMatchObject({ role: 'editor' })
  })

  it('reads groups from the userinfo endpoint when the ID token has none', async () => {
    const { jar } = await signIn('ann@x.co', undefined, { userInfo: { groups: ['readers'] } })
    expect((await me(jar))?.role).toBe('viewer')
  })

  it('never takes the role of the last admin, and does not let them in either', async () => {
    const link = await signIn('admin@x.co', [ADMINS])
    expect((await me(link.jar))?.role).toBe('admin')
    expect((await signIn('admin@x.co', ['readers'])).location).toBe('/admin/login?sso=no-role')
    expect((await userOf('admin@x.co'))?.role).toBe('admin')
    expect((await audit('sso.failed')).at(-1)?.detail).toMatchObject({
      reason: 'role-not-changed',
      to: 'viewer',
    })
    admin = await passwordLogin('admin@x.co')
  })

  it('refuses deactivated people whatever their groups say', async () => {
    const ann = await userOf('ann@x.co')
    await cms.update('users', ann?.id as number, { active: false })
    expect((await signIn('ann@x.co', [ADMINS])).location).toBe('/admin/login?sso=inactive')
    expect((await userOf('ann@x.co'))?.role).toBe('viewer')
    await cms.update('users', ann?.id as number, { active: true })
  })
})

describe('other providers, and changing roles by hand', () => {
  it('leaves people who sign in with a provider without a rule alone', async () => {
    const { jar } = await signIn('bob@x.co', [ADMINS], { id: 'plain' })
    expect((await me(jar))?.role).toBe('editor')
    const bob = await userOf('bob@x.co')
    const changed = await call(`/users/${bob?.id}`, admin, {
      method: 'PATCH',
      json: { role: 'viewer' },
    })
    expect(changed.status).toBe(200)
  })

  it('refuses to change a role that comes from groups, but not the rest of the account', async () => {
    const ann = await userOf('ann@x.co')
    const refused = await call(`/users/${ann?.id}`, admin, {
      method: 'PATCH',
      json: { role: 'admin' },
    })
    expect(refused.status).toBe(400)
    expect(await messages(refused)).toMatch(/comes from their groups at acme/)
    const name = await call(`/users/${ann?.id}`, admin, { method: 'PATCH', json: { name: 'Ann' } })
    expect(name.status).toBe(200)
    const identities = (await (
      await call(`/auth/identities?user=${ann?.id}`, admin)
    ).json()) as UserIdentity[]
    expect(identities).toMatchObject([{ provider: 'acme', setsRole: true }])
  })
})

describe('the rules in the admin', () => {
  it('lists the providers that send groups, with the rule from the code', async () => {
    const view = await sso(admin)
    expect(view.roleRules.map((r) => [r.provider, r.source, r.rule !== null])).toEqual([
      ['acme', 'code', true],
      ['plain', 'code', false],
    ])
    expect(view.roles.map((r) => r.key)).toEqual(['admin', 'editor', 'viewer'])
    expect(view.warnings).toEqual([])
  })

  it('refuses wrong rules', async () => {
    const wrong = async (roles: unknown) => {
      const response = await rules(admin, { roles })
      expect(response.status).toBe(400)
      return messages(response)
    }
    const groups = [{ group: 'a', role: 'editor' }]
    expect(await wrong({ nope: { groups } })).toMatch(/no provider "nope"/)
    expect(await wrong({ nogroups: { groups } })).toMatch(/doesn't send groups/)
    expect(await wrong({ plain: { groups: [] } })).toMatch(/at least one group/)
    expect(await wrong({ plain: { groups: [...groups, ...groups] } })).toMatch(/listed twice/)
    expect(await wrong({ plain: { groups: [{ group: 'a', role: 'boss' }] } })).toMatch(/no role/)
    expect(await wrong({ plain: { groups, default: 'admin' } })).toMatch(
      /can change other accounts/,
    )
    expect(await wrong(JSON.parse('{"__proto__": {"groups": []}}'))).toMatch(/no provider/)
  })

  it('says who it affects, then applies to the next sign-in and is recorded', async () => {
    const rule = {
      groups: [{ group: ' staff ', role: 'editor', name: 'Staff' }],
      default: 'viewer',
    }
    const preview = await rules(admin, { roles: { plain: rule } }, true)
    expect(await preview.json()).toEqual({ passwordLost: 0, sessionsEnded: 0, roleAccounts: 1 })
    expect((await rules(admin, { roles: { plain: rule } })).status).toBe(200)
    expect((await sso(admin)).roleRules[1]).toMatchObject({
      source: 'admin',
      rule: { groups: [{ group: 'staff', role: 'editor', name: 'Staff' }], default: 'viewer' },
      code: null,
    })
    expect((await audit('sign-in.rules')).at(-1)?.detail).toMatchObject({
      roles: { plain: { from: null, to: { default: 'viewer' } } },
    })
    expect((await me((await signIn('bob@x.co', ['staff'], { id: 'plain' })).jar))?.role).toBe(
      'editor',
    )
    // In none of the groups: the default. Without the claim it is still refused.
    expect((await me((await signIn('bob@x.co', [], { id: 'plain' })).jar))?.role).toBe('viewer')
    expect((await signIn('bob@x.co', undefined, { id: 'plain' })).location).toContain('no-groups')
  })

  it('refuses rules after which no admin has another way in', async () => {
    // The only admin loses the password: acme sets the role, plain would too.
    const id = (await userOf('admin@x.co'))?.id as number
    const row = await cms.db.findById({ collection: 'users', id })
    const { id: _id, ...rest } = row as { id: number }
    expect((await rules(admin, { roles: { plain: null } })).status).toBe(200)
    await signIn('admin@x.co', undefined, { id: 'plain' })
    await cms.db.update({ collection: 'users', id, data: { ...rest, passwordHash: null } })
    const refused = await rules(admin, {
      roles: { plain: { groups: [{ group: 'a', role: 'admin' }] } },
    })
    expect(refused.status).toBe(400)
    expect(await messages(refused)).toMatch(/keep an admin with a password/)
    await cms.db.update({ collection: 'users', id, data: rest })
  })

  it("turns off the code's rule, and goes back to it with reset-sign-in", async () => {
    expect((await rules(admin, { roles: { acme: null } })).status).toBe(200)
    // The role she has stays.
    expect((await me((await signIn('ann@x.co', undefined)).jar))?.role).toBe('viewer')
    expect((await cms.signIn.reset(null)).rules).toBe(true)
    const view = await sso(admin)
    expect(view.roleRules[0]).toMatchObject({ source: 'code', rule: RULE })
    expect((await signIn('ann@x.co', undefined)).location).toContain('no-groups')
    // Saving what the code says keeps nothing.
    await rules(admin, { roles: { acme: RULE } })
    expect((await sso(admin)).roleRules[0]?.source).toBe('code')
  })

  it('lets nobody in when the rules cannot be read', async () => {
    const find = cms.db.find.bind(cms.db)
    await cms.signIn.reset(null)
    await rules(admin, { roles: { acme: null } }) // forgets what was read
    ;(cms.signIn.rules as unknown as { cached: null }).cached = null
    cms.db.find = (async (args: Parameters<typeof find>[0]) => {
      if (args.collection === 'admin-settings') throw new Error('down')
      return find(args)
    }) as typeof cms.db.find
    try {
      expect((await signIn('ann@x.co', ['editors'])).location).toBe('/admin/login?sso=failed')
    } finally {
      cms.db.find = find
      await cms.signIn.reset(null)
    }
  })
})

describe('auth.locked', () => {
  it("keeps the code's rule, and warns when no admin has another way in", async () => {
    const locked = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        serverURL: ORIGIN,
        auth: { locked: true, providers: [provider('acme')], providerRoles: { acme: RULE } },
        collections: [],
      } as never),
      tempProject(),
    ).catch((error: Error) => error)
    // "viewer" is not a role there.
    expect(String(locked)).toMatch(/auth\.providerRoles\.acme\.groups\[2\]\.role/)

    const ok = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        serverURL: ORIGIN,
        auth: {
          locked: true,
          providers: [provider('acme')],
          providerRoles: { acme: { groups: [{ group: 'editors', role: 'editor' }] } },
        },
        collections: [],
      }),
      tempProject(),
    )
    try {
      const user = await ok.create('users', { email: 'root@x.co', role: 'admin' })
      expect((await ok.auth.sso.settings(ORIGIN)).warnings.join()).toMatch(
        /no admin can sign in another way/,
      )
      await expect(
        ok.signIn.rules.set({ ...user, role: 'admin' } as never, { roles: { acme: null } }),
      ).rejects.toThrow(/auth\.locked/)
    } finally {
      await ok.destroy()
    }
  })
})
