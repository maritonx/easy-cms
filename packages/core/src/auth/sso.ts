import { type AuthUser, type ID, isSystemAdmin } from '../access.js'
import { API_KEYS } from '../api-keys.js'
import { SESSIONS, USER_IDENTITIES, USERS } from '../builtins.js'
import type { PasswordPolicy } from '../config.js'
import type { RawDocument } from '../database.js'
import { ForbiddenError, NotFoundError, QueryError, ValidationError } from '../errors.js'
import type { EasyCMS } from '../local-api.js'
import { encode, fromBase64Url, toBase64Url } from '../runtime/bytes.js'
import { hmac, randomBytes } from '../runtime/crypto.js'
import { trimSlashes } from '../slashes.js'
import { trimChar } from '../trim.js'
import type { Session } from './auth.js'
import { type NoRoleReason, type ProviderRoleRule, roleFromGroups } from './provider-roles.js'
import type { AuthProvider, AuthProviderProfile } from './providers.js'
import { requireRecent } from './recent.js'
import type { SignInConnection } from './sign-in-providers.js'
import { passwordAllowedBy, type SignUpRule } from './sign-in-rules.js'
import { type Secrets, safeEqual, secretsOf } from './tokens.js'

/** The cookie that carries a sign-in through the provider and back. */
export const SSO_COOKIE = 'ecms-sso'
/** How long a sign-in may take at the provider. */
const PENDING_TTL = 10 * 60_000

/** A provider as the login page shows it (`GET <api>/auth/init`). */
export interface SsoProviderRef {
  id: string
  name: string
  icon: string
}

/** Settings → SSO (`GET <api>/admin/ui/sso`). */
export interface AdminSso {
  providers: (SsoProviderRef & {
    /** Give this to the provider as the redirect (callback) URL. */
    callbackURL: string | null
    details: Record<string, string>
    /** `code`: `auth.providers`; `admin`: turned on in Settings → Integrations. */
    source: 'code' | 'admin'
  })[]
  /** Who may sign in with a password: everyone, only admins, or only break-glass accounts. */
  password: 'everyone' | 'admins' | 'breakGlass'
  /** The emails of the accounts that may still use a password. */
  breakGlass?: string[]
  /** Those accounts. */
  breakGlassAccounts?: { id: ID; email: string; role: string }[]
  /** Accounts that can be chosen for break-glass: admins with a password, and those chosen. */
  breakGlassCandidates: { id: ID; email: string; role: string }[]
  /** Email domains whose people get an account when they first sign in. */
  signUp: { domains: string[]; role: string } | null
  /** Where each rule comes from: the config, or an admin (#409). */
  sources: { password: 'code' | 'admin'; signUp: 'code' | 'admin' }
  /** The config's rules, which "Use the code's value" goes back to. */
  code: {
    password: 'everyone' | 'admins' | 'breakGlass'
    breakGlass?: string[]
    signUp: { domains: string[]; role: string } | null
  }
  /** `auth.locked`: the rules can't be changed in the admin. */
  locked: boolean
  /** Problems with the config's rules (e.g. sign-up open to gmail.com). */
  warnings: string[]
  /** Roles people who sign themselves up may get: not `admin`, nor roles that change accounts. */
  signUpRoles: { key: string; name: string }[]
  /** Roles from groups (`auth.providerRoles`): the providers that can send groups. */
  /** Roles that must use an authenticator app with their password. */
  totp: {
    roles: string[]
    source: 'code' | 'admin'
    code: string[]
    /** Roles it can be asked of: not site members'. */
    options: { key: string; name: string }[]
  }
  roleRules: {
    provider: string
    name: string
    rule: ProviderRoleRule | null
    source: 'code' | 'admin'
    /** The config's rule. */
    code: ProviderRoleRule | null
  }[]
  /** Roles a group may give. */
  roles: { key: string; name: string }[]
  /** Without `serverURL`, sign-in only works in development. */
  serverURL: boolean
}

/** An outside account a user signs in with (`GET <api>/auth/identities`). */
export interface UserIdentity {
  id: ID
  provider: string
  /** The provider's name, e.g. `Google`. */
  name: string
  email: string | null
  createdAt: string
  lastUsedAt: string | null
  /** The user's role comes from their groups at this provider, so it can't be changed here. */
  setsRole?: boolean
}

