import { type AuthUser, type ID, isSystemAdmin } from '../access.js'
import { SESSIONS, USER_TOTP, USERS } from '../builtins.js'
import type { RawDocument } from '../database.js'
import { hasEmail } from '../email-providers.js'
import {
  ERROR_KIND,
  errorText,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../errors.js'
import { decryptValues, encryptValues } from '../integrations.js'
import type { EasyCMS } from '../local-api.js'
import { fromBase64Url, toBase64Url } from '../runtime/bytes.js'
import { DEFAULT_PASSWORD_EMAILS, type TotpChange } from './emails.js'
import { verifyPassword } from './password.js'
import { byPassword } from './sign-in-rules.js'
import { passwordFingerprint, secretsOf, signedWith, signValue } from './tokens.js'
import {
  matchRecovery,
  matchTotp,
  newRecoveryCodes,
  newTotpSecret,
  readCode,
  totpURI,
} from './totp-codes.js'

// Codes from an authenticator app, the second step of signing in with a password (#165, ADR-0084).
// Not for single sign-on (the provider has its own), site members or API keys.

/** What signing in with a password still needs: a code, or setting up an app first. */
export type TotpStep = 'code' | 'setup'

/** The second step, for the page that asks: `POST <api>/auth/totp` with `token` and the code. */
export interface TotpChallenge {
  readonly step: TotpStep
  /** Proves the password was right; works for ten minutes and only for this step. */
  readonly token: string
  readonly expiresAt: string
  /** With `setup`: the secret to type into the app, and the address behind its QR code. */
  readonly secret?: string
  readonly uri?: string
}

/**
 * The password was right, but the account signs in with a code too: no session has started. The
 * REST API answers 401 with `totp`; pass its token and the code to `cms.auth.confirmTotp`.
 */
export class TotpRequiredError extends UnauthorizedError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'TotpRequiredError'

  readonly totp: TotpChallenge

  constructor(totp: TotpChallenge) {
    super(
      totp.step === 'code'
        ? 'Enter the code from your authenticator app'
        : 'Set up an authenticator app to sign in',
    )
    this.name = 'TotpRequiredError'
    this.totp = totp
  }
}

/** A user's authenticator app, for Account and the user's page. */
export interface TotpStatus {
  enabled: boolean
  /** Their role must use one (`auth.totp.requiredRoles`, or the admin's). */
  required: boolean
  /** They can set one up: staff who sign in with a password. */
  available: boolean
  enabledAt: string | null
  lastUsedAt: string | null
  recoveryCodesLeft: number
}

/** An app to set up: confirm it with `token` and a code from it. */
export interface TotpSetup {
  token: string
  expiresAt: string
  secret: string
  uri: string
}

const TOKEN_MS = 10 * 60 * 1000
/** Where the roles that last had to use an app are kept, to see them change. */
const TOTP_POLICY = 'easy-cms:totp-policy'
const EXPIRED = 'This took too long or was already done: start again'
const WRONG = 'is not right, or was already used'

interface Claims {
  /** The user. */
  u: string
  /** `signin`: signing in; `own`: from the Account page. */
  p: 'signin' | 'own'
  s: TotpStep
  e: number
  /** With `setup`: the new secret, encrypted. */
  k?: string
  /** When the app it replaces was set up; another one since then makes the token stale. */
  r?: string
}

const wrongCode = () => new ValidationError(USERS, [{ field: 'code', message: WRONG }])
const expired = () => new ValidationError(USERS, [{ field: 'token', message: EXPIRED }])

/** Authenticator apps of users. Available as `cms.auth.totp`. */
export class Totp {
  constructor(private readonly cms: EasyCMS) {}

  private get secrets(): readonly string[] {
    return secretsOf(this.cms.config)
  }

  private async row(userId: ID): Promise<RawDocument | undefined> {
    const { docs } = await this.cms.db.find({
      collection: USER_TOTP,
      where: { user: { equals: userId } },
      sort: ['id'],
      limit: 1,
      page: 1,
    })
    return docs[0]
  }

  /** Whether a user signs in with an app. @internal */
  async has(userId: ID): Promise<boolean> {
    return (await this.row(userId)) !== undefined
  }

