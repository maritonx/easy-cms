import type { AuthUser, ID, RequestContext, Where } from '../access.js'
import { stripFields } from '../access-control.js'
import {
  API_KEYS,
  type ApiKeyContext,
  type ApiKeyPermissions,
  isApiKey,
  parseApiKey,
  secretMatches,
} from '../api-keys.js'
import { auditContext } from '../audit.js'
import { LOGIN_ATTEMPTS, SESSIONS, USERS } from '../builtins.js'
import { clientNetwork } from '../client-network.js'
import type { RawDocument } from '../database.js'
import { hasEmail } from '../email-providers.js'
import {
  errorText,
  ForbiddenError,
  NotFoundError,
  QueryError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from '../errors.js'
import type { EasyCMS } from '../local-api.js'
import { hmac } from '../runtime/crypto.js'
import { checkFormToken, formToken, verifyTurnstile } from '../spam.js'
import { trimChar } from '../trim.js'
import { isBreached } from './breached.js'
import { cookieValue, SESSION_COOKIE } from './cookie.js'
import type { AccountChange } from './emails.js'
import { DEFAULT_PASSWORD_EMAILS } from './emails.js'
import { fakeVerify, hashPassword, needsRehash, verifyPassword } from './password.js'
import { requireRecent, SESSION, type SessionInfo } from './recent.js'
import { byPassword, passwordAllowedBy, policyName } from './sign-in-rules.js'
import { SingleSignOn } from './sso.js'
import {
  csrfMatches,
  csrfToken,
  emailFingerprint,
  hashToken,
  newToken,
  type PasswordPurpose,
  passwordFingerprint,
  passwordTokenMatches,
  readPasswordToken,
  safeEqual,
  secretsOf,
  signPasswordToken,
  signToken,
  unsignToken,
} from './tokens.js'
import { Totp, TotpRequiredError } from './totp.js'

export interface LoginArgs {
  readonly email: string
  readonly password: string
  /** Client IP, used together with the email for rate limiting. */
  readonly ip?: string | undefined
}

export interface Session {
  readonly user: AuthUser
  /** Signed session token, the value of the session cookie. */
  readonly token: string
  /** Send back in the `X-CSRF-Token` header on cookie-authenticated writes. */
  readonly csrfToken: string
  readonly expiresAt: string
}

const INVALID = 'Invalid email or password'
/** What sign-up tokens sign, and the least time between loading the form and sending it. */
const SIGNUP_FORM = 'easy-cms-signup'
const SIGNUP_MIN_TIME = 2_000
const SIGNUP_LIMITED = 'Too many sign-ups from this address. Try again later.'
/** The hidden field of the sign-up form that bots fill in. */
export const SIGNUP_HONEYPOT = 'website'

/** Whether a user is a site member (`auth.members.roles`): marks them so. */
export function asMember(user: AuthUser, memberRoles: readonly string[]): AuthUser {
  const member = memberRoles.includes(String(user.role))
  if (member === (user.member === true)) return user
  if (member) return { ...user, member: true }
  const { member: _member, ...rest } = user
  return rest as AuthUser
}

export interface SignupArgs {
  readonly email: string
  readonly password: string
  readonly name?: string | undefined
  /** From `GET <api>/auth/signup`: the form was loaded a moment ago. */
  readonly token?: unknown
  /** The hidden field; bots fill it in. */
  readonly honeypot?: unknown
  /** The Cloudflare Turnstile response, with `signup.turnstile`. */
  readonly turnstile?: unknown
  readonly ip?: string | undefined
  /** The request's origin: used for the link only in development, without a site URL. */
  readonly origin?: string | undefined
  readonly locale?: string | undefined
  /** The request's context (`onRequest`), e.g. the tenant: given to the users' hooks. */
  readonly context?: RequestContext
}

/** What signing up did: a link was emailed to confirm, or (without `verifyEmail`) a session. */
export type SignupResult = { readonly verify: true } | (Session & { readonly verify: false })
/** "Forgot password" requests per email (and IP) within `lockWindow`; more are ignored quietly. */
const RESET_REQUESTS = 3

/** Where a password link is opened from, and the language of its email. */
export interface PasswordLinkOptions {
  /** The request's origin: used for the link only in development, when `serverURL` is not set. */
  readonly origin?: string | undefined
  /** `en` or `th`. Default: `admin.locale`. */
  readonly locale?: string | undefined
}

/** Login, logout and session verification. Available as `cms.auth`. */
export class Auth {
  /** Signing in with outside accounts (`auth.providers`). */
  readonly sso: SingleSignOn
  /** Codes from an authenticator app, with a password. */
  readonly totp: Totp

  constructor(private readonly cms: EasyCMS) {
    this.sso = new SingleSignOn(cms)
    this.totp = new Totp(cms)
  }

  private get db() {
    return this.cms.db
  }

  private get config() {
    return this.cms.config
  }

  /**
   * Checks credentials and starts a session. Throws `UnauthorizedError`, `TooManyRequestsError`, or
   * `TotpRequiredError` when the password was right and a code comes next (`confirmTotp`).
   */
  async login(args: LoginArgs): Promise<Session> {
    const email = typeof args.email === 'string' ? args.email.trim().toLowerCase() : ''
    const password = typeof args.password === 'string' ? args.password : ''
    const key = this.attemptKey(email, args.ip)
    if (args.ip === undefined) this.warnNoClientIp()
    let forget: () => Promise<void>
    try {
      forget = await this.countLogin(email, key, args.ip)
    } catch (error) {
      await this.cms.audit.record({ action: 'login.locked', target: 'auth', user: null, email })
      throw error
    }

    const [user] = email
      ? (
          await this.db.find({
            collection: USERS,
            where: { email: { equals: email } },
            sort: [],
            limit: 1,
            page: 1,
          })
        ).docs
      : []
    const hash = typeof user?.passwordHash === 'string' ? user.passwordHash : undefined
    const valid =
      user && hash && password ? await verifyPassword(password, hash) : await fakeVerify(password)

    if (!user || !valid || user.active === false) {
      await this.cms.audit.record({
        action: 'login.failed',
        target: 'auth',
        user: null,
        email,
        detail: {
          reason: !user
            ? 'unknown email'
            : user.active === false
              ? 'deactivated'
              : 'wrong password',
        },
      })
      throw new UnauthorizedError(INVALID)
    }
    // The password was right: not a failure.
    await forget()
    // Accounts made by signing up confirm their email first.
    if (user.emailVerified === false) {
      await this.cms.audit.record({
        action: 'login.failed',
        target: 'auth',
        user: null,
        email,
        detail: { reason: 'email not confirmed' },
      })
      throw new UnauthorizedError('Confirm your email first: follow the link we sent you')
    }
    // With `auth.password: false`, only admins sign in with a password; with `{ breakGlass }`,
    // only those accounts.
    if (!(await this.sso.passwordAllowed(user))) {
      await this.cms.audit.record({
        action: 'login.failed',
        target: 'auth',
        user: null,
        email,
        detail: { reason: 'passwords are off' },
      })
      const names = (await this.cms.signIn.providers()).map((p) => p.name)
      throw new UnauthorizedError(
        names.length ? `Sign in with ${names.join(' or ')}` : 'Sign in with a provider',
      )
    }
    // A hash made with older parameters is replaced while the password is at hand.
    let current = user
    if (hash && needsRehash(hash)) {
      const { id: _id, ...rest } = user
      current = await this.db
        .update({
          collection: USERS,
          id: user.id,
          data: { ...rest, passwordHash: await hashPassword(password) },
        })
        .catch((error: unknown) => {
          this.cms.logger.warn(`Could not update a password hash: ${errorText(error)}`)
          return user
        })
    }
    await this.deleteExpiredSessions(user.id)
    // Failures still count until the code is right too: a known password mustn't buy more guesses.
    await this.checkSecondStep(current)
    await this.clearFailures(key)
    return this.signedIn(current)
  }

  /** The session of a finished password sign-in, recorded. */
  private async signedIn(user: RawDocument, detail?: Record<string, unknown>): Promise<Session> {
    const session = await this.startSession(user, 'password')
    // A break-glass account bypasses single sign-on and its MFA: recorded as such, for the
    // dashboard and whoever reviews the log.
    await this.cms.audit.record({
      action: (await this.sso.isBreakGlass(user)) ? 'login.breakGlass' : 'login',
      target: 'auth',
      user: session.user,
      ...(detail ? { detail } : {}),
    })
    return session
  }

  /**
   * Every way of signing in with a password passes here before its session starts. Throws
   * `TotpRequiredError` when the account signs in with a code too, or must set an app up.
   */
  private async checkSecondStep(user: RawDocument): Promise<void> {
    const totp = await this.totp.challenge(user)
    if (totp) throw new TotpRequiredError(totp)
  }

  /**
   * The second step after `TotpRequiredError`: checks the code from the app (or a recovery code) and
   * starts the session. When the step was to set an app up, also returns the recovery codes, which
   * can't be read again. Wrong codes count as failed logins.
   */
  async confirmTotp(args: {
    token: string
    code: string
    ip?: string | undefined
    locale?: string | undefined
  }): Promise<Session & { recoveryCodes?: string[] }> {
    const { user, claims, row } = await this.totp.readTicket(args.token, 'signin')
    // Passwords may have been turned off since.
    if (!(await this.sso.passwordAllowed(user))) throw new UnauthorizedError(INVALID)
    try {
      return await this.limited(user, args.ip, async () => {
        if (claims.s === 'setup') {
          const recoveryCodes = await this.totp.enable(user, row, claims, args.code, {
            locale: args.locale,
            actor: await this.toAuthUser(user),
          })
          return { ...(await this.signedIn(user, { totp: 'setup' })), recoveryCodes }
        }
        const used = await this.totp.use(user, row as RawDocument, args.code)
        const session = await this.signedIn(user, { totp: used })
        if (used === 'recovery') await this.totp.recoveryUsed(user, args.locale)
        return session
      })
    } catch (error) {
      if (error instanceof ValidationError || error instanceof TooManyRequestsError)
        await this.cms.audit.record({
          action: error instanceof TooManyRequestsError ? 'login.locked' : 'login.failed',
          target: 'auth',
          user: null,
          email: String(user.email),
          ...(error instanceof ValidationError ? { detail: { reason: 'wrong code' } } : {}),
        })
      throw error
    }
  }

  /**
   * Runs a check of the user's password or code with the login limit, per address and for the whole
   * account (a code is only six digits, and addresses are cheap). The attempt counts before it is
   * checked, so many at once can't pass the limit together; success forgets them. @internal
   */
  async limited<T>(user: RawDocument, ip: string | undefined, check: () => Promise<T>): Promise<T> {
    const keys = [this.attemptKey(String(user.email).toLowerCase(), ip), `totp:${user.id}`]
    for (const key of keys) await this.checkRateLimit(key)
    for (const key of keys) await this.recordFailure(key)
    for (const key of keys) await this.checkRateLimit(key, undefined, 1)
    const result = await check()
    for (const key of keys) await this.clearFailures(key)
    return result
  }

  /**
   * Creates the first admin. Only works while there are no users, and with `auth.setupCode`
   * (`EASY_CMS_SETUP_CODE`) only with that code.
   */
  async registerFirstUser(args: {
    email: string
    password: string
    name?: string
    setupCode?: string
    ip?: string | undefined
  }): Promise<Session> {
    if (await this.hasUsers()) throw new ForbiddenError('An admin already exists')
    const code = this.setupCode()
    if (code) {
      const key = this.attemptKey('setup', args.ip)
      await this.checkRateLimit(key)
      const given = String(args.setupCode ?? '').trim()
      // One we made reads the same in any case.
      const own = !this.config.auth.setupCode
      if (!safeEqual(own ? given.toUpperCase() : given, own ? code : code.trim())) {
        await this.recordFailure(key)
        throw new ValidationError(USERS, [{ field: 'setupCode', message: 'is not the setup code' }])
      }
    }
    const user = await this.cms.create(USERS, {
      email: args.email,
      password: args.password,
      role: 'admin',
      active: true,
      ...(args.name ? { name: args.name } : {}),
    })
    const raw = (await this.db.findById({ collection: USERS, id: user.id })) as RawDocument
    await this.cms.audit.record({
      action: 'setup',
      target: 'auth',
      user: await this.toAuthUser(raw),
      detail: { setupCode: code !== null },
    })
    await this.checkSecondStep(raw)
    return this.startSession(raw, 'password')
  }

  /**
   * The code the first admin must enter, or `null` for none: `auth.setupCode`
   * (`EASY_CMS_SETUP_CODE`), else in production one made from the secret, so every server has the
   * same. The start writes that one to the log. @internal
   */
  setupCode(): string | null {
    const { setupCode } = this.config.auth
    if (setupCode === false) return null
    if (setupCode) return setupCode
    if (process.env.NODE_ENV !== 'production') return null
    const made = hmac(this.config.secret, 'setup-code', 'hex').slice(0, 12).toUpperCase()
    return made.replace(/(.{4})(?=.)/g, '$1-')
  }

  // --- Members signing up (`auth.members.signUp`) ---------------------------------------------

  /** What a sign-up form needs: a token proving when it was loaded, and Turnstile's site key. */
  signupForm(): { token: string; turnstile: string | null; verifyEmail: boolean } {
    const signup = this.config.auth.members.signUp
    if (!signup) throw new NotFoundError(USERS, 'signup')
    return {
      token: formToken(this.config.secret, SIGNUP_FORM),
      turnstile: signup.turnstile?.siteKey ?? null,
      verifyEmail: signup.verifyEmail !== false,
    }
  }

  /**
   * Creates a member's account (`auth.members.signUp`). With `verifyEmail` (the default), emails
   * a link to confirm the address and answers the same whether or not the email has an account;
   * otherwise starts a session. Throws `ValidationError` for spam checks and bad input.
   */
  async signup(args: SignupArgs): Promise<SignupResult> {
    const signup = this.config.auth.members.signUp
    if (!signup) throw new NotFoundError(USERS, 'signup')
    const key = this.attemptKey('signup', args.ip)
    // Its own message: this limit counts sign-ups, not failed logins.
    await this.checkRateLimit(key, SIGNUP_LIMITED)
    const refuse = (field: string, message: string) =>
      new ValidationError(USERS, [{ field, message }])
    if (typeof args.honeypot === 'string' && args.honeypot !== '') {
      await this.recordFailure(key)
      throw refuse('form', 'could not be sent')
    }
    const checked = checkFormToken(this.secrets, SIGNUP_FORM, args.token, SIGNUP_MIN_TIME)
    if (checked !== 'ok')
      throw refuse(
        'form',
        checked === 'expired' ? 'was open too long: reload the page' : 'could not be sent',
      )
    if (
      signup.turnstile &&
      !(await verifyTurnstile(signup.turnstile.secretKey, args.turnstile, args.ip, (m) =>
        this.cms.logger.warn(m),
      ))
    )
      throw refuse('turnstile', 'is not complete')
    // Every sign-up counts towards the limit per IP.
    await this.recordFailure(key)

    const email = typeof args.email === 'string' ? args.email.trim().toLowerCase() : ''
    const verify = signup.verifyEmail !== false
    if (verify && !this.canSendPasswordLinks(args.origin))
      throw new QueryError('Signing up needs `email` in the config, and a site URL in production')
    const existing = email ? await this.findByEmail(email) : undefined
    if (existing && verify) {
      // The same answer either way. An account still waiting takes the password of this sign-up
      // and a new link: whoever confirms the email chose the password, and earlier links (sent
      // for someone else's password) stop working.
      if (existing.emailVerified === false && existing.active !== false) {
        await this.cms.update(USERS, existing.id, { password: args.password } as never, {
          context: args.context ?? {},
        })
        const pending = (await this.db.findById({
          collection: USERS,
          id: existing.id,
        })) as RawDocument
        await this.mailVerifyLink(pending, args)
      }
      return { verify: true }
    }
    const created = await this.cms.create(
      USERS,
      {
        email,
        password: args.password,
        role: signup.role,
        active: true,
        emailVerified: !verify,
        ...(typeof args.name === 'string' && args.name.trim() ? { name: args.name.trim() } : {}),
      },
      { context: args.context ?? {} },
    )
    const user = (await this.db.findById({ collection: USERS, id: created.id })) as RawDocument
    await this.cms.audit.record({
      action: 'signup',
      target: 'auth',
      user: await this.toAuthUser(user),
    })
    if (verify) {
      await this.mailVerifyLink(user, args)
      return { verify: true }
    }
    await this.checkSecondStep(user)
    return { ...(await this.startSession(user, 'password')), verify: false }
  }

  /** Confirms a member's email from the link, and signs them in. */
  async verifyEmail(args: { token: string; ip?: string | undefined }): Promise<Session> {
    const key = this.attemptKey('verify-token', args.ip)
    await this.checkRateLimit(key)
    const refuse = async (): Promise<never> => {
      await this.recordFailure(key)
      throw new ValidationError(USERS, [
        { field: 'token', message: 'This link has expired or is not valid' },
      ])
    }
    const token = String(args.token ?? '')
    const claims = readPasswordToken(token)
    const id = claims && (/^\d+$/.test(claims.userId) ? Number(claims.userId) : claims.userId)
    const user =
      claims && claims.purpose === 'verify' && claims.expiresAt > Date.now() && id !== null
        ? await this.db.findById({ collection: USERS, id })
        : null
    if (
      !user ||
      user.active === false ||
      // A link confirms once: it doesn't sign in again afterwards.
      user.emailVerified !== false ||
      (claims?.email !== undefined && claims.email !== emailFingerprint(user.email)) ||
      !passwordTokenMatches(this.secrets, token, passwordFingerprint(user.passwordHash))
    ) {
      return refuse()
    }
    const { id: _id, ...rest } = user
    // Two requests with one link: only the first writes.
    const saved = await this.db.update({
      collection: USERS,
      id: user.id,
      data: { ...rest, emailVerified: true },
      where: { and: [{ emailVerified: { equals: false } }, sameAccount(user)] },
    })
    if (!saved) return refuse()
    await this.clearFailures(key)
    const verified = (await this.db.findById({ collection: USERS, id: user.id })) as RawDocument
    await this.cms.audit.record({
      action: 'email.verified',
      target: 'auth',
      user: await this.toAuthUser(verified),
    })
    await this.checkSecondStep(verified)
    return this.startSession(verified, 'password')
  }

  private async mailVerifyLink(user: RawDocument, options: PasswordLinkOptions) {
    const expiresAt = Date.now() + this.config.auth.inviteExpiration * 1000
    const token = signPasswordToken(this.config.secret, {
      userId: String(user.id),
      purpose: 'verify',
      expiresAt,
      fingerprint: passwordFingerprint(user.passwordHash),
      email: user.email,
    })
    const url = this.memberLink('verifyEmail', token, options.origin)
    const write =
      this.config.auth.members.emails?.verifyEmail ?? DEFAULT_PASSWORD_EMAILS.verifyEmail
    const content = await write({
      user: await this.toAuthUser(user),
      url,
      locale: this.localeOf(options.locale),
      expiresAt: new Date(expiresAt),
    })
    await this.cms.sendEmail({ to: String(user.email), ...content, tag: 'verify-email' })
  }

  /**
   * A link to one of the site's pages for members (`auth.members.pages`), else to the admin's
   * page of the same purpose.
   */
  private memberLink(
    page: 'verifyEmail' | 'resetPassword',
    token: string,
    origin: string | undefined,
  ): string {
    const target = this.config.auth.members.pages?.[page]
    const query = `token=${encodeURIComponent(token)}`
    if (target && /^https?:\/\//.test(target))
      return `${target}${target.includes('?') ? '&' : '?'}${query}`
    const site = (this.config.admin.siteURL || '').replace(/\/+$/, '')
    const base = site || (this.passwordLinkBase(origin) as string)
    const path =
      target ??
      `${this.config.admin.path}/${page === 'verifyEmail' ? 'verify-email' : 'reset-password'}`
    return `${base}${path.startsWith('/') ? '' : '/'}${path}${path.includes('?') ? '&' : '?'}${query}`
  }

  /**
   * At start, and when an admin changes it (#409): when who may use a password differs from last
   * time, records the change and ends the password sessions of accounts that may no longer use one
   * (they sign in once more with a provider). With break-glass accounts, warns when none of them
   * can sign in with a password. Returns the sessions ended.
   * @internal
   */
  async applyPasswordPolicy(user: AuthUser | null = null): Promise<number> {
    const now = (await this.cms.signIn.rules.current(true)).password
    const policy = policyName(now)
    const stored = (await this.db.findGlobal({ slug: PASSWORD_POLICY })) as {
      policy?: unknown
    } | null
    // Before this was kept, passwords were open to everyone unless set otherwise.
    const before = typeof stored?.policy === 'string' ? stored.policy : 'everyone'
    let ended = 0
    if (before !== policy) {
      if (now.kind !== 'everyone') {
        const users = new Map<string, RawDocument | null>()
        const { docs } = await this.db.find({ collection: SESSIONS, sort: [], limit: 0, page: 1 })
        for (const session of docs) {
          if (!byPassword(session)) continue
          const id = String(session.user)
          if (!users.has(id))
            users.set(id, await this.db.findById({ collection: USERS, id: session.user as ID }))
          const owner = users.get(id)
          if (owner && passwordAllowedBy(now, owner)) continue
          await this.db.delete({ collection: SESSIONS, id: session.id })
          ended++
        }
      }
      const at = new Date().toISOString()
      await this.db.updateGlobal({ slug: PASSWORD_POLICY, data: { policy, updatedAt: at } })
      await this.cms.audit.record({
        action: 'auth.password.policy',
        target: 'auth',
        user,
        detail: { from: before, to: policy, sessionsEnded: ended },
      })
      this.cms.logger.info(
        `Password sign-in: ${before} → ${policy}${ended ? `; ${ended} session(s) ended` : ''}.`,
      )
    }
    if (now.kind === 'breakGlass' && (await this.hasUsers())) {
      const accounts = await this.cms.signIn.rules.breakGlassAccounts()
      const { docs } = accounts.length
        ? await this.db.find({
            collection: USERS,
            where: { id: { in: accounts.map((a) => a.id) } },
            sort: [],
            limit: 0,
            page: 1,
          })
        : { docs: [] }
      if (!docs.some((u) => u.passwordHash && u.active !== false))
        this.cms.logger.warn(
          'Break-glass accounts: none of them exists with a password, so nobody can sign in if the provider is down. Create one with `easy-cms admin:create`.',
        )
    }
    if (!user)
      for (const warning of await this.cms.signIn.rules.warnings()) this.cms.logger.warn(warning)
    return ended
  }

  async hasUsers(): Promise<boolean> {
    return (await this.db.count({ collection: USERS })) > 0
  }

  private warnedNoClientIp = false

  /**
   * Without the client's address, failed logins count per email only, so anyone can lock an
   * account for a while. Said once, in production.
   */
  private warnNoClientIp() {
    if (this.warnedNoClientIp || process.env.NODE_ENV !== 'production') return
    this.warnedNoClientIp = true
    this.cms.logger.warn(
      "Easy CMS doesn't know the client's IP address, so logins are rate limited per email only. Behind a proxy that sets X-Forwarded-For, set `trustProxy: true` in the adapter.",
    )
  }

  /** Ends the session for a signed token. Unknown tokens are ignored. */
  async logout(signedToken: string): Promise<void> {
    const token = unsignToken(this.secrets, signedToken)
    if (!token) return
    const session = await this.findSession(token)
    if (!session) return
    await this.db.delete({ collection: SESSIONS, id: session.id })
    const user = await this.db.findById({ collection: USERS, id: session.user as ID })
    if (user)
      await this.cms.audit.record({
        action: 'logout',
        target: 'auth',
        user: await this.toAuthUser(user),
      })
  }

  /**
   * The user a request's headers carry: a Bearer token (session or API key) or the session
   * cookie; `null` when there is none or it is not valid. For frameworks' pages and handlers.
   */
  async userFromHeaders(headers: {
    get(name: string): string | null | undefined
  }): Promise<AuthUser | null> {
    const authorization = headers.get('authorization')
    if (authorization?.startsWith('Bearer ')) return this.verify(authorization.slice(7).trim())
    const cookie = cookieValue(headers.get('cookie'), SESSION_COOKIE)
    return cookie ? this.verify(cookie) : null
  }

  /**
   * Returns the user for a signed session token, or for an API key (`ecms_…`, with `apiKey` set
   * on the user), or `null` if it is invalid or expired.
   */
  async verify(
    signedToken: string | undefined | null,
    /** `idle`: a check nobody asked for (a timer), which doesn't keep the session from idling. */
    options: { idle?: boolean } = {},
  ): Promise<AuthUser | null> {
    if (!signedToken) return null
    if (isApiKey(signedToken)) return this.verifyApiKey(signedToken)
    const token = unsignToken(this.secrets, signedToken)
    if (!token) return null
    const session = await this.findSession(token)
    if (!session) return null
    if (String(session.expiresAt) <= new Date().toISOString()) {
      await this.db.delete({ collection: SESSIONS, id: session.id })
      return null
    }
    const user = await this.db.findById({ collection: USERS, id: session.user as ID })
    if (!user || user.active === false) return null
    if (!(await this.stillUsed(session, user, options.idle === true))) return null
    return {
      ...(await this.toAuthUser(user)),
      [SESSION]: { id: session.id, confirmedAt: confirmedAt(session) } satisfies SessionInfo,
    }
  }

  /** Ends a session unused for `auth.idleTimeout`, and keeps when it was last used. */
  private async stillUsed(
    session: RawDocument,
    user: RawDocument,
    idle: boolean,
  ): Promise<boolean> {
    const now = Date.now()
    const last = typeof session.lastUsedAt === 'string' ? Date.parse(session.lastUsedAt) : null
    const { idleTimeout, members } = this.config.auth
    const limit =
      idleTimeout === false || members.roles.includes(String(user.role)) ? null : idleTimeout * 1000
    // From before sessions kept it: counts from now.
    if (limit !== null && last !== null && now - last > limit) {
      await this.db.delete({ collection: SESSIONS, id: session.id })
      return false
    }
    // At most a write every 5 minutes, so browsing doesn't write on every request.
    const every = Math.min(LAST_USED_MS, (limit ?? Number.POSITIVE_INFINITY) / 5)
    if (!idle && (last === null || now - last > every)) {
      const { id, ...rest } = session
      const at = new Date(now).toISOString()
      await this.db.update({
        collection: SESSIONS,
        id,
        data: { ...rest, lastUsedAt: at, updatedAt: at },
      })
    }
    return true
  }

  // --- The owner's sessions ---------------------------------------------------------------------

  /** A user's sessions that still work, the one last used first. `current`: whose token this is. */
  async sessions(userId: ID, current?: string): Promise<SessionSummary[]> {
    const mine = current ? this.sessionHash(current) : undefined
    const { docs } = await this.db.find({
      collection: SESSIONS,
      where: {
        and: [{ user: { equals: userId } }, { expiresAt: { gt: new Date().toISOString() } }],
      },
      sort: [],
      limit: 0,
      page: 1,
    })
    return docs
      .map((row) => ({
        id: row.id,
        createdAt: String(row.createdAt),
        lastUsedAt: String(row.lastUsedAt ?? row.createdAt),
        method: typeof row.method === 'string' ? row.method : null,
        userAgent: typeof row.userAgent === 'string' ? row.userAgent : null,
        current: mine !== undefined && row.tokenHash === mine,
      }))
      .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt))
  }

  /** The sessions for the Account page, and how the user confirms it is them. @internal */
  async ownSessions(userId: ID, current: string): Promise<OwnSessions> {
    const user = await this.db.findById({ collection: USERS, id: userId })
    return {
      docs: await this.sessions(userId, current),
      confirm: {
        password: typeof user?.passwordHash === 'string',
        code: await this.totp.has(userId),
      },
    }
  }

  /**
   * Ends one of the user's own sessions, or without `id` all but the one of `current`. Needs a
   * session that signed in or confirmed recently. Returns how many ended.
   */
  async endSessions(user: AuthUser, current: string, id?: ID): Promise<number> {
    requireRecent(user)
    const sessions = await this.sessions(user.id, current)
    const ending = sessions.filter((s) =>
      id === undefined ? !s.current : String(s.id) === String(id),
    )
    if (id !== undefined && ending.length === 0) throw new NotFoundError(SESSIONS, id)
    for (const session of ending) await this.db.delete({ collection: SESSIONS, id: session.id })
    await this.cms.audit.record({
      action: 'sessions.end',
      target: 'auth',
      user,
      detail: { ended: ending.length },
    })
    return ending.length
  }

  /**
   * The user of a session proves it is them again: their password, and the code when they use an
   * authenticator app. For 10 minutes the session may then change how the account is signed in to.
   * Without a password they sign in again with their provider instead.
   */
  async confirm(args: {
    token: string
    password: unknown
    code?: unknown
    ip?: string | undefined
  }): Promise<void> {
    const token = unsignToken(this.secrets, args.token)
    const session = token ? await this.findSession(token) : undefined
    const user = session
      ? await this.db.findById({ collection: USERS, id: session.user as ID })
      : null
    if (!session || !user) throw new UnauthorizedError()
    await this.checkOwner(user, args)
    const { id, ...rest } = session
    const now = new Date().toISOString()
    await this.db.update({
      collection: SESSIONS,
      id,
      data: { ...rest, confirmedAt: now, updatedAt: now },
    })
  }

  /**
   * Checks an owner's password, and their code when they use an authenticator app, with the login
   * limits. Throws `ValidationError` on the field that is wrong. @internal
   */
  async checkOwner(
    user: RawDocument,
    given: { password: unknown; code?: unknown; ip?: string | undefined },
    fields: { password: string; code: string } = { password: 'password', code: 'code' },
  ): Promise<void> {
    const wrong = (field: string, message: string) =>
      new ValidationError(USERS, [{ field, message }])
    const hash = typeof user.passwordHash === 'string' ? user.passwordHash : undefined
    if (!hash) throw wrong(fields.password, 'is not set: sign in again with your provider')
    const password = typeof given.password === 'string' ? given.password : ''
    if (!password) throw wrong(fields.password, 'is required')
    await this.limited(user, given.ip, async () => {
      if (!(await verifyPassword(password, hash))) throw wrong(fields.password, 'is not right')
      if (await this.totp.has(user.id)) {
        if (!given.code) throw wrong(fields.code, 'is required')
        await this.totp.check(user, given.code, fields.code)
      }
    })
  }

  /** Refuses a password known from data breaches (`auth.breachedPasswords`). @internal */
  async checkBreached(password: string): Promise<void> {
    const setting = this.config.auth.breachedPasswords
    if (!setting) return
    let breached = false
    try {
      breached = await isBreached(password, typeof setting === 'object' ? setting.url : undefined)
    } catch (error) {
      this.cms.logger.warn(
        `Could not check a new password against known data breaches, so it was accepted: ${errorText(error)}`,
      )
    }
    if (breached)
      throw new ValidationError(USERS, [
        { field: 'password', message: 'is known from a data breach; choose another' },
      ])
  }

  /** Emails the owner that a way into their account changed. The change stands either way. @internal */
  async tellOwner(
    user: RawDocument,
    change: AccountChange | 'password',
    provider?: string,
  ): Promise<void> {
    if (!hasEmail(this.config)) return
    try {
      const args = {
        user: await this.toAuthUser(user),
        locale: this.localeOf(undefined),
        ...(change === 'password'
          ? {}
          : { account: { change, ...(provider ? { provider } : {}) } }),
      }
      const kind = change === 'password' ? 'passwordChanged' : 'account'
      const content = await (this.config.auth.emails[kind] ?? DEFAULT_PASSWORD_EMAILS[kind])(args)
      const tag = change === 'password' ? 'password-changed' : 'account-changed'
      await this.cms.sendEmail({ to: String(user.email), ...content, tag })
    } catch (error) {
      this.cms.logger.error(`Could not email about a change to an account: ${errorText(error)}`)
    }
  }

  /**
   * An active user by id, as requests see them; `null` when deleted or deactivated. With `keyId`,
   * limited by that API key as it is now; `null` when the key is gone, expired or someone else's.
   * @internal
   */
  async activeUser(id: ID, keyId?: ID): Promise<AuthUser | null> {
    const user = await this.db.findById({ collection: USERS, id })
    if (!user || user.active === false) return null
    if (keyId === undefined) return this.toAuthUser(user)
    if (!this.cms.config.collections.some((c) => c.slug === API_KEYS)) return null
    const key = await this.db.findById({ collection: API_KEYS, id: keyId })
    if (!key || String(key.user) !== String(user.id) || keyExpired(key)) return null
    return { ...(await this.toAuthUser(user)), apiKey: keyContext(key) }
  }

  /** The CSRF token clients must echo for a signed session token. @internal */
  csrfFor(signedToken: string): string | undefined {
    const token = unsignToken(this.secrets, signedToken)
    return token ? csrfToken(this.config.secret, token) : undefined
  }

  /**
   * Whether `given` is the session's CSRF token, made with the current secret or a previous one
   * (a client that fetched it before the secret changed). @internal
   */
  csrfMatches(signedToken: string, given: string): boolean {
    const token = unsignToken(this.secrets, signedToken)
    return token !== undefined && csrfMatches(this.secrets, token, given)
  }

  /** The current secret and `previousSecrets`, which still verify. */
  private get secrets(): readonly string[] {
    return secretsOf(this.config)
  }

  /**
   * Starts a new session for a user, e.g. after they changed their own password. It asks for
   * nothing: the caller has checked who they are, authenticator app included.
   */
  async createSession(userId: ID, options: { method?: string } = {}): Promise<Session> {
    const user = await this.db.findById({ collection: USERS, id: userId })
    if (!user || user.active === false) throw new UnauthorizedError()
    return this.startSession(user, options.method)
  }

  /** How a session started (`password`, a provider's id), to start another the same way. @internal */
  async sessionMethod(signedToken: string): Promise<string | undefined> {
    const token = unsignToken(this.secrets, signedToken)
    const session = token ? await this.findSession(token) : undefined
    return typeof session?.method === 'string' ? session.method : undefined
  }

  /** What the database knows a signed session token by. @internal */
  sessionHash(signedToken: string): string | undefined {
    const token = unsignToken(this.secrets, signedToken)
    return token ? hashToken(token) : undefined
  }

  /** A stored user as others see it. @internal */
  publicUser(user: RawDocument): Promise<AuthUser> {
    return this.toAuthUser(user)
  }

  /** Signs a user out everywhere. */
  async revokeSessions(userId: ID): Promise<void> {
    const sessions = await this.db.find({
      collection: SESSIONS,
      where: { user: { equals: userId } },
      sort: [],
      limit: 0,
      page: 1,
    })
    for (const session of sessions.docs)
      await this.db.delete({ collection: SESSIONS, id: session.id })
  }

  // --- Password links: forgotten passwords and invitations ------------------------------------

  /**
   * The origin password links point to: `serverURL`, or the request's origin in development. In
   * production the request's Host can't be trusted (a forged one would send the link elsewhere).
   * @internal
   */
  passwordLinkBase(origin?: string): string | null {
    const configured = this.config.serverURL
    if (configured) return configured.replace(/\/+$/, '')
    if (process.env.NODE_ENV !== 'production' && origin) return origin
    return null
  }

  /** Whether "forgot password" and invitations work: `email` is set and links have an origin. */
  canSendPasswordLinks(origin?: string): boolean {
    return hasEmail(this.config) && this.passwordLinkBase(origin) !== null
  }

  /**
   * Emails a link to set a new password, if an active account has this email. Always resolves the
   * same way, so callers can't tell whether the email has an account; extra requests within
   * `lockWindow` are ignored.
   */
  async requestPasswordReset(
    args: PasswordLinkOptions & { email: string; ip?: string | undefined },
  ) {
    const email = typeof args.email === 'string' ? args.email.trim().toLowerCase() : ''
    if (!email || !this.canSendPasswordLinks(args.origin)) return
    const key = this.attemptKey(`reset:${email}`, args.ip)
    const recent = await this.db.count({
      collection: LOGIN_ATTEMPTS,
      where: { key: { equals: key }, createdAt: { gt: this.windowStart() } },
    })
    if (recent >= RESET_REQUESTS) return
    await this.recordFailure(key)
    await this.cms.audit.record({ action: 'password.forgot', target: 'auth', user: null, email })
    const user = await this.findByEmail(email)
    if (!user || user.active === false || !(await this.sso.passwordAllowed(user))) return
    await this.mailPasswordLink(user, user.passwordHash ? 'reset' : 'invite', args)
  }

  /**
   * Emails a user a link to set their password: an invitation if they have none yet, else a
   * reset link. For admins (the REST API checks the role). Returns which one was sent.
   */
  async sendPasswordLink(userId: ID, options: PasswordLinkOptions = {}): Promise<PasswordPurpose> {
    if (!this.canSendPasswordLinks(options.origin))
      throw new QueryError(
        'Password links need `email` in the config, and `serverURL` in production',
      )
    const user = await this.db.findById({ collection: USERS, id: userId })
    if (!user) throw new NotFoundError(USERS, userId)
    if (user.active === false) throw new QueryError('This user is deactivated')
    const purpose = user.passwordHash ? 'reset' : 'invite'
    await this.mailPasswordLink(user, purpose, options)
    await this.cms.audit.record({
      action: 'password.link',
      target: USERS,
      doc: user.id,
      title: String(user.email),
      detail: { purpose },
    })
    return purpose
  }

  /** The user and purpose of a valid, unused password link, or `null`. */
  async checkPasswordToken(
    token: string,
  ): Promise<{ user: AuthUser; purpose: PasswordPurpose } | null> {
    const found = await this.passwordTokenUser(token)
    return found ? { user: await this.toAuthUser(found.user), purpose: found.purpose } : null
  }

  /**
   * Sets the password from a link, ends every session of the account and starts one here (or
   * throws `TotpRequiredError`, the password set: a link to an inbox is no second factor).
   * Throws `ValidationError` when the link expired or was used, or the password is too short.
   */
  async resetPassword(args: {
    token: string
    password: string
    ip?: string | undefined
    locale?: string | undefined
  }): Promise<Session & { purpose: PasswordPurpose }> {
    const key = this.attemptKey('reset-token', args.ip)
    await this.checkRateLimit(key)
    const refuse = async (): Promise<never> => {
      await this.recordFailure(key)
      throw new ValidationError(USERS, [
        { field: 'token', message: 'This link has expired or was already used' },
      ])
    }
    const found = await this.passwordTokenUser(String(args.token ?? ''))
    if (!found) return refuse()
    // The Local API hashes the password and signs the account out everywhere. Two requests with
    // one link: only the first writes.
    const saved = await this.cms.update(
      USERS,
      found.user.id as ID,
      { password: args.password },
      { where: sameAccount(found.user) },
    )
    if (!saved) return refuse()
    await this.clearFailures(key)
    const user = (await this.db.findById({ collection: USERS, id: found.user.id })) as RawDocument
    await this.cms.audit.record({
      action: 'password.reset',
      target: 'auth',
      user: await this.toAuthUser(user),
      detail: { purpose: found.purpose },
    })
    if (found.purpose === 'reset') {
      const content = await (
        this.config.auth.emails.passwordChanged ?? DEFAULT_PASSWORD_EMAILS.passwordChanged
      )({
        user: await this.toAuthUser(user),
        locale: this.localeOf(args.locale),
      })
      await this.cms.sendEmail({ to: String(user.email), ...content, tag: 'password-changed' })
    }
    await this.checkSecondStep(user)
    return { ...(await this.startSession(user, 'password')), purpose: found.purpose }
  }

  private async passwordTokenUser(
    token: string,
  ): Promise<{ user: RawDocument; purpose: PasswordPurpose } | null> {
    const claims = readPasswordToken(token)
    if (!claims || claims.purpose === 'verify' || claims.expiresAt <= Date.now()) return null
    const id = /^\d+$/.test(claims.userId) ? Number(claims.userId) : claims.userId
    const user = await this.db.findById({ collection: USERS, id })
    if (!user || user.active === false || !(await this.sso.passwordAllowed(user))) return null
    // Sent to an address that isn't the account's any more.
    if (claims.email !== undefined && claims.email !== emailFingerprint(user.email)) return null
    // The link is bound to the password it replaces: once that changes, the link is spent.
    const fingerprint = passwordFingerprint(user.passwordHash)
    if (!passwordTokenMatches(this.secrets, token, fingerprint)) return null
    return { user, purpose: claims.purpose }
  }

  private async mailPasswordLink(
    user: RawDocument,
    purpose: PasswordPurpose,
    options: PasswordLinkOptions,
  ) {
    const base = this.passwordLinkBase(options.origin) as string
    const seconds =
      purpose === 'invite'
        ? this.config.auth.inviteExpiration
        : this.config.auth.resetPasswordExpiration
    const expiresAt = Date.now() + seconds * 1000
    const token = signPasswordToken(this.config.secret, {
      userId: String(user.id),
      purpose,
      expiresAt,
      fingerprint: passwordFingerprint(user.passwordHash),
      email: user.email,
    })
    // Without passwords, an invitation sends people to sign in with a provider instead.
    const sso = (await this.sso.passwordAllowed(user))
      ? undefined
      : (await this.cms.signIn.providers()).map((p) => p.name)
    // Without the admin UI, everyone's links go to the site's pages (`auth.members.pages`).
    const admin = this.config.admin.enabled
    const member = !admin || this.config.auth.members.roles.includes(String(user.role))
    const url = sso
      ? admin
        ? `${base}${this.config.admin.path}/login`
        : `${trimChar(this.config.admin.siteURL || base, '/', { start: false })}/`
      : member
        ? this.memberLink('resetPassword', token, options.origin)
        : `${base}${this.config.admin.path}/reset-password?token=${encodeURIComponent(token)}`
    const write =
      purpose === 'invite'
        ? (this.config.auth.emails.invite ?? DEFAULT_PASSWORD_EMAILS.invite)
        : (this.config.auth.emails.resetPassword ?? DEFAULT_PASSWORD_EMAILS.resetPassword)
    const content = await write({
      user: await this.toAuthUser(user),
      url,
      locale: this.localeOf(options.locale),
      ...(sso ? { sso } : { expiresAt: new Date(expiresAt) }),
    })
    await this.cms.sendEmail({
      to: String(user.email),
      ...content,
      tag: purpose === 'invite' ? 'invite' : 'password-reset',
    })
  }

  private localeOf(locale: string | undefined): string {
    return locale === 'th' || locale === 'en' ? locale : this.config.admin.locale
  }

  private async findByEmail(email: string): Promise<RawDocument | undefined> {
    const { docs } = await this.db.find({
      collection: USERS,
      where: { email: { equals: email } },
      sort: [],
      limit: 1,
      page: 1,
    })
    return docs[0]
  }

  /** The owner of an API key, limited by the key; `null` when unknown, expired or disabled. */
  private async verifyApiKey(token: string): Promise<AuthUser | null> {
    if (!this.cms.config.collections.some((c) => c.slug === API_KEYS)) return null
    const parsed = parseApiKey(token)
    if (!parsed) return null
    const key = await this.findFirst(API_KEYS, { prefix: { equals: parsed.prefix } })
    if (!key || !secretMatches(parsed.secret, key.keyHash)) return null
    const now = new Date()
    if (keyExpired(key, now)) return null
    const owner = await this.db.findById({ collection: USERS, id: key.user as ID })
    if (!owner || owner.active === false) return null
    // At most one write a minute per key, so busy keys don't write on every request.
    const last = typeof key.lastUsedAt === 'string' ? Date.parse(key.lastUsedAt) : 0
    if (now.getTime() - last > 60_000) {
      const { id: _id, ...rest } = key
      await this.db.update({
        collection: API_KEYS,
        id: key.id,
        data: { ...rest, lastUsedAt: now.toISOString() },
      })
    }
    return { ...(await this.toAuthUser(owner)), apiKey: keyContext(key) }
  }

  // -------------------------------------------------------------------------

  /** `method`: how it started (`password`, a provider's id), so ending a way in ends its sessions. */
  private async startSession(user: RawDocument, method?: string): Promise<Session> {
    const token = newToken()
    const now = new Date()
    const expiresAt = new Date(
      now.getTime() + this.config.auth.tokenExpiration * 1000,
    ).toISOString()
    await this.db.create({
      collection: SESSIONS,
      data: {
        tokenHash: hashToken(token),
        user: user.id,
        expiresAt,
        method: method ?? null,
        lastUsedAt: now.toISOString(),
        userAgent: auditContext.getStore()?.userAgent?.slice(0, 200) ?? null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    })
    return {
      user: await this.toAuthUser(user),
      token: signToken(this.config.secret, token),
      csrfToken: csrfToken(this.config.secret, token),
      expiresAt,
    }
  }

  private findSession(token: string) {
    return this.findFirst(SESSIONS, { tokenHash: { equals: hashToken(token) } })
  }

  /**
   * The first document matching `where`, for lookups made on every request. Two rows, not one:
   * a page that comes back full makes `find` count every match too (cached per `where`, so per
   * token here, which is a query on most requests).
   */
  private async findFirst(collection: string, where: Where): Promise<RawDocument | undefined> {
    const { docs } = await this.db.find({ collection, where, sort: [], limit: 2, page: 1 })
    return docs[0]
  }

  private async toAuthUser(user: RawDocument): Promise<AuthUser> {
    const fields = this.cms.collection(USERS).fields
    const stripped = (await stripFields(fields, user)) as unknown as AuthUser
    return asMember(stripped, this.config.auth.members.roles)
  }

  private async deleteExpiredSessions(userId: ID) {
    const expired = await this.db.find({
      collection: SESSIONS,
      where: { user: { equals: userId }, expiresAt: { lte: new Date().toISOString() } },
      sort: [],
      limit: 0,
      page: 1,
    })
    for (const session of expired.docs)
      await this.db.delete({ collection: SESSIONS, id: session.id })
  }

  private windowStart() {
    return new Date(Date.now() - this.config.auth.lockWindow * 1000).toISOString()
  }

  /** What attempts are counted under: something, from a client's network. */
  private attemptKey(what: string, ip: string | undefined): string {
    return `${what}|${ip === undefined ? '' : clientNetwork(ip)}`
  }

  /**
   * Counts a login before its password is checked, so many at once can't pass the limit together.
   * Besides the limit per email and network there are totals: one network trying many emails is
   * refused, and an email tried from many networks gets one attempt from each, so its owner still
   * gets in with the right password. An attempt refused here isn't kept: its password was never
   * checked. Returns how to forget the attempt when the password was right.
   */
  private async countLogin(
    email: string,
    key: string,
    ip: string | undefined,
  ): Promise<() => Promise<void>> {
    const network = ip === undefined ? null : this.attemptKey('login-from', ip)
    const account = email ? `login-to:${email}` : null
    const total = this.config.auth.maxLoginAttempts * LOGIN_TOTAL
    const check = async (own: number) => {
      const hot = account !== null && (await this.attempts(account)) - own >= total
      await this.checkRateLimit(key, undefined, own, hot ? 1 : undefined)
      if (network) await this.checkRateLimit(network, undefined, own, total)
    }
    await check(0)
    const ids: ID[] = []
    for (const k of [key, network, account]) if (k !== null) ids.push(await this.recordFailure(k))
    const forget = async () => {
      for (const id of ids) await this.db.delete({ collection: LOGIN_ATTEMPTS, id })
    }
    try {
      await check(1)
    } catch (error) {
      await forget()
      throw error
    }
    return forget
  }

  private attempts(key: string): Promise<number> {
    return this.db.count({
      collection: LOGIN_ATTEMPTS,
      where: { key: { equals: key }, createdAt: { gt: this.windowStart() } },
    })
  }

  private async checkRateLimit(
    key: string,
    message = 'Too many failed login attempts. Try again later.',
    /** Attempts of this request, already counted. */
    own = 0,
    max: number = this.config.auth.maxLoginAttempts,
  ) {
    if ((await this.attempts(key)) - own >= max) {
      throw new TooManyRequestsError(message, this.config.auth.lockWindow)
    }
  }

  private async recordFailure(key: string): Promise<ID> {
    const now = new Date().toISOString()
    const attempt = await this.db.create({
      collection: LOGIN_ATTEMPTS,
      data: { key, createdAt: now, updatedAt: now },
    })
    // Old attempts for this key no longer count; remove them.
    const old = await this.db.find({
      collection: LOGIN_ATTEMPTS,
      where: { key: { equals: key }, createdAt: { lte: this.windowStart() } },
      sort: [],
      limit: 0,
      page: 1,
    })
    for (const { id } of old.docs) await this.db.delete({ collection: LOGIN_ATTEMPTS, id })
    return attempt.id
  }

  private async clearFailures(key: string) {
    const attempts = await this.db.find({
      collection: LOGIN_ATTEMPTS,
      where: { key: { equals: key } },
      sort: [],
      limit: 0,
      page: 1,
    })
    for (const attempt of attempts.docs)
      await this.db.delete({ collection: LOGIN_ATTEMPTS, id: attempt.id })
  }
}

/** How often a session in use writes down that it is. */
const LAST_USED_MS = 5 * 60_000

const confirmedAt = (session: RawDocument): string =>
  String(session.confirmedAt ?? session.createdAt)

/** One of a user's sessions, for their Account page. */
export interface SessionSummary {
  id: ID
  createdAt: string
  /** To within 5 minutes. */
  lastUsedAt: string
  /** How it started: `password`, or a provider's id. */
  method: string | null
  userAgent: string | null
  /** The session asking. */
  current: boolean
}

/** `GET <api>/auth/sessions`. */
export interface OwnSessions {
  docs: SessionSummary[]
  /**
   * What `POST <api>/auth/confirm` asks for. Without a password: sign in again with a provider
   * (`<api>/auth/<id>/login?again`).
   */
  confirm: { password: boolean; code: boolean }
}

/** One network, or one email, may fail `auth.maxLoginAttempts` times this in all. */
const LOGIN_TOTAL = 20

/**
 * Matches the account while it is as its link was checked: the same email, and the password it
 * was read with (none yet, when invited).
 */
const sameAccount = ({ email, passwordHash }: RawDocument): Where => ({
  and: [
    { email: { equals: email as string } },
    {
      passwordHash: typeof passwordHash === 'string' ? { equals: passwordHash } : { exists: false },
    },
  ],
})

/** Where the password policy last applied is kept, to see it change. */
const PASSWORD_POLICY = 'easy-cms:password-policy'

function keyExpired(key: RawDocument, now: Date = new Date()): boolean {
  return typeof key.expiresAt === 'string' && key.expiresAt <= now.toISOString()
}

function keyContext(key: RawDocument): ApiKeyContext {
  return {
    id: key.id,
    name: String(key.name ?? ''),
    permissions: (key.permissions ?? {}) as ApiKeyPermissions,
  }
}