/** Why a sign-in did not work, as `?sso=` on the page it ends on. */
export type SsoOutcome =
  | 'linked'
  | 'cancelled'
  | 'expired'
  | 'failed'
  | 'no-account'
  | 'link-first'
  | 'unverified'
  | 'inactive'
  | 'taken'
  /** Their groups give no role. */
  | 'no-role'
  /** The provider didn't send their groups. */
  | 'no-groups'
  /** Their role needs a second factor, and the provider didn't say they used one. */
  | 'no-mfa'
  | 'tested'

interface Pending {
  /** Provider id. */
  p: string
  s: string
  v: string
  n: string
  /** The admin page to return to. */
  r: string
  /** Linking an account to this signed-in user, instead of signing in. */
  u?: string
  /** Testing a sign-in connection (`integration:connection`) for this signed-in admin. */
  t?: string
  /** Expires at (ms). */
  e: number
}

const random = () => encode(randomBytes(32), 'base64url')

function sign(secret: string, payload: string) {
  return hmac(secret, `sso:${payload}`, 'base64url')
}

function seal(secret: string, pending: Pending): string {
  const payload = toBase64Url(pending)
  return `${payload}.${sign(secret, payload)}`
}

function unseal(secrets: Secrets, value: string | undefined): Pending | null {
  if (!value) return null
  const dot = value.lastIndexOf('.')
  if (dot <= 0) return null
  const payload = value.slice(0, dot)
  const signature = value.slice(dot + 1)
  if (![secrets].flat().some((secret) => safeEqual(signature, sign(secret, payload)))) return null
  try {
    const pending = fromBase64Url<Pending>(payload)
    return typeof pending.e === 'number' && pending.e > Date.now() ? pending : null
  } catch {
    return null
  }
}

/** Who signs in with a password, for the admin: `everyone`, `admins` or `breakGlass` accounts. */
export function passwordFor(
  policy: boolean | PasswordPolicy,
): 'everyone' | 'admins' | 'breakGlass' {
  return policy === true ? 'everyone' : policy === false ? 'admins' : 'breakGlass'
}

/** Single sign-on with `auth.providers`. Available as `cms.auth.sso`. */
export class SingleSignOn {
  /** Providers the log has already said this of. */
  private readonly unknownMfa = new Set<string>()
  constructor(private readonly cms: EasyCMS) {}

  private get config() {
    return this.cms.config
  }

  /** Providers in the config, or sign-in integrations to turn on in the admin. */
  get enabled(): boolean {
    return this.cms.signIn.possible
  }

  /** The login page's buttons. */
  async providers(): Promise<SsoProviderRef[]> {
    return (await this.cms.signIn.providers()).map((p) => ({
      id: p.id,
      name: p.name,
      icon: p.icon ?? 'key',
    }))
  }

  /**
   * Whether a user may sign in with a password: everyone, only admins, or only break-glass
   * accounts, as the config (`auth.password`) or an admin (#409) sets it.
   */
  async passwordAllowed(user: { readonly [key: string]: unknown }): Promise<boolean> {
    return passwordAllowedBy((await this.cms.signIn.rules.current()).password, user)
  }

  /** Whether a user signs in with a password only as a break-glass account. */
  async isBreakGlass(user: { readonly [key: string]: unknown }): Promise<boolean> {
    const { password } = await this.cms.signIn.rules.current()
    return password.kind === 'breakGlass' && passwordAllowedBy(password, user)
  }

  /** `<serverURL><api>/auth/<id>/callback`, or `null` without `serverURL` in production. */
  callbackURL(provider: string, origin?: string): string | null {
    const base = this.cms.auth.passwordLinkBase(origin)
    return base ? `${base}${this.config.routes.api}/auth/${provider}/callback` : null
  }