  /** Checks a user's code and uses it up; the error names `field`. @internal */
  async check(user: RawDocument, code: unknown, field: string): Promise<void> {
    const row = await this.row(user.id)
    if (!row) return
    await this.use(user, row, code).catch((error: unknown) => {
      if (error instanceof ValidationError)
        throw new ValidationError(USERS, [{ field, message: WRONG }])
      throw error
    })
  }

  private isMember(role: unknown): boolean {
    return this.cms.config.auth.members.roles.includes(String(role))
  }

  /** The user's role, and those they have elsewhere (`auth.totp.rolesOf`, e.g. in a tenant). */
  private rolesOf(user: RawDocument): string[] {
    return [String(user.role), ...(this.cms.config.auth.totp.rolesOf?.(user) ?? [])]
  }

  /**
   * Whether a user's role must use an app. Reads the rules afresh, and throws when they can't be
   * read rather than letting people in without. @internal
   */
  async requires(user: RawDocument): Promise<boolean> {
    if (this.isMember(user.role)) return false
    const { totp } = await this.cms.signIn.rules.current(true, true)
    return this.rolesOf(user).some((role) => totp.includes(role))
  }

  async status(user: AuthUser | RawDocument): Promise<TotpStatus> {
    const [row, raw] = await Promise.all([
      this.row(user.id),
      this.cms.db.findById({ collection: USERS, id: user.id }),
    ])
    if (!raw) throw new NotFoundError(USERS, user.id)
    return {
      enabled: !!row,
      required: await this.requires(raw),
      available:
        !!raw.passwordHash &&
        !this.isMember(raw.role) &&
        (await this.cms.auth.sso.passwordAllowed(raw)),
      enabledAt: row ? String(row.createdAt) : null,
      lastUsedAt: typeof row?.lastUsedAt === 'string' ? row.lastUsedAt : null,
      recoveryCodesLeft: Array.isArray(row?.recoveryCodes) ? row.recoveryCodes.length : 0,
    }
  }

  // --- Signing in -----------------------------------------------------------------------------

  /** What a user still needs after the right password; `null`: nothing. @internal */
  async challenge(user: RawDocument): Promise<TotpChallenge | null> {
    if (await this.row(user.id)) return this.ticket(user, 'signin', 'code')
    return (await this.requires(user)) ? this.ticket(user, 'signin', 'setup') : null
  }

  /**
   * The user a sign-in token is for, when it still counts: the password didn't change since, and
   * the step is still the one to take. @internal
   */
  async readTicket(
    token: unknown,
    purpose: Claims['p'],
  ): Promise<{ user: RawDocument; claims: Claims; row: RawDocument | undefined }> {
    const [payload = '', signature = ''] = String(token ?? '').split('.')
    let claims: Claims
    try {
      claims = fromBase64Url<Claims>(payload)
    } catch {
      throw expired()
    }
    if (!claims || typeof claims.u !== 'string' || claims.p !== purpose || !(claims.e > Date.now()))
      throw expired()
    const id = /^\d+$/.test(claims.u) ? Number(claims.u) : claims.u
    const user = await this.cms.db.findById({ collection: USERS, id })
    if (
      !user ||
      user.active === false ||
      !signedWith(this.secrets, signed(payload, user), signature)
    )
      throw expired()
    const row = await this.row(user.id)
    // Signing in: an app set up (or reset) in the meantime changes the step.
    if (purpose === 'signin' && (claims.s === 'code') !== !!row) throw expired()
    if (claims.s === 'setup' && claims.r !== replaced(row)) throw expired()
    return { user, claims, row }
  }

