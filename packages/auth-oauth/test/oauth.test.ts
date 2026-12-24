import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { github, oidc } from '../src/index.js'
import { type MockProvider, startMockProvider } from './mock-provider.js'

let mock: MockProvider
beforeAll(async () => {
  mock = await startMockProvider()
})
afterAll(() => mock.close())

const request = {
  redirectUri: 'http://cms.test/api/cms/auth/oidc/callback',
  state: 'state-1234567890',
  codeVerifier: 'v'.repeat(43),
  nonce: 'nonce-1234567890',
}

/** Follows the provider's redirect back, as a browser would: the URL the CMS is called with. */
async function signIn(authorize: URL): Promise<URL> {
  const response = await fetch(authorize, { redirect: 'manual' })
  return new URL(String(response.headers.get('location')))
}

describe('OpenID Connect', () => {
  const provider = () =>
    oidc({ issuer: mock.url, clientId: mock.clientId, clientSecret: mock.clientSecret })

  it('signs in with the authorization code, PKCE and nonce', async () => {
    const p = provider()
    const authorize = await p.authorizationURL(request)
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authorize.searchParams.get('scope')).toBe('openid email profile')
    mock.signInAs({ sub: 'u1', email: 'Ann@Example.com', name: 'Ann' })
    const back = await signIn(authorize)
    expect(await p.callback({ ...request, url: back })).toEqual({
      subject: 'u1',
      email: 'Ann@Example.com',
      emailVerified: true,
      name: 'Ann',
    })
  })

  it('refuses a wrong state, a wrong verifier and a wrong nonce', async () => {
    const p = provider()
    const authorize = await p.authorizationURL(request)
    mock.signInAs({ sub: 'u2', email: 'b@example.com' })
    const back = await signIn(authorize)
    await expect(p.callback({ ...request, state: 'other', url: back })).rejects.toThrow()

    mock.signInAs({ sub: 'u2', email: 'b@example.com' })
    const again = await signIn(await p.authorizationURL(request))
    await expect(
      p.callback({ ...request, codeVerifier: 'w'.repeat(43), url: again }),
    ).rejects.toThrow()

    mock.signInAs({ sub: 'u2', email: 'b@example.com' })
    const third = await signIn(await p.authorizationURL(request))
    await expect(p.callback({ ...request, nonce: 'another-nonce', url: third })).rejects.toThrow()
  })

  it('refuses an ID token the provider didn’t sign', async () => {
    const p = provider()
    mock.signInAs({ sub: 'u1', email: 'ann@example.com' })
    const url = await signIn(await p.authorizationURL(request))
    mock.forge(true)
    try {
      await expect(p.callback({ ...request, url })).rejects.toThrow(/signature/i)
    } finally {
      mock.forge(false)
    }
  })

  it('calls the provider with the given fetch', async () => {
    const called: string[] = []
    const p = oidc({
      issuer: mock.url,
      clientId: mock.clientId,
      clientSecret: mock.clientSecret,
      fetch: (url, init) => {
        called.push(new URL(url).pathname)
        return fetch(url, init)
      },
    })
    mock.signInAs({ sub: 'u1', email: 'ann@example.com' })
    const url = await signIn(await p.authorizationURL(request))
    expect((await p.callback({ ...request, url })).subject).toBe('u1')
    expect(called).toEqual(['/.well-known/openid-configuration', '/token', '/jwks'])
  })

  it('says when the email is not verified', async () => {
    const p = provider()
    mock.signInAs({ sub: 'u3', email: 'c@example.com', verified: false })
    const back = await signIn(await p.authorizationURL(request))
    expect((await p.callback({ ...request, url: back })).emailVerified).toBe(false)
  })
})

describe('GitHub', () => {
  it('signs in with the primary verified email', async () => {
    const p = github({
      clientId: mock.clientId,
      clientSecret: mock.clientSecret,
      server: { web: mock.url, api: `${mock.url}/api` },
    })
    const authorize = await p.authorizationURL(request)
    expect(authorize.pathname).toBe('/login/oauth/authorize')
    mock.signInAs({ sub: 'gh1', email: 'dev@example.com', name: 'Dev' })
    const profile = await p.callback({ ...request, url: await signIn(authorize) })
    expect(profile).toMatchObject({ email: 'dev@example.com', emailVerified: true, name: 'Dev' })
    expect(profile.subject).toMatch(/^\d+$/)
  })
})

describe('groups', () => {
  const from = async (
    claims: Record<string, unknown>,
    options: {
      groupsClaim?: string | false
      userInfo?: Record<string, unknown>
      ask?: boolean
    } = {},
  ) => {
    const p = oidc({
      issuer: mock.url,
      clientId: mock.clientId,
      clientSecret: mock.clientSecret,
      ...(options.groupsClaim === undefined ? {} : { groupsClaim: options.groupsClaim }),
    })
    mock.signInAs({
      sub: 'g1',
      email: 'g@example.com',
      claims,
      ...(options.userInfo ? { userInfo: options.userInfo } : {}),
    })
    const url = await signIn(await p.authorizationURL(request))
    const profile = await p.callback({ ...request, url, groups: options.ask !== false })
    return { can: p.groups, groups: profile.groups, truncated: profile.groupsTruncated }
  }

  it('come from the claim, as a list or one text', async () => {
    expect(await from({ groups: ['a', 1, 'b'] })).toMatchObject({ can: true, groups: ['a', 'b'] })
    expect((await from({ groups: 'a' })).groups).toEqual(['a'])
    expect((await from({ groups: [] })).groups).toEqual([])
    // Zitadel: an object, a group's name its key.
    expect((await from({ groups: { editor: { org: 'x' }, viewer: {} } })).groups).toEqual([
      'editor',
      'viewer',
    ])
    expect((await from({ roles: ['Editor'] }, { groupsClaim: 'roles' })).groups).toEqual(['Editor'])
    expect(await from({ groups: ['a'] }, { groupsClaim: false })).toEqual({})
  })

  it('are unknown when left out, and marked when there are too many', async () => {
    expect((await from({})).groups).toBeUndefined()
    expect(await from({ _claim_names: { groups: 'src1' } })).toMatchObject({ truncated: true })
    expect(await from({ hasgroups: true })).toMatchObject({ truncated: true })
  })

  it('come from userinfo only when they are asked for', async () => {
    const userInfo = { groups: ['a'] }
    expect((await from({}, { userInfo })).groups).toEqual(['a'])
    expect((await from({}, { userInfo, ask: false })).groups).toBeUndefined()
  })
})