  /**
   * Starts signing in (or, with `user`, linking an account): the provider's URL to send the
   * browser to, and the sealed value of the cookie that must come back with it.
   */
  async start(
    providerId: string,
    options: {
      origin?: string
      redirect?: string | null
      user?: AuthUser
      /** They prove again that it is them: the provider should ask, not remember. */
      again?: boolean
      /** Tests a connection that may not be on yet, for this admin (`user`): nobody signs in. */
      test?: SignInConnection
    },
  ): Promise<{ url: string; cookie: string }> {
    const provider = options.test
      ? await this.cms.signIn.build(options.test)
      : await this.provider(providerId)
    const redirectUri = this.callbackURL(provider.id, options.origin)
    if (!redirectUri)
      throw new QueryError('Signing in with providers needs `serverURL` in production')
    const pending: Pending = {
      p: provider.id,
      s: random(),
      v: random(),
      n: random(),
      r: this.adminPage(options.redirect),
      ...(options.user && !options.test ? { u: String(options.user.id) } : {}),
      ...(options.test && options.user
        ? {
            t: `${options.test.integration}:${options.test.connection}`,
            u: String(options.user.id),
          }
        : {}),
      e: Date.now() + PENDING_TTL,
    }
    const url = await provider.authorizationURL({
      redirectUri,
      state: pending.s,
      codeVerifier: pending.v,
      nonce: pending.n,
      ...(options.again ? { again: true } : {}),
    })
    return { url: url.toString(), cookie: seal(this.config.secret, pending) }
  }