  /**
   * Checks a code against the user's app or recovery codes and uses it up. Throws
   * `ValidationError` when it is wrong. The caller counts attempts. @internal
   */
  async use(user: RawDocument, row: RawDocument, code: unknown): Promise<'app' | 'recovery'> {
    const given = readCode(code)
    if (!given) throw wrongCode()
    const { id, ...rest } = row
    const now = new Date().toISOString()
    let data: Record<string, unknown>
    if ('totp' in given) {
      const opened = this.open(row)
      const step = opened && matchTotp(opened.secret, given.totp, Number(row.lastStep ?? 0))
      if (!opened || step === null || step === undefined) throw wrongCode()
      data = {
        lastStep: step,
        // Encrypted with an older secret: again with the current one.
        ...(opened.old ? { secret: this.seal(user.id, opened.secret) } : {}),
      }
    } else {
      const hashes = Array.isArray(row.recoveryCodes) ? (row.recoveryCodes as string[]) : []
      const index = await matchRecovery(given.recovery, String(row.recoverySalt), hashes)
      if (index < 0) throw wrongCode()
      data = { recoveryCodes: hashes.filter((_, i) => i !== index) }
    }
    // Two requests with one code: only the first writes.
    const revision = Number(row.revision ?? 0)
    const saved = await this.cms.db.update({
      collection: USER_TOTP,
      id,
      data: { ...rest, ...data, revision: revision + 1, lastUsedAt: now, updatedAt: now },
      where: { revision: { equals: revision } },
    })
    if (!saved) throw wrongCode()
    return 'totp' in given ? 'app' : 'recovery'
  }

  /** After a sign-in with a recovery code: tells the owner, who may not have been the one. @internal */
  async recoveryUsed(user: RawDocument, locale?: string): Promise<void> {
    await this.mail(user, 'recovery-used', locale)
  }

  /**
   * Turns on the app of a `setup` token once a code from it is right, and ends the account's
   * sessions but `keep`. Returns the recovery codes, shown only now. @internal
   */
  async enable(
    user: RawDocument,
    row: RawDocument | undefined,
    claims: Claims,
    code: unknown,
    options: { keep?: string | undefined; locale?: string | undefined; actor: AuthUser },
  ): Promise<string[]> {
    const secret = claims.k ? this.unseal(user.id, claims.k)?.secret : undefined
    if (!secret) throw expired()
    const given = readCode(code)
    const step = given && 'totp' in given ? matchTotp(secret, given.totp, 0) : null
    if (step === null) throw wrongCode()
    const recovery = await newRecoveryCodes()
    const now = new Date().toISOString()
    const data = {
      user: user.id,
      secret: this.seal(user.id, secret),
      lastStep: step,
      recoverySalt: recovery.salt,
      recoveryCodes: recovery.hashes,
      lastUsedAt: now,
      createdAt: now,
      updatedAt: now,
    }
    if (row) {
      const revision = Number(row.revision ?? 0)
      const saved = await this.cms.db.update({
        collection: USER_TOTP,
        id: row.id,
        data: { ...data, revision: revision + 1 },
        where: { revision: { equals: revision } },
      })
      if (!saved) throw expired()
    } else {
      try {
        // `user` is unique: of two requests, one sets it up.
        await this.cms.db.create({ collection: USER_TOTP, data: { ...data, revision: 0 } })
      } catch (error) {
        if (await this.row(user.id)) throw expired()
        throw error
      }
    }
    const ended = await this.endSessions(user.id, () => true, options.keep)
    await this.cms.audit.record({
      action: 'totp.on',
      target: USERS,
      doc: user.id,
      title: String(user.email),
      user: options.actor,
      detail: { replaced: !!row, sessionsEnded: ended },
    })
    await this.mail(user, 'on', options.locale)
    return recovery.codes
  }

  // --- The owner, signed in ---------------------------------------------------------------------

  /**
   * Starts setting up an app from the Account page: asks the password again and, to replace an app,
   * a code of the old one or a recovery code. Nothing changes until `confirm`.
   */
  async setup(
    user: AuthUser,
    args: { password: unknown; code?: unknown; ip?: string | undefined },
  ): Promise<TotpSetup> {
    const { raw, row } = await this.reauthenticate(user, args)
    const { step: _step, ...ticket } = await this.ticket(raw, 'own', 'setup', row)
    return ticket as TotpSetup
  }

  /** Turns on the app from `setup` with a code from it; `session` stays, the others end. */
  async confirm(
    user: AuthUser,
    args: {
      token: unknown
      code: unknown
      ip?: string | undefined
      /** The signed token of the session to keep. */
      session?: string | undefined
      locale?: string | undefined
    },
  ): Promise<{ recoveryCodes: string[] }> {
    this.checkOwner(user)
    const found = await this.readTicket(args.token, 'own')
    if (String(found.user.id) !== String(user.id)) throw expired()
    const recoveryCodes = await this.cms.auth.limited(found.user, args.ip, () =>
      this.enable(found.user, found.row, found.claims, args.code, {
        keep: args.session,
        locale: args.locale,
        actor: user,
      }),
    )
    return { recoveryCodes }
  }

