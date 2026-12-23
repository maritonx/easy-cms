import type { AuthUser, ID, RequestContext, Where } from './access.js'
import { secretsOf } from './auth/tokens.js'
import { AUDIT_LOGS, INTERNAL_COLLECTIONS } from './builtins.js'
import type { CollectionConfig, GlobalConfig } from './config.js'
import { csvCell } from './csv.js'
import type { PaginatedDocs, RawDocument } from './database.js'
import { QueryError } from './errors.js'
import type { Field } from './fields.js'
import type { EasyCMS } from './local-api.js'
import { createContext } from './runtime/context.js'
import { hmac } from './runtime/crypto.js'

/** Audit log settings (`audit`). */
export interface AuditConfig {
  /** Days to keep entries; older ones are deleted. `0`: keep them all. Default 365. */
  readonly keepDays?: number
  /** Keep the values before and after a change, not only which fields changed. Default `true`. */
  readonly values?: boolean
  /** Failed logins within an hour that the dashboard warns about. Default 20. */
  readonly failedLogins?: number
  /**
   * The part of the site an entry belongs to, from the request's context, e.g. its tenant
   * (usually set by a plugin). Users whose role holds in a part only (`scoped`) see that part's
   * entries; others see the chosen part's, or all.
   */
  readonly scope?:
    | ((args: {
        readonly context: RequestContext
        readonly user: AuthUser | null
      }) => string | null | undefined)
    | false
}

export const DEFAULT_AUDIT_KEEP = 365
export const DEFAULT_FAILED_LOGINS = 20
/** Values longer than this are cut. */
const MAX_VALUE = 500
const PAGE = 50
const CSV_LIMIT = 10_000
const DAY = 86_400_000
/**
 * How much older than the check before it an entry signed without its id may be (written by a
 * server still on an older version, or whose second write failed): clocks of servers differ.
 */
const SKEW = 5 * 60_000
/** Ids of recent entries each server remembers, to notice one written again. */
const RECENT = 10_000
/** Fields whose values are not kept, only that they changed. */
const BULKY = new Set(['richText', 'blocks', 'array', 'json'])

/** What one request (or job) is: who, from where. Set by the REST handler and the scheduler. */
export interface AuditContext {
  readonly user?: AuthUser | null
  readonly ip?: string | undefined
  readonly userAgent?: string | null
  readonly via?: 'scheduler'
  /** The request's context (`onRequest`). */
  readonly context?: RequestContext
  /** The request's id (`X-Request-Id`), in its log lines. */
  readonly requestId?: string
  /** A run of the background jobs, in its log lines. */
  readonly runId?: string
}
export const auditContext = createContext<AuditContext>()

/** A field that changed: values before and after, unless they are not kept. */
export interface AuditChange {
  field: string
  before?: unknown
  after?: unknown
}

/** One entry (`GET <api>/admin/audit`). */
export interface AuditEntry {
  id: ID
  /** When, as an ISO date. */
  at: string
  /** E.g. `create`, `update`, `publish`, `delete`, `login`, `login.failed`, `role.update`. */
  action: string
  /** A collection slug, `global:<slug>`, or an area such as `auth`, `roles`, `backups`. */
  target: string | null
  /** The document's id. */
  doc: string | null
  /** The document's title then (kept after it is deleted). */
  title: string | null
  actor: {
    id: string | null
    email: string | null
    /** `user` (admin or REST), `api-key`, `system` (code), `scheduler`. */
    via: string
    ip: string | null
    userAgent: string | null
  }
  changes: AuditChange[] | null
  detail: Record<string, unknown> | null
}

/** `GET <api>/admin/audit`: a page of entries, newest first. */
/** A page of the audit log: the list shape of the rest of the API. */
export type AuditPage = PaginatedDocs<AuditEntry>

export interface AuditFilter {
  action?: string | null
  target?: string | null
  doc?: string | null
  /** An email, or part of one. */
  actor?: string | null
  /** ISO dates. */
  from?: string | null
  to?: string | null
  /** Only entries of this part of the site (`scope`). */
  scope?: string | null
}