  /**
   * Finishes at `<api>/auth/<id>/callback`: checks the response, finds (or makes) the user and
   * starts a session. Returns where to send the browser; failures end on the login page (or the
   * account page, when linking) with `?sso=<outcome>`.
   */
  async finish(
    providerId: string,
    options: { url: URL; cookie: string | undefined; origin?: string; user: AuthUser | null },
  ): Promise<{ redirect: string; session?: Session }> {
    const admin = trimChar(this.config.admin.path, '/', { start: false })
    /** An admin page, or the site's home without the admin UI. */
    const pageURL = (name: string, query: string) =>
      this.config.admin.enabled ? `${admin}/${name}?${query}` : `${this.home()}?${query}`
    const pending = unseal(secretsOf(this.config), options.cookie)
    let email: string | null = null
    const back = async (
      name: 'login' | 'account' | 'integrations',
      outcome: SsoOutcome,
      detail: Record<string, unknown> = {},
    ) => {
      await this.cms.audit.record({
        action: 'sso.failed',
        target: 'auth',
        ...(name === 'login' ? { user: null, email } : {}),
        detail: { provider: providerId, outcome, ...detail },
      })
      const extra =
        name === 'integrations' && pending?.t ? `&integration=${pending.t.split(':')[0]}` : ''
      return { redirect: pageURL(name, `sso=${outcome}${extra}`) } as const
    }
    const page = pending?.t ? 'integrations' : pending?.u ? 'account' : 'login'
    if (!pending || pending.p !== providerId) return await back(page, 'expired')
    const state = options.url.searchParams.get('state') ?? ''
    if (!safeEqual(state, pending.s)) return await back(page, 'expired')
    if (options.url.searchParams.has('error')) return await back(page, 'cancelled')

    const test = pending.t ? this.testOf(pending.t) : null
    let provider: AuthProvider
    try {
      provider = test ? await this.cms.signIn.build(test) : await this.provider(providerId)
    } catch {
      return await back(page, 'expired')
    }
    const redirectUri = this.callbackURL(provider.id, options.origin)
    let profile: AuthProviderProfile
    let rule: ProviderRoleRule | null = null
    try {
      // Throws when the rules can't be read: letting people in with an old role would be worse.
      if (!test && !pending.u) rule = await this.cms.signIn.rules.roleRule(provider.id)
      if (!redirectUri) throw new Error('no callback URL')
      profile = await provider.callback({
        redirectUri,
        state: pending.s,
        codeVerifier: pending.v,
        nonce: pending.n,
        url: options.url,
        ...(rule || test ? { groups: true } : {}),
      })
    } catch (error) {
      this.cms.logger.warn(
        `Signing in with ${provider.name} failed: ${(error as Error).message || String(error)}`,
      )
      return await back(page, 'failed')
    }
    const subject = String(profile.subject)
    email = profile.email?.trim().toLowerCase() || null

    // Testing a connection: it worked when the provider said who signed in. Nobody signs in.
    if (test) {
      if (!options.user || String(options.user.id) !== pending.u)
        return await back('integrations', 'failed')
      await this.cms.signIn.passed(test, email, options.user)
      const query = new URLSearchParams({
        sso: 'tested',
        integration: test.integration,
        ...(email ? { email } : {}),
        // How many groups came, to see that roles from groups would work.
        ...(provider.groups
          ? {
              groups: profile.groupsTruncated
                ? 'too-many'
                : profile.groups
                  ? String(profile.groups.length)
                  : 'none',
            }
          : {}),
      })
      return { redirect: pageURL('integrations', String(query)) }
    }

    // Linking an account to the signed-in user.
    if (pending.u) {
      if (!options.user || String(options.user.id) !== pending.u)
        return await back('account', 'failed')
      const existing = await this.identity(provider.id, subject)
      if (existing && String(existing.user) !== pending.u) return await back('account', 'taken')
      if (!existing) {
        await this.addIdentity(options.user.id, provider.id, subject, email)
        const owner = await this.cms.db.findById({ collection: USERS, id: options.user.id })
        if (owner) await this.cms.auth.tellOwner(owner, 'linked', provider.name)
      }
      await this.cms.audit.record({
        action: 'sso.link',
        target: 'auth',
        user: options.user,
        detail: { provider: provider.id, email },
      })
      return { redirect: pageURL('account', 'sso=linked') }
    }

    let user: RawDocument | null = null
    const identity = await this.identity(provider.id, subject)
    if (identity) {
      user = await this.cms.db.findById({ collection: USERS, id: identity.user as ID })
    } else {
      if (!email || !profile.emailVerified)
        return await back('login', email ? 'unverified' : 'no-account')
      user = await this.userByEmail(email)
      // Staff link a provider from their account page first, unless the provider is trusted to
      // sign them in by email (`linkByEmail`): an email someone else can get at the provider
      // shouldn't open an admin's account.
      if (user && !this.isMember(user) && provider.linkByEmail !== true)
        return await back('login', 'link-first')
    }
    if (user?.active === false) return await back('login', 'inactive')

    // The role their groups give (`auth.providerRoles`), before anything is saved.
    const decision = rule ? roleFromGroups(rule, profile) : null
    if (decision && 'refused' in decision)
      return await back(
        'login',
        decision.refused === 'no-group' ? 'no-role' : 'no-groups',
        await this.refuseRole(provider, user, decision.refused, email),
      )
    if (decision && !(await this.cms.roles.exists(decision.role))) {
      this.cms.logger.error(
        `auth.providerRoles: "${decision.group ?? 'default'}" gives the role "${decision.role}", which doesn't exist`,
      )
      return await back('login', 'no-role', { reason: 'no-such-role', role: decision.role })
    }

    if (!identity) {
      // Always there: without an email it ended above.
      if (!email) return await back('login', 'no-account')
      // Matched by email for the first time, and the provider says whose it is. Until now the
      // account may have been someone else's: a sign-up nobody confirmed, or an account whose
      // email they changed to this one. So nothing set up before stays a way in, when that is
      // possible (site members) or the person is about to get another role (staff). An admin
      // has no more to gain, and may be the last one with a password.
      if (
        user &&
        (user.emailVerified === false ||
          this.isMember(user) ||
          (decision !== null && user.role !== decision.role && user.role !== 'admin'))
      )
        user = await this.claim(user, provider.id, email)
      if (!user) {
        user = await this.signUp(email, profile.name, decision?.role)
        if (user && decision)
          await this.recordRole(user, provider.id, null, decision.role, decision.group)
      }
      if (!user) return await back('login', 'no-account')
      await this.addIdentity(user.id, provider.id, subject, email)
    }
    if (!user) return await back('login', 'no-account')
    if (decision && user.role !== decision.role) {
      const from = String(user.role ?? '')
      try {
        await this.cms.update(USERS, user.id, { role: decision.role })
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error
        // E.g. the last admin, or the last break-glass one: they keep the role but don't get in
        // with one their groups no longer give.
        const why = error.errors.map((e) => e.message).join('; ')
        this.cms.logger.error(
          `${email ?? user.email} should become "${decision.role}" by their groups at ${provider.name}, but the account ${why}`,
        )
        return await back('login', 'no-role', {
          reason: 'role-not-changed',
          from,
          to: decision.role,
          why,
          sessionsEnded: await this.endAll(user.id),
        })
      }
      await this.recordRole(user, provider.id, from, decision.role, decision.group)
    }
    const found = identity ?? (await this.identity(provider.id, subject))
    if (found) {
      const { id, ...rest } = found
      await this.cms.db.update({
        collection: USER_IDENTITIES,
        id,
        data: { ...rest, email, lastUsedAt: new Date().toISOString() },
      })
    }
    if (!(await this.secondFactor(provider, profile, user.id))) return await back('login', 'no-mfa')
    const session = await this.cms.auth.createSession(user.id, { method: provider.id })
    await this.cms.audit.record({
      action: 'sso.login',
      target: 'auth',
      user: session.user,
      detail: { provider: provider.id, email },
    })
    return { redirect: pending.r, session }
  }