  /** Ten new recovery codes; the old ones stop working. */
  async newRecoveryCodes(
    user: AuthUser,
    args: { password: unknown; code: unknown; ip?: string | undefined },
  ): Promise<{ recoveryCodes: string[] }> {
    const { raw, row } = await this.reauthenticate(user, args)
    if (!row) throw new ValidationError(USERS, [{ field: 'code', message: 'no app is set up' }])
    const recovery = await newRecoveryCodes()
    const { id, ...rest } = row
    const revision = Number(row.revision ?? 0)
    const saved = await this.cms.db.update({
      collection: USER_TOTP,
      id,
      data: {
        ...rest,
        recoverySalt: recovery.salt,
        recoveryCodes: recovery.hashes,
        revision: revision + 1,
        updatedAt: new Date().toISOString(),
      },
      where: { revision: { equals: revision } },
    })
    if (!saved) throw expired()
    await this.cms.audit.record({
      action: 'totp.recoveryCodes',
      target: USERS,
      doc: raw.id,
      title: String(raw.email),
      user,
    })
    return { recoveryCodes: recovery.codes }
  }

  /** Turns the owner's app off. Refused while their role must use one. */
  async disable(
    user: AuthUser,
    args: {
      password: unknown
      code: unknown
      ip?: string | undefined
      locale?: string | undefined
    },
  ): Promise<void> {
    this.checkOwner(user)
    const current = await this.cms.db.findById({ collection: USERS, id: user.id })
    if (current && (await this.requires(current)))
      throw new ValidationError(USERS, [
        { field: 'form', message: 'Your role must use an authenticator app' },
      ])
    const { raw, row } = await this.reauthenticate(user, args)
    if (!row) return
    await this.cms.db.delete({ collection: USER_TOTP, id: row.id })
    await this.cms.audit.record({
      action: 'totp.off',
      target: USERS,
      doc: raw.id,
      title: String(raw.email),
      user,
    })
    await this.mail(raw, 'off', args.locale)
  }

  // --- A lost phone -----------------------------------------------------------------------------

  /**
   * Removes a user's app and signs them out everywhere, when they lost their phone and recovery
   * codes: by another admin, or `null` on the server (`easy-cms reset-totp`). Returns whether they
   * had one.
   */
  async reset(admin: AuthUser | null, userId: ID, locale?: string): Promise<boolean> {
    if (admin) {
      if (!isSystemAdmin(admin) || admin.apiKey) throw new ForbiddenError()
      if (String(admin.id) === String(userId))
        throw new ForbiddenError("You can't reset your own app: ask another admin")
    }
    const user = await this.cms.db.findById({ collection: USERS, id: userId })
    if (!user) throw new NotFoundError(USERS, userId)
    const row = await this.row(user.id)
    if (!row) return false
    await this.cms.db.delete({ collection: USER_TOTP, id: row.id })
    const ended = await this.endSessions(user.id, () => true)
    await this.cms.audit.record({
      action: 'totp.reset',
      target: USERS,
      doc: user.id,
      title: String(user.email),
      user: admin,
      detail: { sessionsEnded: ended },
    })
    await this.mail(user, 'reset', locale)
    return true
  }

  /** A deleted user's app. @internal */
  async forget(userId: ID): Promise<void> {
    const row = await this.row(userId)
    if (row) await this.cms.db.delete({ collection: USER_TOTP, id: row.id })
  }

  // --- Roles that must use an app ---------------------------------------------------------------

  /**
   * A user got other roles: if one of them must use an app and they have none, their password sessions
   * end, so they set one up as they sign in. @internal
   */
  async roleChanged(before: RawDocument, user: RawDocument): Promise<void> {
    if (this.rolesOf(before).sort().join() === this.rolesOf(user).sort().join()) return
    if (!(await this.requires(user)) || (await this.row(user.id))) return
    await this.endSessions(user.id, byPassword)
  }