/** `POST <api>/admin/audit/verify`. */
export interface AuditVerification {
  checked: number
  /**
   * Entries whose signature does not match (changed after they were written, or copied from
   * another entry), or signed without their id and older than a check before them.
   */
  invalid: ID[]
  /**
   * Missing entries: ids missing between entries (deleted entries, or rarely inserts that
   * failed), the newest entries this server wrote or checked and no longer finds, and the
   * entries erased when the id counter was set back (`audit.rewound`). The server's log has each
   * check's last id, to compare with.
   */
  gaps: number
  at: string
}

/** Sign-ins that worked, for the server's log without the audit log. */
const SIGN_INS = new Set(['login', 'login.breakGlass', 'sso.login', 'setup', 'password.reset'])
/** Recorded in the server's log too when there is no audit log. */
const SIGN_IN_FAILURES = new Set(['login.failed', 'login.locked', 'sso.failed'])

/** JSON with keys in order, so a signature survives databases that reorder them (jsonb). */
function stable(value: unknown): string {
  if (value === undefined || value === null) return 'null'
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (typeof value === 'object') {
    const keys = Object.keys(value as object)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

const SIGNED = [
  'action',
  'target',
  'doc',
  'title',
  'actorId',
  'actorEmail',
  'via',
  'ip',
  'userAgent',
  'changes',
  'detail',
  'createdAt',
] as const

function cut(value: unknown): unknown {
  if (typeof value === 'string')
    return value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE)}…` : value
  if (value !== null && typeof value === 'object') {
    const json = JSON.stringify(value)
    return json.length > MAX_VALUE ? '…' : value
  }
  return value
}

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)

/**
 * The audit log (`audit` in the config): who did what, when, from where. Entries can't be
 * changed through Easy CMS; each is signed with the secret, so changes in the database show.
 * Available as `cms.audit`.
 */
export class AuditLog {
  /** Entries that could not be written since the server started. */
  failures = 0
  /** Ids of recent entries this server wrote or checked: one written again means a rewind. */
  private readonly ids = new Set<number>()
  /** Ids below this are no longer remembered. */
  private floor = 0

  /** `afterCommit` queues a function for after the transaction it is called in, if any. */
  constructor(
    private readonly cms: EasyCMS,
    private readonly afterCommit?: (fn: () => unknown) => boolean,
  ) {}

  get enabled(): boolean {
    return this.cms.config.audit !== false
  }

  private get settings() {
    return (
      this.cms.config.audit || {
        keepDays: DEFAULT_AUDIT_KEEP,
        values: true,
        failedLogins: DEFAULT_FAILED_LOGINS,
        scope: false,
      }
    )
  }

  /**
   * Writes an entry. The user defaults to the request's. Never throws: a failure is logged and
   * counted, and the dashboard says so.
   */
  async record(entry: {
    action: string
    target?: string | null
    doc?: ID | null
    title?: string | null
    user?: AuthUser | null
    /** Who it was when there is no user, e.g. the email of a failed login. */
    email?: string | null
    changes?: AuditChange[] | null
    detail?: Record<string, unknown> | null
    /** The call's context, when it is not the request's. */
    context?: RequestContext
  }): Promise<void> {
    let written: ID | undefined
    if (!this.enabled) {
      // Without the audit log, failed sign-ins still reach the server's log.
      if (SIGN_IN_FAILURES.has(entry.action)) {
        const ip = auditContext.getStore()?.ip
        this.cms.logger.warn(
          `${entry.action}: ${entry.email ?? entry.user?.email ?? 'unknown'}${ip ? ` from ${ip}` : ''}`,
        )
      }
      if (SIGN_INS.has(entry.action))
        this.cms.logger.info(`${entry.action}: ${entry.user?.email ?? entry.email ?? 'unknown'}`)
      return
    }
    try {
      const context = auditContext.getStore()
      const user = entry.user !== undefined ? entry.user : (context?.user ?? null)
      const scope = this.scopeOf(entry.context ?? context?.context, user)
      const apiKey = user?.apiKey as { name?: string } | undefined
      const row: Record<string, unknown> = {
        action: entry.action,
        target: entry.target ?? null,
        doc: entry.doc === undefined || entry.doc === null ? null : String(entry.doc),
        title: entry.title ? cut(entry.title) : null,
        actorId: user ? String(user.id) : null,
        actorEmail: user?.email ?? entry.email ?? null,
        via: apiKey
          ? 'api-key'
          : context?.via === 'scheduler'
            ? 'scheduler'
            : user
              ? 'user'
              : 'system',
        ip: context?.ip ?? null,
        userAgent: context?.userAgent ? context.userAgent.slice(0, 200) : null,
        changes: entry.changes && entry.changes.length > 0 ? entry.changes : null,
        detail: apiKey ? { ...entry.detail, apiKey: apiKey.name ?? '' } : (entry.detail ?? null),
        createdAt: new Date().toISOString(),
        ...(scope ? { scope } : {}),
      }
      // Signed without its id first (the database assigns it), then with it: an entry copied
      // over another doesn't check out. If the second write fails, the first still does.
      row.signature = this.sign(row)
      row.updatedAt = row.createdAt
      written = (await this.cms.db.create({ collection: AUDIT_LOGS, data: row })).id
      await this.cms.db.update({
        collection: AUDIT_LOGS,
        id: written,
        data: { ...row, signature: this.sign(row, this.cms.config.secret, written) },
      })
    } catch (error) {
      this.failures++
      this.cms.logger.error(
        `Audit log: could not ${written === undefined ? 'write' : `sign #${written} with its id,`} "${entry.action}": ${(error as Error).message}`,
      )
    }
    if (written === undefined) return
    // Only once it is committed: a rolled-back insert's id is used again (SQLite).
    const id = written
    const notice = () => this.notice(id)
    if (!this.afterCommit?.(notice)) await notice()
  }

  /**
   * An entry this server wrote: if its id was taken before, the id counter was set back after
   * the newest entries were deleted (`sqlite_sequence`, `setval`). Logged on the server and
   * recorded as `audit.rewound`, which every check counts as missing entries.
   */
  private async notice(value: ID): Promise<void> {
    const id = Number(value)
    if (!Number.isInteger(id)) return
    if (!this.ids.has(id) && id >= this.floor) {
      this.remember([id])
      return
    }
    let missing = 0
    for (const known of this.ids)
      if (known >= id) {
        missing++
        this.ids.delete(known)
      }
    if (id < this.floor) this.floor = 0
    this.ids.add(id)
    this.cms.logger.error(
      `Audit log: entry #${id} was written before. The newest ${missing} entries were deleted and the id counter set back.`,
    )
    await this.record({ action: 'audit.rewound', target: 'audit', detail: { id, missing } })
  }

  /** Remembers ids of entries that exist, the newest `RECENT`. */
  private remember(ids: readonly number[]): void {
    for (const id of ids) this.ids.add(id)
    if (this.ids.size <= 2 * RECENT) return
    this.floor = Math.max(...this.ids) - RECENT
    for (const id of this.ids) if (id < this.floor) this.ids.delete(id)
  }

  /**
   * A change to a document or global: what changed between `before` and `after`. Internal
   * collections (sessions, versions…) are not logged.
   * @internal
   */
  async content(
    config: CollectionConfig | GlobalConfig,
    global: boolean,
    action: string,
    after: Record<string, unknown> | undefined,
    before: Record<string, unknown> | undefined,
    user: AuthUser | null,
    context?: RequestContext,
  ): Promise<void> {
    if (!this.enabled) return
    if (!global && INTERNAL_COLLECTIONS.has(config.slug)) return
    const doc = after ?? before
    const titleField = global ? undefined : (config as CollectionConfig).useAsTitle
    const rawTitle = titleField ? doc?.[titleField] : undefined
    const title =
      typeof rawTitle === 'string'
        ? rawTitle
        : rawTitle && typeof rawTitle === 'object'
          ? text(
              Object.values(rawTitle as Record<string, unknown>).find((v) => typeof v === 'string'),
            )
          : null
    await this.record({
      action,
      target: global ? `global:${config.slug}` : config.slug,
      doc: global ? null : ((doc?.id as ID | undefined) ?? null),
      title,
      // A trusted call without a user keeps the request's (or is the system).
      ...(user ? { user } : {}),
      changes: action === 'delete' ? null : this.diff(config.fields, before ?? {}, after ?? {}),
      ...(context && Object.keys(context).length > 0 ? { context } : {}),
    })
  }

  /**
   * Fields whose stored value changed. Hidden ones never (the password only as "changed").
   * @internal
   */
  diff(
    fields: readonly Field[],
    before: Record<string, unknown>,
    after: Record<string, unknown>,
  ): AuditChange[] {
    const values = this.settings.values
    const out: AuditChange[] = []
    for (const field of fields) {
      if (field.hidden) continue
      const a = before[field.name]
      const b = after[field.name]
      if (stable(a) === stable(b)) continue
      if (!values || BULKY.has(field.type)) out.push({ field: field.name })
      else out.push({ field: field.name, before: cut(a ?? null), after: cut(b ?? null) })
    }
    if (before.passwordHash !== after.passwordHash && (before.passwordHash || after.passwordHash))
      out.push({ field: 'password' })
    return out
  }

  /** Entries, newest first: `page` (from 1) of `limit` (default 50, at most 100). */
  async list(options: AuditFilter & { page?: number; limit?: number } = {}): Promise<AuditPage> {
    const { page = 1, limit = PAGE, ...filter } = options
    if (!Number.isInteger(page) || page < 1) throw new QueryError('page must be a positive integer')
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new QueryError('limit must be an integer from 1 to 100')
    const result = await this.cms.db.find({
      collection: AUDIT_LOGS,
      where: this.where(filter),
      sort: ['-id'],
      limit,
      page,
    })
    return { ...result, docs: result.docs.map(toEntry) }
  }

  /** The filtered entries as CSV (the newest 10,000). */
  async csv(filter: AuditFilter): Promise<string> {
    const { docs } = await this.cms.db.find({
      collection: AUDIT_LOGS,
      where: this.where(filter),
      sort: ['-id'],
      limit: CSV_LIMIT,
      page: 1,
    })
    const cell = csvCell
    const lines = [
      ['at', 'action', 'target', 'doc', 'title', 'actor', 'via', 'ip', 'changes', 'detail'].join(
        ',',
      ),
      ...docs
        .map(toEntry)
        .map((e) =>
          [
            e.at,
            e.action,
            e.target,
            e.doc,
            e.title,
            e.actor.email,
            e.actor.via,
            e.actor.ip,
            e.changes,
            e.detail,
          ]
            .map(cell)
            .join(','),
        ),
    ]
    return `${lines.join('\r\n')}\r\n`
  }

  /**
   * Checks every entry's signature, and that no entries are missing. Entries signed without their
   * id (by older versions, or when the second write failed) that check out are signed with it.
   */
  async verify(): Promise<AuditVerification> {
    const invalid: ID[] = []
    let checked = 0
    let gaps = 0
    let bound = 0
    let previous: number | undefined
    // What this server knew existed before the pass, to notice the newest entries deleted.
    const known = [...this.ids]
    const seen: number[] = []
    await this.scan(async (row, check) => {
      checked++
      if (!check) invalid.push(row.id)
      else {
        if (row.action === 'audit.rewound') {
          const missing = Number((row.detail as { missing?: unknown } | null)?.missing)
          if (Number.isInteger(missing) && missing > 0) gaps += missing
        }
        if (!check.bound) {
          await this.bind(row)
          bound++
        }
      }
      const id = Number(row.id)
      if (!Number.isInteger(id)) return
      if (previous !== undefined && id > previous + 1) gaps += id - previous - 1
      previous = id
      seen.push(id)
      if (seen.length > 2 * RECENT) seen.splice(0, RECENT)
    })
    gaps += known.filter((id) => id > (previous ?? Number.NEGATIVE_INFINITY)).length
    this.remember(seen.slice(-RECENT))
    const verification = { checked, invalid, gaps, at: new Date().toISOString() }
    await this.record({
      action: 'audit.verify',
      target: 'audit',
      detail: { checked, invalid: invalid.length, gaps, lastId: previous ?? null, bound },
    })
    this.cms.logger.info(
      `Audit log checked: ${checked} entries, last #${previous ?? '-'}; ${invalid.length} changed, ${gaps} missing${bound ? `; ${bound} signed with their ids` : ''}`,
    )
    return verification
  }

  /**
   * Every entry in id order, with how it checks out: `undefined` when it doesn't. A check or
   * `resign` signs every entry that checks out with its id, so one signed without it doesn't
   * when a check since saw it (up to its `lastId`: it didn't check out then), when it is older
   * than a check before it (put back from an old copy of the database), or when it has the
   * signature of an earlier entry (a copy).
   */
  private async scan(
    each: (
      row: RawDocument,
      check: { secret: string; bound: boolean } | undefined,
    ) => Promise<void>,
  ): Promise<void> {
    const checks = (row: Record<string, unknown>) =>
      (row.action === 'audit.verify' || row.action === 'audit.resign') &&
      this.signer(row)?.bound === true
    const { docs: latest } = await this.cms.db.find({
      collection: AUDIT_LOGS,
      where: { action: { in: ['audit.verify', 'audit.resign'] } },
      sort: ['-id'],
      limit: 10,
      page: 1,
    })
    const settled = Number(
      (latest.find(checks)?.detail as { lastId?: unknown } | null | undefined)?.lastId ??
        Number.NaN,
    )
    const unbound = new Set<unknown>()
    let since: number | undefined
    for (let page = 1; ; page++) {
      const result = await this.cms.db.find({
        collection: AUDIT_LOGS,
        sort: ['id'],
        limit: 500,
        page,
      })
      for (const row of result.docs) {
        let check = this.signer(row)
        if (check && !check.bound) {
          const at = Date.parse(String(row.createdAt))
          if (
            Number(row.id) <= settled ||
            (since !== undefined && !(at >= since - SKEW)) ||
            unbound.has(row.signature)
          )
            check = undefined
          else unbound.add(row.signature)
        }
        if (check?.bound && checks(row)) since = Date.parse(String(row.createdAt))
        await each(row, check)
      }
      if (page >= result.totalPages) break
    }
  }

  /** Signs an entry again, with the current secret and its id. */
  private async bind(row: RawDocument): Promise<void> {
    // The whole row: an update replaces the stored document.
    const { id, ...data } = row
    await this.cms.db.update({
      collection: AUDIT_LOGS,
      id,
      data: { ...data, signature: this.sign(row, this.cms.config.secret, id) },
    })
  }

  /**
   * The secret an entry was signed with (the current one or a previous one), and whether with
   * its id; `undefined` when none matches (changed).
   */
  private signer(row: Record<string, unknown>): { secret: string; bound: boolean } | undefined {
    const secrets = secretsOf(this.cms.config)
    for (const secret of secrets)
      if (row.signature === this.sign(row, secret, row.id as ID)) return { secret, bound: true }
    for (const secret of secrets)
      if (row.signature === this.sign(row, secret)) return { secret, bound: false }
    return undefined
  }

  /**
   * After `secret` changed: signs again, with the current secret and their ids, the entries signed
   * with one of `previousSecrets` or without their id, so they still verify once it is removed.
   * Entries that don't check out were changed: they are left as they are, and reported. Records
   * `audit.resign`.
   */
  async resign(): Promise<{ checked: number; resigned: number; invalid: ID[] }> {
    const invalid: ID[] = []
    let checked = 0
    let resigned = 0
    let lastId: ID | null = null
    await this.scan(async (row, check) => {
      checked++
      lastId = row.id
      if (!check) invalid.push(row.id)
      else if (!check.bound || check.secret !== this.cms.config.secret) {
        await this.bind(row)
        resigned++
      }
    })
    await this.record({
      action: 'audit.resign',
      target: 'audit',
      detail: { checked, resigned, invalid: invalid.length, lastId },
    })
    return { checked, resigned, invalid }
  }

  /**
   * Daily upkeep from `runJobs`: deletes entries older than `keep` days, then verifies the log.
   * Runs when the last check is more than a day old.
   * @internal
   */
  async upkeep(now: Date = new Date()): Promise<void> {
    if (!this.enabled) return
    const last = await this.lastVerification()
    if (last && now.getTime() - Date.parse(last.at) < DAY) return
    const keep = this.settings.keepDays
    if (keep > 0) {
      const before = new Date(now.getTime() - keep * DAY).toISOString()
      for (;;) {
        const { docs } = await this.cms.db.find({
          collection: AUDIT_LOGS,
          where: { createdAt: { lt: before } },
          sort: ['id'],
          limit: 500,
          page: 1,
        })
        for (const row of docs) await this.cms.db.delete({ collection: AUDIT_LOGS, id: row.id })
        if (docs.length < 500) break
      }
    }
    await auditContext.run({ via: 'scheduler', user: null }, () => this.verify())
  }

  /**
   * What the dashboard warns about: many failed logins, sign-ins of break-glass accounts in the
   * last day, entries not written, a failed check.
   */
  async attention(
    now: Date = new Date(),
  ): Promise<
    (
      | { id: 'failed-logins'; count: number }
      | { id: 'break-glass'; count: number; emails: string[] }
      | { id: 'audit-failures'; count: number }
      | { id: 'audit-tampered'; invalid: number; at: string }
    )[]
  > {
    if (!this.enabled) return []
    const out: Awaited<ReturnType<AuditLog['attention']>> = []
    const hour = new Date(now.getTime() - 3_600_000).toISOString()
    const failed = await this.cms.db.count({
      collection: AUDIT_LOGS,
      where: {
        and: [{ action: { in: ['login.failed', 'sso.failed'] } }, { createdAt: { gte: hour } }],
      },
    })
    if (failed >= this.settings.failedLogins) out.push({ id: 'failed-logins', count: failed })
    const day = new Date(now.getTime() - 86_400_000).toISOString()
    const breakGlass = await this.cms.db.find({
      collection: AUDIT_LOGS,
      where: { and: [{ action: { equals: 'login.breakGlass' } }, { createdAt: { gte: day } }] },
      sort: ['-id'],
      limit: 0,
      page: 1,
    })
    if (breakGlass.docs.length > 0)
      out.push({
        id: 'break-glass',
        count: breakGlass.docs.length,
        emails: [...new Set(breakGlass.docs.map((row) => String(row.actorEmail ?? '')))],
      })
    if (this.failures > 0) out.push({ id: 'audit-failures', count: this.failures })
    const last = await this.lastVerification()
    if (last && last.invalid > 0)
      out.push({ id: 'audit-tampered', invalid: last.invalid, at: last.at })
    return out
  }

  // -------------------------------------------------------------------------

  /** The part of the site a context is in (`scope`), or `null`. @internal */
  scopeOf(context: RequestContext | undefined, user: AuthUser | null = null): string | null {
    const scope = this.settings.scope
    return (scope && context ? scope({ context, user }) : null) ?? null
  }

  /** With `id`, the entry's id is signed too; without, as older versions did. */
  private sign(row: Record<string, unknown>, secret = this.cms.config.secret, id?: ID): string {
    // The scope is signed only when there is one, so entries from before scopes stay valid.
    const values: unknown[] = SIGNED.map((key) => row[key] ?? null)
    if (typeof row.scope === 'string' && row.scope) values.push(row.scope)
    const payload = stable(values)
    return hmac(
      secret,
      id === undefined ? `audit:${payload}` : `audit:${String(id)}:${payload}`,
      'base64url',
    )
  }

  private async lastVerification(): Promise<{ at: string; invalid: number } | null> {
    const { docs } = await this.cms.db.find({
      collection: AUDIT_LOGS,
      where: { action: { equals: 'audit.verify' } },
      sort: ['-id'],
      limit: 1,
      page: 1,
    })
    const row = docs[0]
    if (!row) return null
    const detail = (row.detail ?? {}) as { invalid?: number }
    return { at: String(row.createdAt), invalid: detail.invalid ?? 0 }
  }

  private where(filter: AuditFilter): Where | undefined {
    const parts: Where[] = []
    if (filter.action) {
      // `login` also finds `login.failed`; `role` finds `role.create`, `role.update`…
      parts.push({
        or: [{ action: { equals: filter.action } }, { action: { like: `${filter.action}.` } }],
      })
    }
    if (filter.target) parts.push({ target: { equals: filter.target } })
    if (filter.doc) parts.push({ doc: { equals: filter.doc } })
    if (filter.actor) parts.push({ actorEmail: { like: filter.actor } })
    if (filter.from) parts.push({ createdAt: { gte: filter.from } })
    if (filter.to) parts.push({ createdAt: { lte: filter.to } })
    if (filter.scope) parts.push({ scope: { equals: filter.scope } })
    return parts.length === 0 ? undefined : parts.length === 1 ? parts[0] : { and: parts }
  }
}

function toEntry(row: RawDocument): AuditEntry {
  return {
    id: row.id,
    at: String(row.createdAt),
    action: String(row.action),
    target: text(row.target),
    doc: text(row.doc),
    title: text(row.title),
    actor: {
      id: text(row.actorId),
      email: text(row.actorEmail),
      via: String(row.via ?? 'system'),
      ip: text(row.ip),
      userAgent: text(row.userAgent),
    },
    changes: (row.changes as AuditChange[] | null) ?? null,
    detail: (row.detail as Record<string, unknown> | null) ?? null,
  }
}