  /**
   * Whether a sign-in is as strong as the account's role needs (`auth.totp.requiredRoles`): the
   * provider asks for a second factor itself, so what it says decides.
   */
  private async secondFactor(
    provider: AuthProvider,
    profile: AuthProviderProfile,
    userId: ID,
  ): Promise<boolean> {
    if (provider.mfa === true) return true
    const user = await this.cms.db.findById({ collection: USERS, id: userId })
    if (!user || !(await this.cms.auth.totp.requires(user))) return true
    if (provider.mfa === 'claims') return profile.mfa === true
    if (!this.unknownMfa.has(provider.id)) {
      this.unknownMfa.add(provider.id)
      this.cms.logger.warn(
        `The role "${user.role}" must use an authenticator app with a password, but signing in with ${provider.name} doesn't show whether a second factor was used. Require one at ${provider.name} and set \`mfa: true\` on the provider, or \`mfa: 'claims'\` to check each sign-in.`,
      )
    }
    return true
  }

  /** A user's outside accounts. */
  async identities(userId: ID): Promise<UserIdentity[]> {
    if (!this.enabled) return []
    const names = new Map(this.config.auth.providers.map((p) => [p.id, p.name]))
    const active = await this.cms.signIn.providers()
    for (const p of active) names.set(p.id, p.name)
    const { roles } = await this.cms.signIn.rules.current()
    const setsRole = new Set(active.filter((p) => Object.hasOwn(roles, p.id)).map((p) => p.id))
    const { docs } = await this.cms.db.find({
      collection: USER_IDENTITIES,
      where: { user: { equals: userId } },
      sort: ['id'],
      limit: 0,
      page: 1,
    })
    return docs.map((row) => ({
      id: row.id,
      provider: String(row.provider),
      name: names.get(String(row.provider)) ?? String(row.provider),
      email: typeof row.email === 'string' ? row.email : null,
      createdAt: String(row.createdAt),
      lastUsedAt: typeof row.lastUsedAt === 'string' ? row.lastUsedAt : null,
      ...(setsRole.has(String(row.provider)) ? { setsRole: true } : {}),
    }))
  }

  /**
   * Unlinks an outside account: the user's own, or anyone's for admins. Refuses to unlink the
   * last way a user has to sign in. Their own needs a session that signed in or confirmed
   * recently. Sessions started with it end, but for the one of the signed `token`.
   */
  async unlink(actor: AuthUser, identityId: ID, token?: string): Promise<void> {
    if (!this.enabled) throw new NotFoundError(USER_IDENTITIES, identityId)
    const row = await this.cms.db.findById({ collection: USER_IDENTITIES, id: identityId })
    if (!row) throw new NotFoundError(USER_IDENTITIES, identityId)
    const own = String(row.user) === String(actor.id)
    if (!own && (!isSystemAdmin(actor) || actor.apiKey)) throw new ForbiddenError()
    if (own) requireRecent(actor)
    const user = await this.cms.db.findById({ collection: USERS, id: row.user as ID })
    const others = (await this.identities(row.user as ID)).length - 1
    const password = !!user?.passwordHash && (await this.passwordAllowed(user))
    if (others === 0 && !password)
      throw new ValidationError(USER_IDENTITIES, [
        { field: 'provider', message: 'is the only way left to sign in to this account' },
      ])
    await this.cms.db.delete({ collection: USER_IDENTITIES, id: row.id })
    await this.cms.auth.totp.endSessions(row.user as ID, (s) => s.method === row.provider, token)
    if (user) {
      const providers = [...this.config.auth.providers, ...(await this.cms.signIn.providers())]
      const name = providers.find((p) => p.id === row.provider)?.name ?? String(row.provider)
      await this.cms.auth.tellOwner(user, 'unlinked', name)
    }
    await this.cms.audit.record({
      action: 'sso.unlink',
      target: USERS,
      doc: row.user as ID,
      title: typeof user?.email === 'string' ? user.email : null,
      detail: { provider: String(row.provider), email: row.email ?? null },
    })
  }

