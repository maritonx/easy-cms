import { backupAttention } from '../backups.js'
import { EMAIL_DELIVERIES, SCHEDULED_JOBS, WEBHOOK_DELIVERIES } from '../builtins.js'
import type { EasyCMS } from '../local-api.js'
import { VERSION } from '../version.js'
import { failedJobs, pausedJobs } from './admin-jobs.js'

/** Something an admin should look at, shown on the dashboard with a link to how to fix it. */
export type AdminAttention =
  /** Webhook deliveries that failed for good in the last 7 days; `url`: the one failing most. */
  | { id: 'webhooks'; count: number; url: string }
  /** Emails waiting over an hour, or that failed for good in the last 7 days. */
  | { id: 'emails'; count: number }
  /** Scheduled publishing more than 10 minutes late: nothing runs `jobs/run`. */
  | { id: 'scheduled'; count: number }
  /** No `email` in the config: no forgotten-password links, invitations or form emails. */
  | { id: 'no-email' }
  /** In production: admins who sign in with a password alone, without an authenticator app. */
  | { id: 'admins-without-app'; count: number; emails: string[] }
  /** In production without `serverURL`: links in emails can't be made. */
  | { id: 'no-server-url' }
  /** The last scheduled backup failed, or none finished in two periods (`backups.every`). */
  | { id: 'backups'; failed: boolean; lastDone: string | null }
  /** Many failed logins in the last hour (`audit.failedLogins`): someone may be guessing. */
  | { id: 'failed-logins'; count: number }
  /** Break-glass accounts signed in with a password in the last day (`auth.password`). */
  | { id: 'break-glass'; count: number; emails: string[] }
  /** Audit log entries that could not be written since the server started. */
  | { id: 'audit-failures'; count: number }
  /** The last check of the audit log found entries changed in the database. */
  | { id: 'audit-tampered'; invalid: number; at: string }
  /** `jobs` of the config whose last run failed (Settings → Jobs). */
  | { id: 'jobs'; count: number; names: string[] }
  /** `jobs` paused from Settings → Jobs. */
  | { id: 'jobs-paused'; count: number; names: string[] }
  /** Connections whose test or last use failed (Settings → Integrations, #311). */
  | { id: 'integrations'; count: number; names: string[]; secrets?: number }

/** What the dashboard shows admins (`GET <api>/admin/status`). */
export interface AdminStatus {
  system: {
    /** `@easy-cms/core`'s version. */
    version: string
    /** The database adapter, e.g. `sqlite` or `postgres`. */
    database: string
    /** Where uploads are stored, e.g. `local` or `s3`. */
    storage: string
    /** The email adapter's name, `custom` when it has none, or `null` without email. */
    email: string | null
    /** The search adapter's name, `custom` when it has none, or `null` without `search`. */
    search: string | null
    /** `telemetry` is on: OpenTelemetry traces or metrics. */
    telemetry: boolean
    /**
     * With `telemetry`, for each signal it turns on: whether an OpenTelemetry SDK takes it, checked
     * as the status is read. All `false`: spans and metrics go nowhere. `null` without `telemetry`.
     */
    telemetrySdk: { traces?: boolean; metrics?: boolean } | null
    /** The config's plugins, with their name and version when they give them. */
    plugins: { name?: string; version?: string }[]
    /** Field types from packages (`fieldTypes`). */
    fieldTypes: string[]
  }
  attention: AdminAttention[]
}

const DAY = 86_400_000
const has = (cms: EasyCMS, slug: string) => cms.config.collections.some((c) => c.slug === slug)

/** The system summary and the problems to look at, for admins. */
export async function adminStatus(cms: EasyCMS): Promise<AdminStatus> {
  const config = cms.config
  const attention: AdminAttention[] = []
  const now = Date.now()
  const weekAgo = new Date(now - 7 * DAY).toISOString()

  if (has(cms, WEBHOOK_DELIVERIES)) {
    const failed = await cms.db.find({
      collection: WEBHOOK_DELIVERIES,
      where: { and: [{ state: { equals: 'failed' } }, { updatedAt: { gte: weekAgo } }] },
      sort: ['-updatedAt'],
      limit: 200,
      page: 1,
    })
    if (failed.totalDocs > 0) {
      const byUrl = new Map<string, number>()
      for (const row of failed.docs) {
        const url = String(row.url ?? '')
        byUrl.set(url, (byUrl.get(url) ?? 0) + 1)
      }
      const [url] = [...byUrl.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['']
      attention.push({ id: 'webhooks', count: failed.totalDocs, url })
    }
  }

  if (has(cms, EMAIL_DELIVERIES)) {
    const count = await cms.db.count({
      collection: EMAIL_DELIVERIES,
      where: {
        or: [
          { and: [{ state: { equals: 'failed' } }, { updatedAt: { gte: weekAgo } }] },
          {
            and: [
              { state: { equals: 'pending' } },
              { createdAt: { lte: new Date(now - 60 * 60_000).toISOString() } },
            ],
          },
        ],
      },
    })
    if (count > 0) attention.push({ id: 'emails', count })
  }

  if (has(cms, SCHEDULED_JOBS)) {
    const count = await cms.db.count({
      collection: SCHEDULED_JOBS,
      where: {
        and: [
          { state: { equals: 'pending' } },
          { runAt: { lte: new Date(now - 10 * 60_000).toISOString() } },
        ],
      },
    })
    if (count > 0) attention.push({ id: 'scheduled', count })
  }

  const failed = await failedJobs(cms)
  if (failed.length > 0) attention.push({ id: 'jobs', count: failed.length, names: failed })
  const paused = await pausedJobs(cms)
  if (paused.length > 0) attention.push({ id: 'jobs-paused', count: paused.length, names: paused })
  if (config.integrations.length > 0) {
    const broken = await cms.integrations.broken()
    if (broken.length > 0)
      attention.push({
        id: 'integrations',
        count: broken.length,
        names: broken.map((b) => `${b.integration}: ${b.name}`),
      })
  }

  const backups = await backupAttention(cms)
  if (backups) attention.push(backups)
  attention.push(...(await cms.audit.attention()))

  const email = await cms.emailAdapter().catch(() => undefined)
  if (!email) attention.push({ id: 'no-email' })
  if (process.env.NODE_ENV === 'production') {
    if (!config.serverURL) attention.push({ id: 'no-server-url' })
    const emails: string[] = []
    for (const admin of await cms.auth.totp.without(['admin']))
      if (await cms.auth.sso.passwordAllowed(admin)) emails.push(String(admin.email))
    if (emails.length > 0)
      attention.push({ id: 'admins-without-app', count: emails.length, emails: emails.slice(0, 5) })
  }

  return {
    system: {
      version: VERSION,
      database: config.db.name,
      storage: config.upload.storage?.name ?? 'local',
      email: email ? (email.name ?? 'custom') : null,
      search: config.search ? (config.search.name ?? 'custom') : null,
      telemetry: !!config.telemetry,
      telemetrySdk: cms.telemetry?.sdk() ?? null,
      plugins: config.installedPlugins.map((p) => ({ ...p })),
      fieldTypes: config.fieldTypes.map((t) => t.name),
    },
    attention,
  }
}