  /**
   * At start, and when an admin changes the rule: for roles that must use an app from now on,
   * ends the password sessions of accounts without one. Returns the sessions ended. @internal
   */
  async applyPolicy(user: AuthUser | null = null): Promise<number> {
    const { totp } = await this.cms.signIn.rules.current(true, true)
    const now = [...totp].sort()
    const stored = (await this.cms.db.findGlobal({ slug: TOTP_POLICY })) as {
      roles?: unknown
    } | null
    const before = Array.isArray(stored?.roles) ? (stored.roles as string[]) : []
    if (before.join() === now.join()) return 0
    let ended = 0
    for (const account of await this.without(now.filter((role) => !before.includes(role))))
      ended += await this.endSessions(account.id, byPassword)
    await this.cms.db.updateGlobal({
      slug: TOTP_POLICY,
      data: { roles: now, updatedAt: new Date().toISOString() },
    })
    await this.cms.audit.record({
      action: 'totp.policy',
      target: 'auth',
      user,
      detail: { from: before, to: now, sessionsEnded: ended },
    })
    this.cms.logger.info(
      `Authenticator app required: ${before.join(', ') || 'nobody'} → ${now.join(', ') || 'nobody'}${ended ? `; ${ended} session(s) ended` : ''}.`,
    )
    return ended
  }

  /** Active accounts with these roles and a password, but no app. @internal */
  async without(roles: readonly string[]): Promise<RawDocument[]> {
    if (roles.length === 0) return []
    const [{ docs: users }, { docs: rows }] = await Promise.all([
      this.cms.db.find({
        collection: USERS,
        // Roles kept elsewhere aren't in the query: everyone, then.
        where: this.cms.config.auth.totp.rolesOf
          ? { active: { not_equals: false } }
          : { and: [{ role: { in: [...roles] } }, { active: { not_equals: false } }] },
        sort: [],
        limit: 0,
        page: 1,
      }),
      this.cms.db.find({ collection: USER_TOTP, sort: [], limit: 0, page: 1 }),
    ])
    const have = new Set(rows.map((r) => String(r.user)))
    return users.filter(
      (u) =>
        !!u.passwordHash &&
        !have.has(String(u.id)) &&
        !this.isMember(u.role) &&
        this.rolesOf(u).some((role) => roles.includes(role)),
    )
  }

  // --- Rotating the secret ----------------------------------------------------------------------

  /** Encrypts again, with the current secret, every app still on an older one. */
  async rotate(): Promise<{ resealed: number }> {
    const { docs } = await this.cms.db.find({
      collection: USER_TOTP,
      sort: ['id'],
      limit: 0,
      page: 1,
    })
    let resealed = 0
    for (const row of docs) {
      const opened = this.open(row)
      if (!opened?.old) continue
      const { id, ...rest } = row
      const revision = Number(row.revision ?? 0)
      const saved = await this.cms.db.update({
        collection: USER_TOTP,
        id,
        data: { ...rest, secret: this.seal(row.user as ID, opened.secret), revision: revision + 1 },
        // Used in the meantime: that sealed it again too.
        where: { revision: { equals: revision } },
      })
      if (saved) resealed++
    }
    return { resealed }
  }

  // -------------------------------------------------------------------------

  private checkOwner(user: AuthUser): void {
    if (user.apiKey || user.member === true) throw new ForbiddenError()
  }

  /** The owner says their password again and, with an app, a code: a borrowed session can't. */
  private async reauthenticate(
    user: AuthUser,
    args: { password: unknown; code?: unknown; ip?: string | undefined },
  ): Promise<{ raw: RawDocument; row: RawDocument | undefined }> {
    this.checkOwner(user)
    const raw = await this.cms.db.findById({ collection: USERS, id: user.id })
    if (!raw || raw.active === false) throw new UnauthorizedError()
    if (typeof raw.passwordHash !== 'string' || !(await this.cms.auth.sso.passwordAllowed(raw)))
      throw new ValidationError(USERS, [
        { field: 'password', message: 'This account does not sign in with a password' },
      ])
    const hash = raw.passwordHash
    return this.cms.auth.limited(raw, args.ip, async () => {
      const password = typeof args.password === 'string' ? args.password : ''
      if (!password || !(await verifyPassword(password, hash)))
        throw new ValidationError(USERS, [{ field: 'password', message: 'is not right' }])
      const row = await this.row(raw.id)
      if (row) await this.use(raw, row, args.code)
      // As it is after the code was used: its revision moved.
      return { raw, row: row ? await this.row(raw.id) : undefined }
    })
  }