  /** Forgets a deleted user's outside accounts. @internal */
  async forget(userId: ID): Promise<void> {
    if (!this.enabled) return
    for (const identity of await this.identities(userId))
      await this.cms.db.delete({ collection: USER_IDENTITIES, id: identity.id })
  }

  async settings(origin?: string): Promise<AdminSso> {
    const rules = this.cms.signIn.rules
    const now = await rules.current()
    const code = rules.codePassword()
    const codeSignUp = rules.codeSignUp()
    const accounts = await rules.breakGlassAccounts()
    return {
      providers: (await this.cms.signIn.active()).map(({ provider: p, source }) => ({
        id: p.id,
        name: p.name,
        icon: p.icon ?? 'key',
        callbackURL: this.callbackURL(p.id, origin),
        details: { ...(p.describe?.() ?? {}) },
        source: source === 'code' ? 'code' : 'admin',
      })),
      password: now.password.kind,
      ...(now.password.kind === 'breakGlass'
        ? {
            breakGlass: [...new Set([...now.password.emails, ...accounts.map((a) => a.email)])],
            breakGlassAccounts: accounts,
          }
        : {}),
      signUp: now.signUp,
      sources: { password: now.passwordSource, signUp: now.signUpSource },
      code: {
        password: code.kind,
        ...(code.kind === 'breakGlass' ? { breakGlass: [...code.emails] } : {}),
        signUp: codeSignUp,
      },
      locked: rules.locked,
      warnings: await rules.warnings(),
      signUpRoles: await rules.signUpRoles(),
      totp: {
        roles: now.totp,
        source: now.totpSource,
        code: rules.codeTotp(),
        options: (await this.cms.roles.options()).filter(
          (r) => !this.config.auth.members.roles.includes(r.key),
        ),
      },
      roleRules: (await this.cms.signIn.providers())
        .filter((p) => p.groups === true)
        .map((p) => ({
          provider: p.id,
          name: p.name,
          rule: Object.hasOwn(now.roles, p.id) ? (now.roles[p.id] ?? null) : null,
          source: now.rolesFromAdmin.includes(p.id) ? 'admin' : 'code',
          code: rules.codeRole(p.id),
        })),
      roles: await this.cms.roles.options(),
      breakGlassCandidates: await rules.breakGlassCandidates(),
      serverURL: !!this.config.serverURL,
    }
  }

  // -------------------------------------------------------------------------

  private async provider(id: string): Promise<AuthProvider> {
    const provider = await this.cms.signIn.provider(id)
    if (!provider) throw new NotFoundError('auth providers', id)
    return provider
  }

  /**
   * A sign-in whose groups give no role: says why in the log, for the admin. In none of the groups,
   * the person is out everywhere at once; when the provider didn't say, nothing else changes.
   */
  private async refuseRole(
    provider: AuthProvider,
    user: RawDocument | null,
    reason: NoRoleReason,
    email: string | null,
  ): Promise<Record<string, unknown>> {
    if (reason === 'no-group')
      return { reason, ...(user ? { sessionsEnded: await this.endAll(user.id) } : {}) }
    this.cms.logger.warn(
      reason === 'groups-overage'
        ? `${email ?? 'Someone'} is in more groups than ${provider.name} sends, so they have no role: send only the groups assigned to the app, or use app roles`
        : `${provider.name} sent no groups for ${email ?? 'someone'}, so they have no role: check that it sends a groups claim`,
    )
    return { reason }
  }

  /**
   * Gives an account to the person whose email it has: the password, authenticator app, linked
   * accounts and sessions it had go, and its API keys expire (an admin can extend them).
   */
  private async claim(user: RawDocument, provider: string, email: string): Promise<RawDocument> {
    const { id, ...rest } = user
    const claimed = (await this.cms.db.update({
      collection: USERS,
      id,
      data: {
        ...rest,
        passwordHash: null,
        ...(user.emailVerified === false ? { emailVerified: true } : {}),
      },
    })) as RawDocument
    await this.forget(id)
    await this.cms.auth.totp.forget(id)
    const sessionsEnded = await this.endAll(id)
    const keysExpired = await this.expireKeys(id)
    await this.cms.audit.record({
      action: 'sso.claim',
      target: USERS,
      doc: id,
      title: email,
      user: await this.cms.auth.publicUser(claimed),
      detail: { provider, password: !!user.passwordHash, sessionsEnded, keysExpired },
    })
    return claimed
  }