  private async ticket(
    user: RawDocument,
    purpose: Claims['p'],
    step: TotpStep,
    row?: RawDocument,
  ): Promise<TotpChallenge> {
    const secret = step === 'setup' ? newTotpSecret() : undefined
    const expiresAt = Date.now() + TOKEN_MS
    const claims: Claims = {
      u: String(user.id),
      p: purpose,
      s: step,
      e: expiresAt,
      ...(secret ? { k: this.seal(user.id, secret) } : {}),
      ...(row ? { r: replaced(row) as string } : {}),
    }
    const payload = toBase64Url(claims)
    return {
      step,
      token: `${payload}.${signValue(this.cms.config.secret, signed(payload, user))}`,
      expiresAt: new Date(expiresAt).toISOString(),
      ...(secret
        ? {
            secret,
            uri: totpURI(
              secret,
              this.cms.config.admin.brand.name || 'Easy CMS',
              String(user.email ?? ''),
            ),
          }
        : {}),
    }
  }

  /** Encrypted with the user it belongs to, so it opens for nobody else. */
  private seal(userId: ID, secret: string): string {
    return encryptValues(this.cms.config.secret, { totp: secret, user: String(userId) })
  }

  private unseal(userId: ID, sealed: string): { secret: string; old: boolean } | null {
    const { values, old } = decryptValues(this.secrets, sealed)
    return values.totp && values.user === String(userId) ? { secret: values.totp, old } : null
  }

  /** The app's secret, or `null` (and an error in the log) when it can't be read. */
  private open(row: RawDocument): { secret: string; old: boolean } | null {
    try {
      const opened = this.unseal(row.user as ID, String(row.secret))
      if (opened) return opened
    } catch {
      // Said below, without the cipher's own message.
    }
    this.cms.logger.error(
      `The authenticator app of user ${row.user} can't be read: it was encrypted with a secret that is no longer in \`previousSecrets\`. They can sign in with a recovery code, or run \`easy-cms reset-totp\`.`,
    )
    return null
  }

  /** Ends a user's sessions, but for the one of the signed token `keep`. Returns how many. @internal */
  async endSessions(
    userId: ID,
    which: (session: RawDocument) => boolean,
    keep?: string,
  ): Promise<number> {
    const kept = keep ? this.cms.auth.sessionHash(keep) : undefined
    const { docs } = await this.cms.db.find({
      collection: SESSIONS,
      where: { user: { equals: userId } },
      sort: [],
      limit: 0,
      page: 1,
    })
    let ended = 0
    for (const session of docs) {
      if (!which(session) || (kept && session.tokenHash === kept)) continue
      await this.cms.db.delete({ collection: SESSIONS, id: session.id })
      ended++
    }
    return ended
  }

  /** Tells the owner. The change stands even when the email can't be sent. */
  private async mail(user: RawDocument, change: TotpChange, locale?: string): Promise<void> {
    if (!hasEmail(this.cms.config)) return
    try {
      const { config } = this.cms
      const content = await (config.auth.emails.totp ?? DEFAULT_PASSWORD_EMAILS.totp)({
        user: await this.cms.auth.publicUser(user),
        locale: locale === 'th' || locale === 'en' ? locale : config.admin.locale,
        change,
      })
      await this.cms.sendEmail({ to: String(user.email), ...content, tag: 'totp' })
    } catch (error) {
      this.cms.logger.error(`Could not email about an authenticator app: ${errorText(error)}`)
    }
  }
}

const replaced = (row: RawDocument | undefined): string | undefined =>
  row ? String(row.createdAt) : undefined

/** What a token's signature covers: once the password changes, it is spent. */
const signed = (payload: string, user: RawDocument) =>
  `totp:${payload}:${passwordFingerprint(user.passwordHash)}`