  /** Expires the API keys of a user that still work; how many. */
  private async expireKeys(user: ID): Promise<number> {
    if (!this.cms.config.collections.some((c) => c.slug === API_KEYS)) return 0
    const now = new Date().toISOString()
    const { docs } = await this.cms.db.find({
      collection: API_KEYS,
      where: { user: { equals: user } },
      sort: ['id'],
      limit: 0,
      page: 1,
    })
    const working = docs.filter((k) => typeof k.expiresAt !== 'string' || k.expiresAt > now)
    for (const { id, ...key } of working)
      await this.cms.db.update({ collection: API_KEYS, id, data: { ...key, expiresAt: now } })
    return working.length
  }

  /** Signs a user out everywhere; how many sessions ended. */
  private async endAll(user: ID): Promise<number> {
    const sessions = await this.cms.db.count({
      collection: SESSIONS,
      where: { user: { equals: user } },
    })
    await this.cms.auth.revokeSessions(user)
    return sessions
  }

  private async recordRole(
    user: RawDocument,
    provider: string,
    from: string | null,
    to: string,
    group: string | null,
  ): Promise<void> {
    await this.cms.audit.record({
      action: 'sso.role',
      target: USERS,
      doc: user.id,
      title: typeof user.email === 'string' ? user.email : null,
      detail: { provider, from, to, group },
    })
  }

  /** The connection a test is for, from `integration:connection`. */
  private testOf(value: string): SignInConnection {
    const at = value.indexOf(':')
    return { integration: value.slice(0, at), connection: value.slice(at + 1) }
  }

  /**
   * Only pages of the admin: anything else (another site) goes to the admin's home. Without the
   * admin UI, any path of this site, else the site's home.
   */
  private adminPage(redirect: string | null | undefined): string {
    const admin = trimSlashes(this.config.admin.path, 'end')
    const enabled = this.config.admin.enabled
    if (
      typeof redirect === 'string' &&
      (enabled
        ? redirect === admin || redirect.startsWith(`${admin}/`)
        : redirect.startsWith('/')) &&
      !redirect.startsWith('//') &&
      !redirect.includes('\\')
    )
      return redirect
    return enabled ? `${admin}/` : this.home()
  }

  /** The site's home (`admin.siteURL`, else `/`), where sign-in ends without the admin UI. */
  private home(): string {
    return this.config.admin.siteURL || '/'
  }

  private async identity(provider: string, subject: string): Promise<RawDocument | undefined> {
    const { docs } = await this.cms.db.find({
      collection: USER_IDENTITIES,
      where: { and: [{ provider: { equals: provider } }, { subject: { equals: subject } }] },
      sort: [],
      limit: 1,
      page: 1,
    })
    return docs[0]
  }

  private async addIdentity(user: ID, provider: string, subject: string, email: string | null) {
    const now = new Date().toISOString()
    await this.cms.db.create({
      collection: USER_IDENTITIES,
      data: { user, provider, subject, email, lastUsedAt: now, createdAt: now, updatedAt: now },
    })
  }

  private async userByEmail(email: string): Promise<RawDocument | null> {
    const { docs } = await this.cms.db.find({
      collection: USERS,
      where: { email: { equals: email } },
      sort: [],
      limit: 1,
      page: 1,
    })
    return docs[0] ?? null
  }

  /** A new account for people from the sign-up domains (`auth.providerSignUp`, or the admin's). */
  private async signUp(
    email: string,
    name: string | undefined,
    role?: string,
  ): Promise<RawDocument | null> {
    const rule: SignUpRule | null = (await this.cms.signIn.rules.current()).signUp
    if (!rule) return null
    const domain = email.slice(email.lastIndexOf('@') + 1)
    if (!rule.domains.some((d) => d.toLowerCase() === domain)) return null
    const created = await this.cms.create(USERS, {
      email,
      // Their groups' role, when roles come from groups.
      role: role ?? rule.role,
      active: true,
      ...(name ? { name } : {}),
    })
    this.cms.logger.info(`${email} signed up with a provider`)
    return this.cms.db.findById({ collection: USERS, id: created.id as ID })
  }

  /** A site member (`auth.members`): matched by email, like any shop or site account. */
  private isMember(user: RawDocument): boolean {
    return (this.config.auth.members?.roles ?? []).includes(String(user.role))
  }
}
