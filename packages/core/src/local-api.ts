import type { AuthUser, ID, RequestContext, Where } from './access.js'
import {
  andWhere,
  evaluateAccess,
  FieldAccessChecker,
  filterInput,
  stripFields,
} from './access-control.js'
import { ACTION_PREFIX, runAction, runListAction } from './actions.js'
import { Ai } from './ai.js'
import {
  API_KEYS,
  type ApiKeyOperation,
  type ApiKeyPermissions,
  keyAllows,
  newApiKey,
} from './api-keys.js'
import { AuditLog, auditContext } from './audit.js'
import { Auth, asMember } from './auth/auth.js'
import { COMMON_PASSWORDS } from './auth/common-passwords.js'
import { hashPassword, MIN_PASSWORD_LENGTH } from './auth/password.js'
import { requireRecent } from './auth/recent.js'
import { SignInProviders } from './auth/sign-in-providers.js'
import { secretsOf, signedWith, signPreviewToken, verifyPreviewToken } from './auth/tokens.js'
import { backupUnavailable, runDueBackups } from './backups.js'
import {
  EMAIL_DELIVERIES,
  EMAIL_LOG,
  INTERNAL_COLLECTIONS,
  JOB_RUNS,
  MEDIA,
  MEDIA_FOLDERS,
  OUTBOX,
  REALTIME_EVENTS,
  SCHEDULED_JOBS,
  STATE_TRANSITIONS,
  USERS,
  WEBHOOK_DELIVERIES,
} from './builtins.js'
import {
  type BulkOperation,
  type BulkResult,
  bulkIds,
  runBulkOperations,
  startBulk,
} from './bulk.js'
import {
  applyComputed,
  type ComputeMode,
  hasComputed,
  joinQueryMessage,
  virtualAlong,
  virtualQueryMessage,
  wherePaths,
} from './computed.js'
import type {
  ActionResult,
  CollectionConfig,
  Config,
  GlobalConfig,
  ImageSize,
  JobConfig,
  ResolvedConfig,
} from './config.js'
import type {
  CursorDocs,
  Database,
  OutboxRow,
  PaginatedDocs,
  RawDocument,
  SchemaMode,
  UncountedDocs,
} from './database.js'
import {
  applyDefaults,
  fillMissing,
  generateSlugs,
  mergeForUpdate,
  parseId,
  type Reference,
  validateFields,
} from './document.js'
import {
  type EmailAdapter,
  type EmailLogStore,
  type EmailMessage,
  type EmailQueue,
  Mailer,
  type QueuedEmail,
} from './email.js'
import { EmailProviders, hasEmail } from './email-providers.js'
import {
  ActionError,
  ConfigError,
  EasyCMSError,
  errorText,
  type FieldError,
  ForbiddenError,
  isPassingError,
  NotFoundError,
  OutsideAccessError,
  PayloadTooLargeError,
  QueryError,
  UnauthorizedError,
  ValidationError,
} from './errors.js'
import {
  type Field,
  type FilterOptions,
  JOIN_LIMIT,
  JOIN_SORT,
  type JoinValue,
  mimeAllowedBy,
  uniqueWithinOf,
} from './fields.js'
import type {
  CollectionDocument,
  CollectionSlug,
  CreateInput,
  GlobalDocument,
  GlobalInput,
  GlobalSlug,
  MediaDocument,
  TransitionNameOf,
  UpdateInput,
} from './infer.js'
import { Integrations } from './integrations.js'
import {
  ALL_LOCALES,
  localizeSort,
  localizeWhere,
  pickLocale,
  toLocaleMaps,
} from './localization.js'
import { consoleLogger, jsonLogger, type Logger, logFormat } from './logger.js'
import {
  EXTENSIONS,
  imageDimensions,
  isPrivateKey,
  mimeAllowed,
  sizeKey,
  sniffMimeType,
  storageKey,
  typeFromName,
  typeRefused,
  withCharset,
  withPrivacy,
} from './media.js'
import { MediaFolders, PUBLIC_FILES } from './media-folders.js'
import {
  warnCheckAfterUpdate,
  warnLegacySignature,
  warnOldNode,
  warnOutboxDefault,
  warnRequiredLocales,
} from './next-major.js'
import { Outbox, type OutboxEntry, type OutboxStep } from './outbox.js'
import { Outgoing } from './outgoing.js'
import { DEFAULT_DEPTH, type Loader, MAX_DEPTH, populate } from './populate.js'
import { RateLimiter } from './rate-limit.js'
import {
  matchesWhere,
  Realtime,
  type RealtimeChange,
  type RealtimeEvent,
  type RealtimeMessage,
  realtimeRow,
  type Subscription,
} from './realtime.js'
import { joinFieldsOf, resolveConfig } from './resolve-config.js'
import { cacheTags } from './rest/http-cache.js'
import { Roles } from './roles.js'
import { encode, fromBase64Url, toBase64Url } from './runtime/bytes.js'
import { createContext } from './runtime/context.js'
import { hash, hmac, randomBytes, randomUUID } from './runtime/crypto.js'
import { fetchRemoteFile, RemoteFileError } from './runtime/node/remote-file.js'
import { SearchIndex } from './search.js'
import {
  fromStates,
  lockedIn,
  type StateMachineConfig,
  type StateTransitionRecord,
  sameValue,
  stateFieldOf,
  type TransitionConfig,
  type TransitionOptions,
  transitionBlocked,
} from './state-machine.js'
import { type DirectUpload, diskStorage, type StorageAdapter } from './storage.js'
import { DEFAULT_RETENTION_DAYS, TaskQueue, type TaskQueueOf } from './task-queue.js'
import { Telemetry } from './telemetry.js'
import { dueAt } from './time-of-day.js'
import {
  collectionParent,
  globalParent,
  snapshotOf,
  type Version,
  VersionStore,
  type VersionSummary,
  versionLimit,
} from './versions.js'
import {
  type QueuedDelivery,
  type SYSTEM_EVENTS,
  type WebhookEvent,
  type WebhookQueue,
  Webhooks,
} from './webhooks.js'
import { resolveWhereValues } from './where-values.js'
import { Workflows, type WorkflowsOfConfig } from './workflows.js'

type Data = Record<string, unknown>

// When the config type is not a literal (e.g. loaded at runtime), fall back to loose types.
type Slug<C extends Config> = string extends CollectionSlug<C> ? string : CollectionSlug<C>
type GSlug<C extends Config> = string extends GlobalSlug<C> ? string : GlobalSlug<C>
/**
 * Whether reads with the locale `L` return localized fields as `{ [locale]: value }` maps: only
 * the literal `'all'`, with `localization` set. A locale typed `string` reads as one locale.
 */
type AllLocales<C extends Config, L> = [L] extends ['all']
  ? C extends { readonly localization: { readonly locales: readonly string[] } }
    ? true
    : false
  : false
type Doc<C extends Config, S, L = undefined> =
  string extends CollectionSlug<C>
    ? RawDocument
    : CollectionDocument<C, S & CollectionSlug<C>, AllLocales<C, L>>
type Create<C extends Config, S> =
  string extends CollectionSlug<C> ? Data : CreateInput<C, S & CollectionSlug<C>>
type Update<C extends Config, S> =
  string extends CollectionSlug<C> ? Data : UpdateInput<C, S & CollectionSlug<C>>
type GDoc<C extends Config, S, L = undefined> =
  string extends GlobalSlug<C> ? Data : GlobalDocument<C, S & GlobalSlug<C>, AllLocales<C, L>>
type GInput<C extends Config, S> =
  string extends GlobalSlug<C> ? Data : GlobalInput<C, S & GlobalSlug<C>>

type TransitionName<C extends Config, S> =
  string extends CollectionSlug<C> ? string : TransitionNameOf<C, S>

/** A collection slug of the config `C` (any string when the config isn't a literal). */
export type SlugOf<C extends Config> = Slug<C>
/**
 * A document of collection `S` as the Local API returns it, e.g. for helpers that take an
 * `EasyCMS<C>`: inferred from a literal config, loose otherwise. `L` is the locale read
 * (`'all'`: localized fields are `{ [locale]: value }` maps).
 */
export type DocumentOf<C extends Config, S, L = undefined> = Doc<C, S, L>

export interface AccessOptions {
  /**
   * The Local API trusts its caller and skips access rules by default.
   * Pass `false` (with `user`) to apply them, as the REST API does.
   */
  readonly overrideAccess?: boolean
  /** The user to check access for. `null` = not logged in. */
  readonly user?: AuthUser | null
  /**
   * What the call is about besides its user, e.g. the tenant (see `onRequest`): given to access
   * functions, hooks and `filterOptions`.
   */
  readonly context?: RequestContext
}

export interface DepthOptions extends AccessOptions {
  /** How many levels of relationships to populate. Default 1, maximum 3. */
  readonly depth?: number
  /**
   * With `localization`: the locale to read, and for writes the locale the data is in. Default:
   * the default locale. `'all'` reads (and writes) localized fields as `{ [locale]: value }`.
   */
  readonly locale?: string
}

export interface UpdateOptions extends DepthOptions {
  /**
   * Upkeep of the live document, e.g. values a plugin keeps up to date (a page's path): with
   * drafts and versions a pending draft stays as it is (edits go to it by default), the status
   * stays, and no version is added to the history. A required field that is empty already may stay
   * empty (e.g. added to the config later, or in the default locale only); a value it has can't be
   * removed.
   */
  readonly live?: boolean
  /**
   * Saves only when the stored document still matches this at the moment of writing (compare and
   * set), e.g. `{ status: { equals: 'pending' } }` so that one of two concurrent calls wins.
   * `update()` then returns `null` when it doesn't match, after its `before*` hooks ran.
   */
  readonly where?: Where
}

export interface IncrementOptions {
  /** Only when the result stays at or above this, e.g. `0` for stock. */
  readonly min?: number
  /** Only when the result stays at or below this. */
  readonly max?: number
}

export interface ReadOptions extends DepthOptions {
  /**
   * Include drafts. By default only published documents of collections with
   * `drafts: true` are returned, including when populating relationships (FR-DRF-04).
   */
  readonly draft?: boolean
  /** Use the default locale's value when a localized value is empty. Default: `localization.fallback`. */
  readonly fallbackLocale?: boolean
}

/** `cms.subscribe()`: what to follow, and as whom. */
export interface SubscribeOptions extends ReadOptions {
  /** Only this document. */
  readonly id?: ID
  /** Only documents matching it, as in `find`. */
  readonly where?: Where
  /** Resume after this event (an event's `eventId`): what was missed since comes first. */
  readonly after?: string
}

/** A subscription of `cms.subscribe()`: its events, in order, until `close()`. */
export interface RealtimeSubscription<T>
  extends AsyncIterableIterator<RealtimeEvent<T> | { readonly event: 'reset' }> {
  /** Resolves once it is following (events of saves before that may not come). */
  readonly ready: Promise<void>
  /** Stops it: a loop over it ends. */
  close(): void
}

export interface FindOptions extends ReadOptions {
  readonly where?: Where
  /** Field path, `-` prefix for descending. Default `-createdAt`. */
  readonly sort?: string | readonly string[]
  /** Default 10. `0` returns every document. */
  readonly limit?: number
  /** 1-based. Default 1. */
  readonly page?: number
  /**
   * `false` skips counting the matching documents: `totalDocs` and `totalPages` are `null`, and
   * `hasNextPage` still says whether there is more. Default `true`.
   */
  readonly count?: boolean
  /**
   * Cursor pagination instead of `page`: `''` for the first page, then the `nextCursor` of the
   * page before. Fast on deep pages of large collections; no page numbers or totals.
   */
  readonly cursor?: string
}

export interface SearchOptions extends DepthOptions {
  /** Searchable collections to look in. Default: every collection with `search`. */
  readonly collections?: readonly string[]
  /** Default 10, at most 100. */
  readonly limit?: number
  /** 1-based. Default 1. */
  readonly page?: number
}

/** What `cms.search()` finds: documents, best match first. */
export interface SearchResults {
  readonly hits: readonly { readonly collection: string; readonly doc: Record<string, unknown> }[]
  /** Matches before access rules: a page can hold fewer than `limit`. */
  readonly total: number
  readonly page: number
  readonly limit: number
  readonly hasNextPage: boolean
}

/** What a listener of `cms.on` gets: the event's name, its data, and the document it is about. */
export interface EventMessage {
  readonly event: string
  readonly data: Record<string, unknown>
  /** The document or global it is about, when there is one. */
  readonly about?: { readonly collection?: string; readonly id?: ID; readonly global?: string }
}
export type EventListener = (message: EventMessage) => unknown

export interface CreateEasyCMSOptions {
  /** Project root. Default `process.cwd()`. */
  readonly cwd?: string
  /**
   * Run due scheduled jobs and webhook retries every minute in this process. Default: on when
   * a collection or global has `schedule`, or `webhooks`, `email` or `jobs` is set. Turn it off
   * where a cron calls `runJobs` (or `GET <api>/jobs/run`) instead. Off, an in-memory `search`
   * index (`memorySearch()`) isn't built at start either: call `reindexSearch()`.
   */
  readonly scheduler?: boolean
  /** Default `verify` when `NODE_ENV=production`, otherwise `push`. */
  readonly schema?: SchemaMode
  readonly logger?: Logger
  readonly interactive?: boolean
}

/** Connects to the database and returns the Local API. */
export async function createEasyCMS<const C extends Config>(
  // A config as written, or as `loadConfig` resolved it.
  config: C | ResolvedConfig,
  options: CreateEasyCMSOptions = {},
): Promise<EasyCMS<C>> {
  const resolved = await resolveConfig(config)
  const logger =
    options.logger ?? (logFormat(resolved.logs) === 'json' ? jsonLogger() : consoleLogger)
  for (const warning of resolved.warnings)
    logger.warn(
      `Config: ${warning.path} ${warning.message}${warning.hint ? ` (${warning.hint})` : ''}`,
    )
  const cwd = options.cwd ?? process.cwd()
  const storage = resolved.upload.storage ?? diskStorage({ dir: resolved.upload.dir })
  await storage.init?.({ cwd })
  if (resolved.upload.privateStorage) await resolved.upload.privateStorage.init?.({ cwd })
  // Before connecting: a missing @opentelemetry/api stops startup with nothing to close.
  const telemetry = await Telemetry.load(resolved.telemetry)
  const connected = await resolved.db.init({
    config: resolved,
    cwd,
    schema: options.schema ?? (process.env.NODE_ENV === 'production' ? 'verify' : 'push'),
    logger,
    interactive: options.interactive ?? false,
  })
  const db = telemetry ? telemetry.database(connected, dbSystem(resolved.db.name)) : connected
  if (resolved.outbox && db.outbox !== true) {
    await db.destroy()
    throw new ConfigError([
      {
        path: 'outbox',
        message: `needs a database adapter that writes outbox rows; "${resolved.db.name}" doesn't`,
        hint: 'use @easy-cms/db-sqlite or @easy-cms/db-postgres 1.12 or later',
      },
    ])
  }
  const checked = resolved.collections.find((c) => c.access?.checkAfterUpdate)
  if (checked && db.checksAfterUpdate !== true) {
    await db.destroy()
    throw new ConfigError([
      {
        path: `collections.${checked.slug}.access.checkAfterUpdate`,
        message: `needs a database adapter that checks a document after writing it; "${resolved.db.name}" doesn't`,
        hint: 'use @easy-cms/db-sqlite or @easy-cms/db-postgres 1.71 or later',
      },
    ])
  }
  // Not for an adapter that can't have an outbox: there is nothing to turn on.
  if (db.outbox === true) warnOutboxDefault(resolved)
  warnLegacySignature(resolved)
  warnOldNode()
  const cms = new EasyCMS<C>(resolved, db, logger, storage, cwd)
  cms.telemetry = telemetry
  if (resolved.search?.ephemeral && process.env.NODE_ENV === 'production')
    logger.warn(
      `Search: the "${resolved.search.name ?? 'custom'}" index lives in this process's memory: it is built again at each start, and each instance has its own. Use a search engine adapter for large sites or several instances.`,
    )
  if (options.scheduler !== false) cms.startSearch()
  const scheduling =
    [...resolved.collections, ...resolved.globals].some((c) => c.schedule) ||
    (resolved.webhooks?.length ?? 0) > 0 ||
    resolved.email !== undefined ||
    resolved.jobs.length > 0 ||
    resolved.outbox === true ||
    // Pruning old realtime events.
    resolved.collections.some((c) => c.slug === REALTIME_EVENTS) ||
    // Whenever this database can make backups, not only with `backups.frequency`: an admin can set
    // the schedule in Settings → Backups, and jobs also finish backups a stopped process left,
    // mark interrupted ones failed and send failed copies to destinations again.
    backupUnavailable(cms as unknown as EasyCMS) === null
  if (realtimeWithoutTransactions(resolved, db))
    logger.warn(
      `Realtime: "${resolved.db.name}" can't write events in the save's transaction; they are written right after it, so a crash in between loses one.`,
    )
  if (scheduling && options.scheduler !== false) cms.startScheduler()
  // A new `auth.password` takes effect now: recorded, and sessions that may no longer exist end.
  if (options.schema !== 'skip')
    await cms.auth
      .applyPasswordPolicy()
      .catch((error) => logger.error(`Password sign-in policy: ${errorText(error)}`, { error }))
  // Roles that must use an authenticator app from now on, in the same way.
  if (options.schema !== 'skip')
    await cms.auth.totp
      .applyPolicy()
      .catch((error) => logger.error(`Authenticator app policy: ${errorText(error)}`, { error }))
  // Until the first admin exists, whoever has the setup code becomes it.
  if (
    process.env.NODE_ENV === 'production' &&
    !resolved.auth.setupCode &&
    (await cms.auth.hasUsers().catch(() => true)) === false
  )
    logger.warn(
      resolved.auth.setupCode === false
        ? 'No admin exists yet and `auth.setupCode` is false: whoever opens the admin first becomes the admin.'
        : `No admin exists yet. To create the first one, open the admin and enter this setup code: ${cms.auth.setupCode()} (or choose your own with EASY_CMS_SETUP_CODE, or run \`easy-cms admin:create\`).`,
    )
  return cms
}

function realtimeWithoutTransactions(config: ResolvedConfig, db: Database): boolean {
  return config.collections.some((c) => c.slug === REALTIME_EVENTS) && db.outbox !== true
}

/** `db.system.name` of an adapter, as OpenTelemetry names it (`postgresql`, `sqlite`). */
function dbSystem(name: string): string {
  if (name.includes('postgres') || name.includes('pglite')) return 'postgresql'
  return name.includes('sqlite') ? 'sqlite' : name
}

/** A scheduled publish or unpublish. */
export interface ScheduledPublish {
  readonly id: ID
  readonly action: 'publish' | 'unpublish'
  /** ISO time the job runs at (or after). */
  readonly runAt: string
  /** `running`: claimed by an instance that is publishing it now. */
  readonly state: 'pending' | 'running' | 'done' | 'failed'
  readonly error: string | null
  readonly author: ID | null
  /**
   * The required fields still empty, for which publishing would be refused now: fill them in
   * before `runAt`. Paths as in a `ValidationError`. Only for a `publish`, and only from
   * `schedule`, `findSchedule` and those of globals; absent when nothing is missing.
   */
  readonly missing?: readonly FieldError[]
}

const toJob = (row: RawDocument): ScheduledPublish => ({
  id: row.id,
  action: row.action as ScheduledPublish['action'],
  runAt: String(row.runAt),
  state: row.state as ScheduledPublish['state'],
  error: (row.error as string | null) ?? null,
  author: (row.author as ID | null) ?? null,
})

/** Access has been checked (or skipped) for one call. */
interface Guard {
  readonly enforce: boolean
  readonly user: AuthUser | null
  readonly context: RequestContext
}

/**
 * The default export of `easy-cms/seed.ts`, run by `easy-cms seed`: adds sample or starting
 * content with the Local API (access off). It runs on every call, so check what is there first.
 */
export type Seed<C extends Config = Config> = (cms: EasyCMS<C>) => Promise<void> | void

export class EasyCMS<C extends Config = Config> {
  readonly config: ResolvedConfig
  readonly db: Database
  readonly logger: Logger
  /** Login, logout and session checks. */
  readonly auth: Auth
  /** Where uploaded files are stored. */
  readonly storage: StorageAdapter
  /**
   * Where files in private folders are stored (`upload.privateStorage`, else `storage` when it has
   * no public URLs); `null` when private folders can't be used.
   */
  readonly privateStorage: StorageAdapter | null
  /** Project root: relative paths in the config (e.g. `admin.modules`) start here. */
  readonly cwd: string
  /** Roles and their permissions (`auth.rbac`, Settings → Roles). */
  readonly roles: Roles
  /** Who did what (`audit`, Settings → Audit log). */
  readonly audit: AuditLog
  /** Folders of the media library and their permissions (`upload.folders`). */
  readonly folders: MediaFolders
  /** Accounts connected to plugins' integrations (`integrations`, Settings → Integrations). */
  readonly integrations: Integrations
  /** Calls to addresses typed in Integrations, kept off the private network (`integrationHosts`). */
  readonly outgoing: Outgoing
  /** Email providers chosen in the admin, their webhooks and the suppression list (#404). */
  readonly emailProviders: EmailProviders
  /** Sign-in providers: the config's and those turned on in the admin. */
  readonly signIn: SignInProviders
  /** AI for the admin's features (#357): `null` without an AI plugin (`ai` in the config). */
  readonly ai: Ai | null
  private readonly versions: VersionStore
  private readonly webhooks: Webhooks
  private readonly mailer: Mailer
  /** With `outbox: true`: runs after hooks and events from rows saves write. */
  private readonly outbox: Outbox | undefined
  /**
   * The task queue (`tasks` in the config, ADR-0077): `cms.jobs.enqueue(name, payload, options)`,
   * `get`, `list`, `cancel`, `retry`. Without `tasks`, enqueuing is an error.
   */
  readonly jobs: TaskQueueOf<C>
  /**
   * Durable workflows (`workflows` in the config, ADR-0077): `cms.workflows.start(name, input)`,
   * `sendEvent`, `get`, `list`, `cancel`, `retry`.
   */
  readonly workflows: WorkflowsOfConfig<C>
  /** @internal With collections that have `realtime: true`: their subscribers (ADR-0070). */
  readonly realtime: Realtime | undefined
  /** @internal Requests per client (`rateLimit`), for the REST API. */
  readonly rateLimiter: RateLimiter | undefined
  /** With `search`: keeps the index in step with published documents. */
  private readonly searchIndex: SearchIndex | undefined
  /** @internal With `telemetry`: OpenTelemetry spans and metrics (set by `createEasyCMS`). */
  telemetry: Telemetry | undefined
  /**
   * Set while `transaction` runs: what waits for its commit (after hooks, events, the outbox and
   * realtime), dropped when it rolls back.
   */
  private readonly txs = createContext<{ open: boolean; after: (() => unknown)[] }>()

  /** @internal */
  constructor(
    config: ResolvedConfig,
    db: Database,
    logger: Logger = consoleLogger,
    storage: StorageAdapter = diskStorage({ dir: config.upload.dir }),
    cwd: string = process.cwd(),
    privateStorage?: StorageAdapter | null,
  ) {
    this.config = config
    this.db = db
    this.logger = logger
    this.storage = storage
    // A storage that can give files public URLs (S3, Vercel Blob…) never holds private files.
    this.privateStorage =
      privateStorage !== undefined
        ? privateStorage
        : (config.upload.privateStorage ?? (typeof storage.url === 'function' ? null : storage))
    this.cwd = cwd
    this.versions = new VersionStore(db)
    this.roles = new Roles(
      config,
      db,
      (message) => logger.info(message),
      (entry) => this.audit.record(entry),
    )
    this.audit = new AuditLog(this as unknown as EasyCMS, (fn) => this.afterCommit(fn))
    this.outgoing = new Outgoing(config, logger)
    this.integrations = new Integrations(this as unknown as EasyCMS)
    this.emailProviders = new EmailProviders(this as unknown as EasyCMS)
    this.signIn = new SignInProviders(this as unknown as EasyCMS)
    this.ai = config.ai ? new Ai(this as unknown as EasyCMS, config.ai) : null
    // `listeners` in the config (plugins' notifications…): as with `cms.on`.
    for (const listener of config.listeners ?? []) {
      const run = (message: EventMessage) =>
        listener.handler(message, { cms: this as unknown as EasyCMS })
      if (listener.events === '*') this.anyListeners.add(run)
      else for (const event of listener.events) this.on(event, run)
    }
    this.folders = new MediaFolders(config, db, this.roles)
    this.webhooks = new Webhooks(
      config.webhooks ?? [],
      logger,
      config.collections.some((c) => c.slug === WEBHOOK_DELIVERIES)
        ? this.webhookQueue()
        : undefined,
    )
    this.mailer = new Mailer(
      // The connection an admin chose (#404), else the config's.
      config.integrations.some((i) => i.email) ? () => this.emailProviders.adapter() : config.email,
      logger,
      config.collections.some((c) => c.slug === EMAIL_DELIVERIES) ? this.emailQueue() : undefined,
      config.collections.some((c) => c.slug === EMAIL_LOG) ? this.emailLogStore() : undefined,
      hasEmail(config) ? (addresses) => this.emailProviders.suppressed(addresses) : undefined,
    )
    this.webhooks.onGiveUp = ({ url, event, error, attempts }) =>
      this.systemEvent('delivery.failed', { kind: 'webhook', url, event, error, attempts })
    this.mailer.onGiveUp = ({ to, error, attempts }) =>
      this.systemEvent('delivery.failed', { kind: 'email', to, error, attempts })
    this.jobs = new TaskQueue(
      db,
      config.tasks,
      logger,
      () => this as unknown as EasyCMS,
      (fn) => this.afterCommit(fn),
      config.taskRetentionDays,
    )
    this.workflows = new Workflows(
      db,
      config.workflows,
      logger,
      () => this as unknown as EasyCMS,
      config.taskRetentionDays ?? DEFAULT_RETENTION_DAYS,
    ) as unknown as WorkflowsOfConfig<C>
    this.outbox = config.collections.some((c) => c.slug === OUTBOX)
      ? new Outbox(
          db,
          logger,
          (entry, done, mark) =>
            this.telemetry
              ? this.telemetry.span(
                  `easy-cms outbox ${entry.event} ${entry.target}`,
                  { 'easy_cms.event': entry.event, 'easy_cms.collection': entry.target },
                  () => this.runOutbox(entry, done, mark),
                )
              : this.runOutbox(entry, done, mark),
          // Kicked by a save, it runs on after the request's span ended: a trace of its own.
          (run) => (this.telemetry ? this.telemetry.detached('easy-cms outbox.run', run) : run()),
        )
      : undefined
    this.realtime = config.collections.some((c) => c.slug === REALTIME_EVENTS)
      ? new Realtime(
          db,
          logger,
          async (subscription, reader, id) => {
            const { docs } = await this.find(subscription.collection as Slug<C>, {
              where: andWhere(subscription.where, { id: { equals: id } }) as Where,
              limit: 1,
              count: false,
              draft: subscription.draft,
              ...(subscription.depth !== undefined ? { depth: subscription.depth } : {}),
              ...(subscription.locale !== undefined ? { locale: subscription.locale } : {}),
              ...(subscription.fallbackLocale !== undefined
                ? { fallbackLocale: subscription.fallbackLocale }
                : {}),
              user: reader.user,
              ...(reader.context ? { context: reader.context } : {}),
              overrideAccess: reader.overrideAccess,
            })
            return (docs[0] as Record<string, unknown> | undefined) ?? null
          },
          async (subscription, reader, doc) => {
            const config = this.collection(subscription.collection)
            const guard: Guard = {
              enforce: !reader.overrideAccess,
              user: reader.user,
              context: reader.context ?? NO_CONTEXT,
            }
            const where = this.whereFor(
              config,
              draftWhere(
                config,
                subscription.draft,
                await this.readWhere(config, guard, subscription.where),
              ),
              subscription.locale ? { locale: subscription.locale } : {},
            )
            return where === undefined || matchesWhere(where, doc) === true
          },
          config.realtime,
          new Set(config.collections.filter((c) => c.realtime === true).map((c) => c.slug)),
        )
      : undefined
    this.rateLimiter = config.rateLimit
      ? new RateLimiter(db, config.secret, logger, config.rateLimit, (task) =>
          this.inBackground(task),
        )
      : undefined
    this.searchIndex = config.search
      ? new SearchIndex(
          config.search,
          config.collections,
          config.localization ? config.localization.locales : [null],
          logger,
          // Each locale's own values: a fallback would index the default locale's text under
          // another locale, where a search finds a document never written in it.
          (collection, id, locale) =>
            this.findById(collection as Slug<C>, id, {
              draft: false,
              depth: 0,
              fallbackLocale: false,
              ...(locale ? { locale } : {}),
            }) as Promise<Record<string, unknown> | null>,
          (collection, locale) => this.publishedPages(collection, locale),
        )
      : undefined
    this.auth = new Auth(this as unknown as EasyCMS)
  }

  /**
   * The user and context of a request, as the REST API works them out: its session cookie or
   * Bearer token, then `onRequest`. For framework routes and server code that act for a visitor;
   * pass both to the Local API with `overrideAccess: false`.
   */
  async forRequest(
    request: Request | Headers,
  ): Promise<{ user: AuthUser | null; context: RequestContext }> {
    const headers = request instanceof Headers ? request : request.headers
    const url = request instanceof Headers ? undefined : new URL(request.url)
    return this.applyOnRequest(headers, url, await this.auth.userFromHeaders(headers))
  }

  /** @internal `onRequest` of the config, for a request whose user is known. */
  async applyOnRequest(
    headers: Headers,
    url: URL | undefined,
    user: AuthUser | null,
  ): Promise<{ user: AuthUser | null; context: RequestContext }> {
    const hooks = this.config.onRequest
    let changed = user
    let context: RequestContext | undefined
    for (const onRequest of typeof hooks === 'function' ? [hooks] : (hooks ?? [])) {
      const result = await onRequest({
        headers,
        url,
        user: changed,
        cms: this as unknown as EasyCMS,
      })
      if (result?.user !== undefined) changed = result.user
      if (result?.context) context = { ...context, ...result.context }
    }
    return {
      // `onRequest` may change the role (e.g. per tenant): membership follows it.
      user: changed && asMember(changed, this.config.auth.members.roles),
      context: context ?? NO_CONTEXT,
    }
  }

  find<S extends Slug<C>, L extends string | undefined = undefined>(
    collection: S,
    options: FindOptions & { readonly locale?: L; readonly cursor: string },
  ): Promise<CursorDocs<Doc<C, S, L>>>
  find<S extends Slug<C>, L extends string | undefined = undefined>(
    collection: S,
    options: FindOptions & { readonly locale?: L; readonly count: false },
  ): Promise<UncountedDocs<Doc<C, S, L>>>
  find<S extends Slug<C>, L extends string | undefined = undefined>(
    collection: S,
    options?: FindOptions & { readonly locale?: L },
  ): Promise<PaginatedDocs<Doc<C, S, L>>>
  async find<S extends Slug<C>, L extends string | undefined = undefined>(
    collection: S,
    options: FindOptions & { readonly locale?: L } = {},
  ): Promise<PaginatedDocs<Doc<C, S, L>> | UncountedDocs<Doc<C, S, L>> | CursorDocs<Doc<C, S, L>>> {
    return this.traced('find', String(collection), async () => {
      const config = this.collection(collection)
      const guard = guardOf(options)
      const limit = options.limit ?? 10
      const page = options.page ?? 1
      if (!Number.isInteger(limit) || limit < 0)
        throw new QueryError('limit must be a non-negative integer')
      if (!Number.isInteger(page) || page < 1)
        throw new QueryError('page must be a positive integer')

      const draft = readsDrafts(guard, options.draft)
      const where = this.whereFor(
        config,
        draftWhere(config, draft, await this.readWhere(config, guard, options.where)),
        options,
      )
      const requested = options.sort === undefined ? ['-createdAt'] : [options.sort].flat()
      await this.checkQueryFields(config, guard, undefined, requested)
      const locale = this.localeOf(options)
      const sort =
        locale === undefined
          ? requested
          : localizeSort(
              config.fields,
              requested,
              locale === ALL_LOCALES ? (this.config.localization?.defaultLocale ?? locale) : locale,
              this.config.localization?.locales ?? [],
            )
      if (options.cursor !== undefined) {
        if (options.page !== undefined) throw new QueryError('Use either cursor or page, not both')
        if (limit === 0) throw new QueryError('A cursor needs a limit above 0')
        if (!this.db.findAfter)
          throw new QueryError('This database adapter has no cursor pagination')
        // The query a cursor was made for: another one would continue from a meaningless place.
        const query = cursorQuery(collection, options.where, requested, locale, draft)
        const after = readCursor(options.cursor, query)
        const result = await this.db.findAfter({ collection, where, sort, limit, after })
        const found = draft ? await this.withDrafts(config, result.docs) : result.docs
        const docs = (await this.output(config, found, guard, { ...options, draft })) as Doc<
          C,
          S,
          L
        >[]
        return {
          docs,
          limit,
          nextCursor: result.hasNextPage && result.next ? writeCursor(result.next, query) : null,
          hasNextPage: result.hasNextPage,
          hasPrevPage: after !== null,
          totalDocs: null,
          totalPages: null,
          page: null,
        }
      }
      const args = { collection, where, sort, limit, page }
      const count = options.count !== false || limit === 0
      const result = count
        ? await this.db.find(args)
        : this.db.findPage
          ? await this.db.findPage(args)
          : { ...(await this.db.find(args)), totalDocs: null, totalPages: null }
      const found = draft ? await this.withDrafts(config, result.docs) : result.docs
      const docs = (await this.output(config, found, guard, { ...options, draft })) as Doc<
        C,
        S,
        L
      >[]
      return { ...result, docs }
    })
  }

  async findById<S extends Slug<C>, L extends string | undefined = undefined>(
    collection: S,
    id: ID,
    options: ReadOptions & { readonly locale?: L } = {},
  ): Promise<Doc<C, S, L> | null> {
    return this.traced('findById', String(collection), async () => {
      const config = this.collection(collection)
      const guard = guardOf(options)
      const parsed = parseId(id)
      if (parsed === undefined) return null
      const draft = readsDrafts(guard, options.draft)
      const where = this.whereFor(
        config,
        draftWhere(config, draft, await this.readWhere(config, guard, undefined)),
        options,
      )
      const doc = where
        ? (
            await this.db.find({
              collection,
              where: andWhere(where, { id: { equals: parsed } }),
              sort: [],
              limit: 1,
              page: 1,
            })
          ).docs[0]
        : await this.db.findById({ collection, id: parsed })
      if (!doc) return null
      const [current] = draft ? await this.withDrafts(config, [doc]) : [doc]
      const [out] = await this.output(config, [current as RawDocument], guard, {
        ...options,
        draft,
      })
      if (out) await this.fillJoins(config, out, guard, { ...options, draft })
      return (out ?? null) as Doc<C, S, L> | null
    })
  }

  /**
   * Fills a document's `join` fields (ADR-0082) at depth ≥ 1: the documents pointing at it, read
   * by `find` as the same caller, so read access (and `totalDocs`) is theirs. Single reads only.
   */
  private async fillJoins(
    config: CollectionConfig,
    doc: RawDocument,
    guard: Guard,
    options: ReadOptions & { readonly locale?: string },
  ): Promise<void> {
    const joins = joinFieldsOf(config)
    if (joins.length === 0) return
    const depth = Math.max(0, Math.min(MAX_DEPTH, Math.trunc(options.depth ?? DEFAULT_DEPTH)))
    if (depth < 1) return
    const read = await this.fieldChecker('read', guard, doc.id as ID, undefined)
    await Promise.all(
      joins.map(async (join) => {
        if (read && !(await read.allows(join))) return
        const empty: JoinValue = { docs: [], hasNextPage: false, totalDocs: 0 }
        const found = await this.find(join.collection as Slug<C>, {
          where: { [join.on]: { equals: doc.id } },
          sort: join.sort ?? JOIN_SORT,
          limit: join.limit ?? JOIN_LIMIT,
          page: 1,
          depth: 0,
          draft: options.draft === true,
          overrideAccess: !guard.enforce,
          ...(guard.user ? { user: guard.user } : {}),
          context: guard.context,
          ...(options.locale ? { locale: options.locale } : {}),
          ...(options.fallbackLocale !== undefined
            ? { fallbackLocale: options.fallbackLocale }
            : {}),
        }).catch((error) => {
          if (error instanceof ForbiddenError || error instanceof UnauthorizedError) return null
          throw error
        })
        const page = found as PaginatedDocs<Data> | null
        const value: JoinValue = page
          ? { docs: page.docs, hasNextPage: page.hasNextPage, totalDocs: page.totalDocs }
          : empty
        ;(doc as Data)[join.name] = value
      }),
    )
  }

  /**
   * The documents matching `where` that the user may read. With `max`, counting stops after
   * `max + 1`: a result above `max` means "more than `max`", without reading every row.
   */
  async count<S extends Slug<C>>(
    collection: S,
    options: { where?: Where; draft?: boolean; locale?: string; max?: number } & AccessOptions = {},
  ): Promise<number> {
    return this.traced('count', String(collection), async () => {
      const config = this.collection(collection)
      const where = this.whereFor(
        config,
        draftWhere(
          config,
          readsDrafts(guardOf(options), options.draft),
          await this.readWhere(config, guardOf(options), options.where),
        ),
        options,
      )
      if (options.max !== undefined && (!Number.isInteger(options.max) || options.max < 0))
        throw new QueryError('max must be a whole number of 0 or more')
      return this.db.count({ collection, where, max: options.max })
    })
  }

  /**
   * The sum or average of a top-level number field over the documents matching `where` that the
   * user may read, computed by the database (ADR-0078). `null` when none has a value.
   *
   * ```ts
   * await cms.aggregate('deals', { sum: 'value', where: { stage: { not_in: ['won', 'lost'] } } })
   * ```
   */
  async aggregate<S extends Slug<C>>(
    collection: S,
    options: ({ sum: string; avg?: undefined } | { avg: string; sum?: undefined }) & {
      where?: Where
      draft?: boolean
      locale?: string
    } & AccessOptions,
  ): Promise<number | null> {
    return this.traced('aggregate', String(collection), async () => {
      const config = this.collection(collection)
      const field = options.sum ?? options.avg
      const fn = options.sum !== undefined ? 'sum' : 'avg'
      if (typeof field !== 'string') throw new QueryError('aggregate: give `sum` or `avg` a field')
      const number = config.fields.find((f) => f.name === field)
      if (number?.type !== 'number' || ('localized' in number && number.localized))
        throw new QueryError(
          `"${field}" of "${String(collection)}" is not a top-level number field`,
        )
      const guard = guardOf(options)
      // Its values count only where the user may read the field.
      await this.checkQueryFields(config, guard, { [field]: { exists: true } })
      const where = this.whereFor(
        config,
        draftWhere(
          config,
          readsDrafts(guard, options.draft),
          await this.readWhere(config, guard, options.where),
        ),
        options,
      )
      if (!this.db.aggregate)
        throw new QueryError('This database adapter has no sums or averages (`aggregate`)')
      return this.db.aggregate({ collection, where, field, fn })
    })
  }

  async create<S extends Slug<C>>(
    collection: S,
    data: Create<C, S>,
    options: DepthOptions = {},
  ): Promise<Doc<C, S>> {
    return this.traced('create', String(collection), async () => {
      const config = this.collection(collection)
      if (config.slug === MEDIA) {
        throw new ValidationError(MEDIA, [
          { field: 'file', message: 'upload files with cms.upload() or POST multipart' },
        ])
      }
      return (await this.createDocument(config, asObject(data, collection), options)) as Doc<C, S>
    })
  }

  /**
   * Stores a file and creates its `media` document (FR-UPL). The type is detected from
   * the contents; images get width/height, and resized copies when `sharp` is installed.
   */
  async upload(
    file: { data: Uint8Array; name: string },
    data: Record<string, unknown> = {},
    options: DepthOptions = {},
  ): Promise<MediaDocument> {
    const config = this.collection(MEDIA)
    const guard = guardOf(options)
    await this.checkUpload(guard, data, folderOf(MEDIA, data))
    const input = await this.uploadInput(guard, data)
    const { maxFileSize, mimeTypes, imageSizes } = this.config.upload
    if (file.data.byteLength > maxFileSize) {
      throw new PayloadTooLargeError(`File is larger than ${maxFileSize} bytes`)
    }
    if (file.data.byteLength === 0)
      throw new ValidationError(MEDIA, [{ field: 'file', message: 'is empty' }])
    const mimeType = sniffMimeType(file.data, file.name)
    if (!mimeType || !mimeAllowed(mimeType, mimeTypes)) {
      throw new ValidationError(MEDIA, [
        {
          field: 'file',
          message: typeRefused(mimeType, mimeTypes),
        },
      ])
    }

    const random = encode(randomBytes(4), 'hex')
    // A file in a private folder goes to the private storage, under a private name.
    const isPrivate = await this.folders.isPrivate(folderOf(MEDIA, data))
    const storage = this.storageFor(isPrivate)
    const filename = withPrivacy(storageKey(file.name, mimeType, random), isPrivate)
    const stored: string[] = []
    try {
      await storage.put(filename, file.data, { contentType: withCharset(mimeType) })
      stored.push(filename)
      const dimensions = imageDimensions(file.data, mimeType)
      const sizes = await this.resizeImage(
        file.data,
        mimeType,
        filename,
        imageSizes,
        stored,
        storage,
      )
      const doc = await this.createDocument(
        config,
        {
          ...input,
          ...(this.folders.enabled ? { private: isPrivate } : {}),
          filename,
          originalName: file.name.slice(0, 255),
          mimeType,
          filesize: file.data.byteLength,
          width: dimensions?.width ?? null,
          height: dimensions?.height ?? null,
          sizes,
        },
        // System fields are set here, not by the caller: skip field-level update access for them.
        { ...options, overrideAccess: true },
        guard,
      )
      return doc as unknown as MediaDocument
    } catch (error) {
      // Don't leave orphaned files behind when the document could not be created.
      for (const key of stored) await storage.delete(key).catch(() => {})
      throw error
    }
  }

  /**
   * Starts an upload straight to the storage, for files too large to send through the server
   * (`POST <api>/media/uploads`): checks who uploads what where, as `upload()` does, and returns
   * a signed ticket and where to send the file. `upload` is `null` when the storage can't take
   * files directly: send it to `upload()` instead. Then `completeUpload(ticket)`.
   */
  async createUpload(
    file: { name: string; size: number; type?: string },
    data: Record<string, unknown> = {},
    options: AccessOptions = {},
  ): Promise<{ ticket: string; upload: DirectUpload | null }> {
    const guard = guardOf(options)
    const folder = folderOf(MEDIA, data)
    await this.checkUpload(guard, data, folder)
    const { maxFileSize, mimeTypes } = this.config.upload
    const size = Number(file.size)
    if (!Number.isInteger(size) || size <= 0)
      throw new ValidationError(MEDIA, [{ field: 'size', message: 'must be the size in bytes' }])
    if (size > maxFileSize)
      throw new PayloadTooLargeError(`File is larger than ${maxFileSize} bytes`)
    // The type the name says (browsers' types vary), checked against the contents once uploaded.
    const name = String(file.name ?? '').slice(0, 255)
    const type = typeFromName(name) ?? file.type ?? ''
    if (!EXTENSIONS[type] || !mimeAllowed(type, mimeTypes))
      throw new ValidationError(MEDIA, [
        {
          field: 'file',
          message: typeRefused(type, mimeTypes),
        },
      ])
    const isPrivate = await this.folders.isPrivate(folder)
    const storage = this.storageFor(isPrivate)
    const key = withPrivacy(storageKey(name, type, encode(randomBytes(4), 'hex')), isPrivate)
    const upload = storage.uploadURL
      ? await storage.uploadURL(key, { contentType: type, size, expiresIn: UPLOAD_URL_SECONDS })
      : null
    const ticket = this.sign('upload', {
      key,
      private: isPrivate,
      name,
      size,
      type,
      user: guard.user?.id ?? null,
      expires: Math.floor(Date.now() / 1000) + UPLOAD_TICKET_SECONDS,
      data: await this.uploadInput(guard, data),
    } satisfies UploadTicket)
    return { ticket, upload }
  }

  /**
   * Finishes an upload made with `createUpload()` (`POST <api>/media/uploads/complete`): checks
   * the file in the storage like any upload (its size, and its type from its contents), then
   * makes its media document. A file that fails is deleted.
   */
  async completeUpload(ticket: string, options: DepthOptions = {}): Promise<MediaDocument> {
    const guard = guardOf(options)
    const t = this.verify<UploadTicket>('upload', ticket)
    if (!t || t.expires < Date.now() / 1000)
      throw new ValidationError(MEDIA, [
        { field: 'ticket', message: 'is not valid or has expired' },
      ])
    if (guard.enforce && String(guard.user?.id ?? null) !== String(t.user)) throw deny(guard.user)
    await this.checkUpload(guard, t.data, folderOf(MEDIA, t.data))
    const input = await this.uploadInput(guard, t.data)
    // Finished already: the file belongs to that document now.
    if ((await this.db.count({ collection: MEDIA, where: { filename: { equals: t.key } } })) > 0)
      throw new ValidationError(MEDIA, [{ field: 'ticket', message: 'was used already' }])
    const storage = this.storageFor(t.private)
    const start = storage.getStart
      ? await storage.getStart(t.key, SNIFF_BYTES)
      : await storage.get(t.key)
    if (!start) throw new ValidationError(MEDIA, [{ field: 'file', message: 'was not uploaded' }])
    const refuse = async (message: string): Promise<never> => {
      await storage.delete(t.key).catch(() => {})
      throw new ValidationError(MEDIA, [{ field: 'file', message }])
    }
    if (start.size !== t.size) await refuse(`is ${start.size} bytes, not the ${t.size} announced`)
    if (start.size > this.config.upload.maxFileSize)
      await refuse(`is larger than ${this.config.upload.maxFileSize} bytes`)
    const mimeType = sniffMimeType(start.body.subarray(0, SNIFF_BYTES), t.name)
    if (mimeType !== t.type)
      await refuse(`contains ${mimeType ?? 'an unknown type'}, not ${t.type}`)
    // The browser chose the type the storage serves it with: it must be the one checked.
    const served = start.contentType?.split(';')[0]?.trim().toLowerCase()
    if (served && served !== t.type) await refuse(`is stored as ${served}, not ${t.type}`)

    const stored: string[] = []
    try {
      // Images: their size, and resized copies, need the whole file.
      let dimensions: { width: number; height: number } | undefined
      let sizes: Record<string, unknown> = {}
      if (t.type.startsWith('image/')) {
        const whole = await storage.get(t.key)
        if (whole) {
          dimensions = imageDimensions(whole.body, t.type)
          sizes = await this.resizeImage(
            whole.body,
            t.type,
            t.key,
            this.config.upload.imageSizes,
            stored,
            storage,
          )
        }
      }
      const doc = await this.createDocument(
        this.collection(MEDIA),
        {
          ...input,
          ...(this.folders.enabled ? { private: t.private } : {}),
          filename: t.key,
          originalName: t.name,
          mimeType: t.type,
          filesize: start.size,
          width: dimensions?.width ?? null,
          height: dimensions?.height ?? null,
          sizes,
        },
        { ...options, overrideAccess: true },
        guard,
      )
      return doc as unknown as MediaDocument
    } catch (error) {
      for (const key of [t.key, ...stored]) await storage.delete(key).catch(() => {})
      throw error
    }
  }

  /**
   * Refuses a caller who may not upload before their file is read into memory. An access function
   * that looks at the document's data is left to `upload()`, which has it. @internal
   */
  async checkMayUpload(options: AccessOptions = {}): Promise<void> {
    const guard = guardOf(options)
    if (!guard.enforce) return
    await this.checkGrant(guard, { collection: MEDIA }, 'create')
    let looked = false
    const look = () => {
      looked = true
      return undefined
    }
    const data = new Proxy({} as Data, {
      get: look,
      has: () => look() !== undefined,
      ownKeys: () => {
        look()
        return []
      },
    })
    const allowed = await Promise.resolve(
      evaluateAccess(this.collection(MEDIA).access?.create, {
        user: guard.user,
        context: guard.context,
        data,
      }),
    ).catch((error: unknown) => {
      if (looked) return true
      throw error
    })
    if (allowed !== true && !looked) throw deny(guard.user)
  }

  /**
   * The caller's values for a new file, without the fields they may not set. The document itself is
   * created with `overrideAccess`, for the fields the server fills.
   */
  private async uploadInput(guard: Guard, data: Data): Promise<Data> {
    return filterInput(
      this.collection(MEDIA).fields,
      data,
      await this.fieldChecker('create', guard, undefined, data),
    )
  }

  /** Who may upload, and into which folder: `upload()` and direct uploads. */
  private async checkUpload(guard: Guard, data: Record<string, unknown>, folder: ID | null) {
    if (!guard.enforce) return
    await this.checkGrant(guard, { collection: MEDIA }, 'create')
    const allowed = await evaluateAccess(this.collection(MEDIA).access?.create, {
      user: guard.user,
      context: guard.context,
      data,
    })
    if (allowed !== true) throw deny(guard.user)
    await this.folders.checkTarget(guard.user, MEDIA, folder)
  }

  /** A value with its HMAC (`secret`), for `purpose` only: `<base64url JSON>.<signature>`. */
  private sign(purpose: string, value: unknown): string {
    const payload = toBase64Url(value)
    return `${payload}.${hmac(this.config.secret, `${purpose}:${payload}`, 'base64url')}`
  }

  /** The value of a token made by `sign`, or `undefined` when it isn't genuine. */
  private verify<T>(purpose: string, token: string): T | undefined {
    const [payload, signature] = String(token).split('.')
    if (!payload || !signature) return undefined
    if (!signedWith(secretsOf(this.config), `${purpose}:${payload}`, signature)) return undefined
    try {
      return fromBase64Url<T>(payload)
    } catch {
      return undefined
    }
  }

  /**
   * Downloads a file from an `http(s)` link and uploads it like `upload()`. Private network
   * addresses are refused unless `upload.fromURL.allowPrivate`. Calls on behalf of a user (the
   * REST API, `overrideAccess: false`) also need `upload.fromURL` and a host in its `allowedHosts`.
   */
  async uploadFromURL(
    url: string,
    data: Record<string, unknown> = {},
    options: DepthOptions = {},
  ): Promise<MediaDocument> {
    const config = this.collection(MEDIA)
    const guard = guardOf(options)
    const fromURL = this.config.upload.fromURL
    // Before downloading anything: who may upload, and whether links are allowed at all.
    if (guard.enforce) {
      await this.checkGrant(guard, { collection: MEDIA }, 'create')
      const allowed = await evaluateAccess(config.access?.create, {
        user: guard.user,
        context: guard.context,
        data,
      })
      if (allowed !== true) throw deny(guard.user)
      if (!fromURL)
        throw new ValidationError(MEDIA, [
          { field: 'url', message: 'uploads from links are off (upload.fromURL)' },
        ])
    }
    let file: { data: Uint8Array; name: string }
    try {
      file = await fetchRemoteFile(url, {
        allowedHosts: guard.enforce ? fromURL?.allowedHosts : undefined,
        allowPrivate: fromURL?.allowPrivate === true,
        maxBytes: this.config.upload.maxFileSize,
        userAgent: 'EasyCMS (+https://github.com/maritonx/easy-cms)',
      })
    } catch (error) {
      if (!(error instanceof RemoteFileError)) throw error
      if (error.status === 413) throw new PayloadTooLargeError(`File ${error.message}`)
      throw new ValidationError(MEDIA, [{ field: 'url', message: error.message }])
    }
    return this.upload(file, data, options)
  }

  /**
   * Creates an API key (needs `apiKeys: true`) and returns it once: only a hash is stored.
   * With access enforced the key belongs to `user`; trusted calls name the owner in `data.user`.
   */
  async createApiKey(
    data: {
      name: string
      permissions?: ApiKeyPermissions
      expiresAt?: string | Date | null
      user?: ID
    },
    options: AccessOptions = {},
  ): Promise<{ key: string; doc: Record<string, unknown> }> {
    if (!this.config.collections.some((c) => c.slug === API_KEYS))
      throw new QueryError('API keys are off: set `apiKeys: true` in the config')
    const config = this.collection(API_KEYS)
    const guard = guardOf(options)
    if (guard.enforce) {
      const allowed = await evaluateAccess(config.access?.create, {
        user: guard.user,
        context: guard.context,
      })
      if (allowed !== true) throw deny(guard.user)
    }
    const owner = guard.enforce ? guard.user?.id : data.user
    if (owner === undefined || owner === null)
      throw new ValidationError(API_KEYS, [{ field: 'user', message: 'is required' }])
    const { key, prefix, hash } = newApiKey()
    const expiresAt = data.expiresAt instanceof Date ? data.expiresAt.toISOString() : data.expiresAt
    const created = await this.createDocument(
      config,
      {
        name: data.name,
        // The context it is created in (e.g. a tenant) stays with the key. Requests can't name
        // one; trusted calls may.
        permissions: {
          ...withoutContext(data.permissions),
          ...(guard.enforce
            ? Object.keys(guard.context).length > 0
              ? { context: guard.context }
              : {}
            : data.permissions?.context
              ? { context: data.permissions.context }
              : {}),
        },
        expiresAt: expiresAt ?? null,
        prefix,
        user: owner,
      },
      { depth: 0 },
      guard,
    )
    // The hash is a hidden field, which input never sets: store it directly.
    const raw = (await this.db.findById({ collection: API_KEYS, id: created.id })) as RawDocument
    const { id: _id, ...rest } = raw
    await this.db.update({ collection: API_KEYS, id: created.id, data: { ...rest, keyHash: hash } })
    return { key, doc: created as Record<string, unknown> }
  }

  /** Public URL of a stored file. */
  mediaURL(key: string): string {
    const base = `${this.config.serverURL?.replace(/\/+$/, '') ?? ''}${this.config.routes.api}`
    // Private files only through the API, which checks who asks.
    if (isPrivateKey(key)) return `${base}/media/private/${encodeURIComponent(key)}`
    const custom = this.storage.url?.(key)
    if (custom) return custom
    return `${base}/media/file/${encodeURIComponent(key)}`
  }

  /**
   * A link to a private file that works without signing in until it expires: `expiresIn` in
   * seconds or as `'30m'`, `'1h'` (the default), `'7d'` (the most). Public files get their usual
   * URL. `size`: one of the file's resized copies. Links stop working when `secret` changes or
   * the file stops being private.
   */
  signedMediaURL(
    doc: { filename?: unknown; private?: unknown; sizes?: unknown },
    options: { expiresIn?: number | string; size?: string } = {},
  ): string {
    const sizes = (doc.sizes ?? {}) as Record<string, { filename?: string }>
    const key = options.size ? sizes[options.size]?.filename : doc.filename
    if (typeof key !== 'string' || !key)
      throw new QueryError(
        options.size ? `The file has no "${options.size}" size` : 'The document is not a file',
      )
    if (!isPrivateKey(key)) return this.mediaURL(key)
    const seconds = durationSeconds(options.expiresIn ?? '1h')
    const expires = Math.floor(Date.now() / 1000) + seconds
    return `${this.mediaURL(key)}?expires=${expires}&signature=${this.mediaSignature(key, expires)}`
  }

  /** Whether a signed link to a private file is genuine and not expired. */
  verifyMediaSignature(key: string, expires: string | null, signature: string | null): boolean {
    const at = Number(expires)
    if (!signature || !Number.isInteger(at) || at < Date.now() / 1000) return false
    return signedWith(secretsOf(this.config), `media:${key}:${at}`, signature)
  }

  private mediaSignature(key: string, expires: number): string {
    return hmac(this.config.secret, `media:${key}:${expires}`, 'base64url')
  }

  /**
   * How many documents use any of these files in a top-level upload field (rich text and fields
   * inside groups, arrays and blocks are not counted). Drafts count too. With
   * `overrideAccess: false`, only documents the user may read.
   */
  async mediaUsage(ids: readonly ID[], options: AccessOptions = {}): Promise<number> {
    if (ids.length === 0) return 0
    let count = 0
    for (const config of this.config.collections) {
      if (INTERNAL_COLLECTIONS.has(config.slug)) continue
      for (const field of config.fields) {
        if (field.type !== 'upload') continue
        count += await this.count(config.slug as Slug<C>, {
          ...options,
          where: { [field.name]: { in: [...ids] } },
          draft: true,
        }).catch((error: unknown) => {
          // Collections the user may not read count nothing.
          if (error instanceof ForbiddenError || error instanceof UnauthorizedError) return 0
          throw error
        })
      }
    }
    return count
  }

  /** The storage for public files, or for private ones. */
  storageFor(isPrivate: boolean): StorageAdapter {
    if (!isPrivate) return this.storage
    if (!this.privateStorage)
      throw new EasyCMSError(
        'Private folders need upload.privateStorage: the storage has public URLs, so private files must be kept elsewhere',
        500,
      )
    return this.privateStorage
  }

  /**
   * Copies a file and its resized copies to the other storage under their new names (`.private`
   * added or removed). Returns the fields to save, `cleanUp` to delete the old copies once the
   * document points to the new ones, and `undo` to delete the new ones when it isn't saved.
   */
  private async relocate(doc: RawDocument, toPrivate: boolean) {
    const from = this.storageFor(doc.private === true)
    const to = this.storageFor(toPrivate)
    const contentType = String(doc.mimeType ?? 'application/octet-stream')
    const filename = withPrivacy(String(doc.filename), toPrivate)
    const old = [String(doc.filename)]
    const copies: string[] = []
    const copy = async (source: string, target: string) => {
      const file = await from.get(source)
      // A copy that is gone already has nothing to move.
      if (!file) return
      await to.put(target, file.body, { contentType: withCharset(contentType) })
      copies.push(target)
    }
    await copy(String(doc.filename), filename)
    const sizes: Record<string, Record<string, unknown>> = {}
    for (const [name, size] of Object.entries(
      (doc.sizes ?? {}) as Record<string, Record<string, unknown>>,
    )) {
      const key = sizeKey(filename, name)
      await copy(String(size.filename), key)
      old.push(String(size.filename))
      sizes[name] = { ...size, filename: key }
    }
    return {
      patch: { filename, sizes, private: toPrivate },
      cleanUp: async () => {
        for (const key of old) await from.delete(key).catch(() => {})
      },
      undo: async () => {
        for (const key of copies) await to.delete(key).catch(() => {})
      },
    }
  }

  /** A folder's name, parent and permissions; private only with somewhere private to keep files. */
  private async validateFolder(data: Data, self: ID | undefined): Promise<void> {
    await this.folders.validate(data, self)
    if (data.private === true && !this.privateStorage)
      throw new ValidationError(MEDIA_FOLDERS, [
        {
          field: 'private',
          message:
            'needs upload.privateStorage: the storage gives files public URLs, so private files must be kept elsewhere',
        },
      ])
  }

  /**
   * Refuses a change that would move more than 200 files between storages in one request: they
   * are copied one by one, which could outlast a serverless function.
   */
  private async checkMoveLimit(folders: readonly { id: ID; private: boolean }[]): Promise<void> {
    let count = 0
    for (const f of folders)
      count += await this.db.count({
        collection: MEDIA,
        where: andWhere(
          { folder: { equals: f.id } },
          f.private ? PUBLIC_FILES : { private: { equals: true } },
        ),
      })
    if (count > MAX_FILES_TO_MOVE)
      throw new ValidationError(MEDIA_FOLDERS, [
        {
          field: 'private',
          message: `${count} files would move between public and private storage; move at most ${MAX_FILES_TO_MOVE} at a time (folder by folder)`,
        },
      ])
  }

  /** After a folder became private or public (or moved): its files follow, in every subfolder. */
  private async settlePrivacy(folder: ID): Promise<void> {
    for (const f of await this.folders.subtree(folder))
      await this.settleFiles({ folder: { equals: f.id } }, f.private)
  }

  /** Files at the top level are public. */
  private async settleTopLevel(): Promise<void> {
    await this.settleFiles({ folder: { exists: false } }, false)
  }

  private async settleFiles(where: Where, isPrivate: boolean): Promise<void> {
    const found = await this.db.find({
      collection: MEDIA,
      where: andWhere(where, isPrivate ? PUBLIC_FILES : { private: { equals: true } }),
      sort: [],
      limit: 0,
      page: 1,
    })
    for (const doc of found.docs) {
      const moved = await this.relocate(doc, isPrivate)
      const { id, ...rest } = doc
      await this.db.update({ collection: MEDIA, id, data: { ...rest, ...moved.patch } })
      await moved.cleanUp()
    }
  }

  update<S extends Slug<C>>(
    collection: S,
    id: ID,
    data: Update<C, S>,
    options: UpdateOptions & { where: Where },
  ): Promise<Doc<C, S> | null>
  update<S extends Slug<C>>(
    collection: S,
    id: ID,
    data: Update<C, S>,
    options?: UpdateOptions & { where?: undefined },
  ): Promise<Doc<C, S>>
  async update<S extends Slug<C>>(
    collection: S,
    id: ID,
    data: Update<C, S>,
    options: UpdateOptions = {},
  ): Promise<Doc<C, S> | null> {
    return this.traced('update', String(collection), async () => {
      return (await this.updateDocument(
        collection,
        id,
        asObject(data, collection),
        options,
      )) as Doc<C, S> | null
    })
  }

  /**
   * Adds `by` (negative to take away) to a top-level number field in one database statement, so
   * concurrent calls never lose a change, e.g. stock or a counter. Skips hooks, validation, access
   * and versions. Returns the new value, or `null` when `min` / `max` would be passed; throws
   * `NotFoundError` when there is no such document.
   */
  async increment<S extends Slug<C>>(
    collection: S,
    id: ID,
    field: string,
    by: number,
    options: IncrementOptions = {},
  ): Promise<number | null> {
    this.collection(collection)
    const parsed = parseId(id)
    if (parsed === undefined) throw new NotFoundError(collection, id)
    const value = await this.db.increment({ collection, id: parsed, field, by, ...options })
    // `null`: out of bounds, or no document; only the bounds are an answer.
    if (value === null && !(await this.db.findById({ collection, id: parsed })))
      throw new NotFoundError(collection, id)
    return value
  }

  /**
   * Takes a document off the site: its status becomes `draft`. With versions and drafts, a plain
   * `update` with `status: 'draft'` only saves a draft and leaves the published document live;
   * this is how to unpublish it.
   */
  async unpublish<S extends Slug<C>>(
    collection: S,
    id: ID,
    options: DepthOptions = {},
  ): Promise<Doc<C, S>> {
    const config = this.collection(collection)
    if (!config.drafts) throw new QueryError(`"${collection}" has no drafts`)
    return (await this.updateDocument(
      collection,
      id,
      { status: 'draft' },
      options,
      'unpublish',
    )) as Doc<C, S>
  }

  /** Throws away the unpublished draft of a published document, going back to what is live. */
  async discardDraft<S extends Slug<C>>(
    collection: S,
    id: ID,
    options: DepthOptions = {},
  ): Promise<Doc<C, S>> {
    const config = this.collection(collection)
    const guard = guardOf(options)
    const parsed = parseId(id)
    const existing =
      parsed === undefined ? null : await this.db.findById({ collection, id: parsed })
    if (!existing || parsed === undefined) throw new NotFoundError(collection, id)
    await this.checkDocumentAccess(config, 'update', guard, parsed, undefined)
    const [current] = await this.withDrafts(config, [existing])
    if (current !== existing) {
      // The published document becomes the latest version again; the draft stays in history.
      await this.saveVersion(config, collectionParent(collection), parsed, existing, guard)
    }
    const [out] = await this.output(config, [existing], guard, { ...options, draft: true })
    return out as Doc<C, S>
  }

  /** Saved versions of a document, newest first. Needs update access to the document. */
  async findVersions<S extends Slug<C>>(
    collection: S,
    id: ID,
    options: AccessOptions & { limit?: number; page?: number } = {},
  ): Promise<PaginatedDocs<VersionSummary>> {
    const { config, parsed } = await this.versionTarget(collection, id, options)
    return this.versions.list(
      collectionParent(config.slug),
      parsed,
      options.limit ?? 20,
      options.page ?? 1,
    )
  }

  /** One saved version with the document as it was then. */
  async findVersion<S extends Slug<C>>(
    collection: S,
    id: ID,
    versionId: ID,
    options: DepthOptions = {},
  ): Promise<Version<Doc<C, S>> | null> {
    const { config, parsed, existing } = await this.versionTarget(collection, id, options)
    const version = await this.versions.get(collectionParent(config.slug), parsed, versionId)
    if (!version) return null
    const doc = {
      ...version.data,
      id: parsed,
      createdAt: existing.createdAt,
      updatedAt: version.createdAt,
    }
    const [out] = await this.output(config, [doc as RawDocument], guardOf(options), {
      ...options,
      draft: true,
    })
    return { ...version, data: out as Doc<C, S> }
  }

  /**
   * Makes an old version the current content, as a new version. With drafts it is restored as
   * a draft (publish it to put it live); access, hooks and validation run as for `update`.
   */
  async restoreVersion<S extends Slug<C>>(
    collection: S,
    id: ID,
    versionId: ID,
    options: DepthOptions = {},
  ): Promise<Doc<C, S>> {
    const { config, parsed } = await this.versionTarget(collection, id, options)
    const version = await this.versions.get(collectionParent(config.slug), parsed, versionId)
    if (!version) throw new NotFoundError(`${collection} version`, versionId)
    const { status: _status, ...data } = version.data
    return (await this.updateDocument(
      collection,
      parsed,
      config.drafts ? { ...data, status: 'draft' } : data,
      options,
      'restore',
    )) as Doc<C, S>
  }

  /**
   * Live preview: the document as it would be read if `data` were saved on top of its current
   * state (or as a new document when `id` is `null`), with relationships populated and
   * `afterRead` hooks applied. Nothing is written. Also returns the page URL from `preview`.
   */
  async preview<S extends Slug<C>>(
    collection: S,
    id: ID | null,
    data: Record<string, unknown>,
    options: DepthOptions = {},
  ): Promise<LivePreview<Doc<C, S>>> {
    const config = this.collection(collection)
    const guard = guardOf(options)
    const raw = asObject(data, collection)
    let base: RawDocument | undefined
    let parsed: ID | undefined
    if (id === null) {
      if (guard.enforce) {
        await this.checkGrant(guard, { collection }, 'create')
        const allowed = await evaluateAccess(config.access?.create, {
          user: guard.user,
          context: guard.context,
          data: raw,
        })
        if (allowed !== true) throw deny(guard.user)
      }
    } else {
      parsed = parseId(id)
      const existing =
        parsed === undefined ? null : await this.db.findById({ collection, id: parsed })
      if (!existing || parsed === undefined) throw new NotFoundError(collection, id)
      await this.checkDocumentAccess(config, 'update', guard, parsed, raw)
      ;[base] = await this.withDrafts(config, [existing])
    }
    const { input } = splitPassword(config, raw)
    const filtered = await filterInput(
      config.fields,
      input,
      await this.fieldChecker('update', guard, parsed, input),
    )
    const localized = this.toMaps(config, filtered, base ?? {}, options)
    const merged = base
      ? mergeForUpdate(config.fields, base, localized)
      : applyDefaults(config.fields, localized, this.config.localization)
    if (config.drafts) merged.status = filtered.status ?? base?.status ?? 'draft'
    const doc = await this.previewDoc(
      config,
      await this.computeFields(
        config,
        generateSlugs(config.fields, merged, this.config.localization),
        'stored',
        guard,
        base,
      ),
      {
        id: parsed ?? 0,
        createdAt: base?.createdAt ?? new Date().toISOString(),
      },
      options,
    )
    const [out] = await this.output(config, [doc], guard, { ...options, draft: true })
    return { doc: out as Doc<C, S>, url: this.previewURL(config, out as RawDocument, options) }
  }

  /**
   * Moves a document of a collection with `stateMachine` (ADR-0076) to another state: checks
   * that its state is one the transition starts from, `access` (with a `user`, unless
   * `overrideAccess`), `requires` and `guard`, runs `before`, then writes the new state only if
   * the stored one is still the same (compare and set: of two concurrent calls one wins, the
   * other gets a 409), with a row of its history, in one transaction. `effect` runs after it
   * commits, and is retried until it succeeds. Returns the document.
   */
  async transition<S extends Slug<C>>(
    collection: S,
    id: ID,
    name: TransitionName<C, S>,
    options: TransitionOptions = {},
  ): Promise<Doc<C, S>> {
    const config = this.collection(collection)
    const machine = config.stateMachine
    if (!machine) throw new QueryError(`"${collection}" has no stateMachine`)
    const transition = Object.hasOwn(machine.transitions, name)
      ? machine.transitions[name as string]
      : undefined
    if (!transition) throw new EasyCMSError(`"${collection}" has no transition "${name}"`, 404)
    const parsed = parseId(id)
    if (parsed === undefined) throw new NotFoundError(collection, id)
    const field = stateFieldOf(machine)
    const user = options.user ?? null
    const enforce = options.overrideAccess === undefined ? user !== null : !options.overrideAccess
    const context = options.context ?? NO_CONTEXT
    const cms = this as unknown as EasyCMS
    const guard: Guard = { enforce, user, context }
    if (enforce) {
      // The transition's own `access` says who may make it, on documents they may read: another
      // tenant's stays out of reach. An API key needs `update` too: it only narrows its user.
      if (!keyAllows(user, { collection }, 'update'))
        throw new ForbiddenError(`This API key may not update "${collection}"`)
      await this.checkVisible(config, parsed, guard)
    }
    const input = await this.transitionInput(collection, transition, options.input)
    const write = async () => {
      const doc = (await this.findById(collection, parsed, {
        depth: 0,
        draft: true,
        overrideAccess: true,
      })) as (Data & { id: ID }) | null
      if (!doc) throw new NotFoundError(collection, id)
      const from = doc[field] ?? machine.initial
      if (typeof from !== 'string' || !fromStates(transition).includes(from))
        throw new EasyCMSError(
          `"${name}" doesn't start from "${String(from)}" (it starts from ${fromStates(transition).join(', ')})`,
          409,
        )
      const args = { doc, user, input, cms, collection }
      if (enforce) {
        const allowed = transition.access
          ? await transition.access(args)
          : (await this.documentPermissions(collection, parsed, user, context)).update
        if (!allowed) throw deny(user)
      }
      const blocked = await transitionBlocked(transition, args)
      if (blocked) throw new ActionError(blocked)
      const extra = (await transition.before?.(args)) ?? {}
      const updated = await this.update(
        collection,
        parsed,
        { ...extra, [field]: transition.to } as never,
        {
          // Saved before the state machine was added: no state yet, which counts as `initial`.
          where:
            from === machine.initial
              ? { or: [{ [field]: { equals: from } }, { [field]: { exists: false } }] }
              : { [field]: { equals: from } },
          overrideAccess: true,
          live: true,
          ...(user ? { user } : {}),
          context,
        },
      )
      if (!updated)
        throw new EasyCMSError('Its state changed meanwhile: reload it and try again', 409)
      const row = await this.db.create({
        collection: STATE_TRANSITIONS,
        data: {
          collection,
          docId: String(parsed),
          transition: name,
          from,
          to: transition.to,
          user: user ? String(user.id) : null,
          userName: user ? ((user as { name?: string }).name ?? user.email) : null,
          input: Object.keys(input).length ? JSON.stringify(input) : null,
          effect: transition.effect ? 'pending' : 'none',
          attempts: 0,
          nextAttemptAt: transition.effect ? new Date().toISOString() : null,
          error: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      })
      return { updated, row }
    }
    const { updated, row } = this.db.transaction ? await this.transaction(write) : await write()
    if (transition.effect) await this.runEffect(row, new Date(), user)
    if (!enforce) return updated as Doc<C, S>
    // The document as its caller reads it. In its new state it may be out of their sight.
    const seen = await this.findById(collection, parsed, {
      user,
      context,
      overrideAccess: false,
      draft: true,
    }).catch((error: unknown) => {
      if (error instanceof ForbiddenError || error instanceof UnauthorizedError) return null
      throw error
    })
    return (seen ?? { id: parsed, [field]: transition.to }) as Doc<C, S>
  }

  /** Throws `NotFoundError` for a document the caller may not read, as for one that isn't there. */
  private async checkVisible(config: CollectionConfig, id: ID, guard: Guard): Promise<void> {
    const where = await this.readWhere(config, guard, undefined)
    const found = await this.db.count({
      collection: config.slug,
      where: this.whereFor(
        config,
        andWhere(draftWhere(config, readsDrafts(guard, true), where), { id: { equals: id } }),
        {},
      ) as Where,
    })
    if (found === 0) throw new NotFoundError(config.slug, id)
  }

  /**
   * The state history of a document of a collection with `stateMachine`, newest first (up to
   * `limit`, default 100). Needs the access to read the document; who made each transition and
   * what they typed is for staff.
   */
  async transitionHistory<S extends Slug<C>>(
    collection: S,
    id: ID,
    options: AccessOptions & { limit?: number } = {},
  ): Promise<StateTransitionRecord[]> {
    const config = this.collection(collection)
    if (!config.stateMachine) throw new QueryError(`"${collection}" has no stateMachine`)
    const { limit, ...access } = options
    const guard = guardOf(access)
    const people = !guard.enforce || (guard.user !== null && guard.user.member !== true)
    const doc = await this.findById(collection, id, { ...access, depth: 0, draft: true })
    if (!doc) throw new NotFoundError(collection, id)
    const found = await this.db.find({
      collection: STATE_TRANSITIONS,
      where: { and: [{ collection: { equals: collection } }, { docId: { equals: String(id) } }] },
      sort: ['-id'],
      limit: Math.max(1, Math.min(500, Math.trunc(limit ?? 100))),
      page: 1,
    })
    return found.docs.map((row) => ({
      id: row.id,
      collection: String(row.collection),
      docId: String(row.docId),
      transition: String(row.transition),
      from: String(row.from),
      to: String(row.to),
      user: people ? ((row.user as string | null) ?? null) : null,
      userName: people ? ((row.userName as string | null) ?? null) : null,
      input: people && typeof row.input === 'string' ? (JSON.parse(row.input) as Data) : null,
      createdAt: String(row.createdAt),
    }))
  }

  /** The fields a document's state locks (ADR-0076), for its edit page: none, some, or all. */
  async lockedFields(collection: string, id: ID): Promise<true | readonly string[]> {
    const config = this.collection(collection)
    if (!config.stateMachine) return []
    const parsed = parseId(id)
    const doc = parsed === undefined ? null : await this.db.findById({ collection, id: parsed })
    const state = doc?.[stateFieldOf(config.stateMachine)] ?? config.stateMachine.initial
    return doc ? lockedIn(config.stateMachine, state) : []
  }

  private async transitionInput(
    collection: string,
    transition: TransitionConfig,
    input: unknown,
  ): Promise<Data> {
    if (!transition.fields?.length) return {}
    const raw =
      typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Data) : {}
    const { data, errors } = await validateFields(transition.fields, raw, {
      operation: 'create',
      root: raw,
    })
    if (errors.length > 0) throw new ValidationError(collection, errors)
    return data
  }

  /**
   * Runs the `effect` of one transition from its history row, claimed by compare and set so one
   * process runs it; a failure is retried later (1m, 5m, 30m, 2h, 12h), then marked failed.
   */
  private async runEffect(row: RawDocument, now: Date, knownUser?: AuthUser | null) {
    const config = this.config.collections.find((c) => c.slug === row.collection)
    const transition = config?.stateMachine?.transitions[String(row.transition)]
    const attempts = Number(row.attempts ?? 0)
    const claimed = await this.db.update({
      collection: STATE_TRANSITIONS,
      id: row.id,
      data: {
        ...row,
        effect: 'running',
        nextAttemptAt: new Date(now.getTime() + EFFECT_LEASE).toISOString(),
        updatedAt: now.toISOString(),
      },
      where: {
        and: [{ effect: { in: ['pending', 'running'] } }, { attempts: { equals: attempts } }],
      },
    })
    if (!claimed) return 'skipped' as const
    const finish = (data: Data) =>
      this.db.update({
        collection: STATE_TRANSITIONS,
        id: row.id,
        data: { ...claimed, ...data, updatedAt: new Date().toISOString() },
      })
    try {
      if (!config || !transition?.effect) throw new Error('its transition is gone from the config')
      const doc = (await this.findById(config.slug as Slug<C>, row.docId as ID, {
        depth: 0,
        draft: true,
        overrideAccess: true,
      })) as (Data & { id: ID }) | null
      if (!doc) {
        await finish({ effect: 'done', error: 'the document was deleted' })
        return 'done' as const
      }
      const user =
        knownUser !== undefined ? knownUser : await this.userOf(row.user as string | null)
      await transition.effect({
        doc,
        user,
        input: typeof row.input === 'string' ? (JSON.parse(row.input) as Data) : {},
        cms: this as unknown as EasyCMS,
        collection: config.slug,
        previousState: String(row.from),
        state: String(row.to),
      })
      await finish({ effect: 'done', attempts: attempts + 1, error: null, nextAttemptAt: null })
      return 'done' as const
    } catch (error) {
      const message = errorText(error, 1000)
      this.logger.error(
        `Effect of ${String(row.collection)}.${String(row.transition)} on ${String(row.docId)}: ${message}`,
        { error },
      )
      const delay = EFFECT_DELAYS[attempts]
      await finish({
        effect: delay === undefined ? 'failed' : 'pending',
        attempts: attempts + 1,
        error: message,
        nextAttemptAt: delay === undefined ? null : new Date(now.getTime() + delay).toISOString(),
      })
      return 'failed' as const
    }
  }

  /** The user who made a transition, as `effect` gets it on a retry. */
  private async userOf(id: string | null): Promise<AuthUser | null> {
    const parsed = id === null ? undefined : parseId(id)
    if (parsed === undefined) return null
    const doc = await this.db.findById({ collection: USERS, id: parsed })
    if (!doc) return null
    const { passwordHash: _, ...user } = doc
    return user as unknown as AuthUser
  }

  /** Effects of transitions due to run again (`runJobs`). */
  private async retryEffects(now: Date): Promise<{ ran: number; failed: number }> {
    if (!this.config.collections.some((c) => c.slug === STATE_TRANSITIONS))
      return { ran: 0, failed: 0 }
    const due = await this.db.find({
      collection: STATE_TRANSITIONS,
      where: {
        and: [
          { effect: { in: ['pending', 'running'] } },
          { nextAttemptAt: { lte: now.toISOString() } },
        ],
      },
      sort: ['nextAttemptAt'],
      limit: 50,
      page: 1,
    })
    let ran = 0
    let failed = 0
    for (const row of due.docs) {
      const result = await this.runEffect(row, now)
      if (result === 'done') ran++
      else if (result === 'failed') failed++
    }
    return { ran, failed }
  }

  /**
   * A save of a document with a state machine: the state changes only through a transition and
   * the fields its state locks don't change (unless `overrideAccess`), and a draft doesn't hold
   * the state: the live document's stays.
   */
  private guardState(
    config: CollectionConfig,
    machine: StateMachineConfig,
    guard: Guard,
    existing: Data,
    current: Data,
    input: Data,
    merged: Data,
  ) {
    const field = stateFieldOf(machine)
    if (guard.enforce) {
      if (Object.hasOwn(input, field) && !sameValue(input[field], existing[field]))
        throw new ValidationError(config.slug, [
          { field, message: 'changes only through a transition' },
        ])
      const state = existing[field] ?? machine.initial
      const lock = lockedIn(machine, state)
      const names =
        lock === true
          ? config.fields.map((f) => f.name).filter((n) => n !== field && n !== 'status')
          : lock
      const changed = names.filter(
        (n) => Object.hasOwn(input, n) && !sameValue(merged[n], current[n]),
      )
      if (changed.length > 0)
        throw new ValidationError(
          config.slug,
          changed.map((n) => ({ field: n, message: `can't change while "${String(state)}"` })),
        )
    }
    if (guard.enforce || !Object.hasOwn(input, field))
      merged[field] = existing[field] ?? machine.initial
  }

  /**
   * Computed fields (ADR-0075): the document as it would be read if `data` were saved on top of
   * its current state (or as a new document when `id` is `null`), with every computed value
   * worked out. Nothing is written. Needs the access to update (or create) it. The admin calls
   * it while an editor types, so totals update before saving.
   */
  async compute<S extends Slug<C>>(
    collection: S,
    id: ID | null,
    data: Record<string, unknown>,
    options: AccessOptions & { locale?: string } = {},
  ): Promise<Doc<C, S>> {
    return (await this.preview(collection, id, data, { ...options, depth: 0 })).doc
  }

  /**
   * Works out the `stored` computed fields (ADR-0075) of every document of a collection again
   * and writes those that changed, in batches by id: after adding a stored field or changing its
   * formula. No access rules, hooks, versions or webhooks, and `updatedAt` stays: the content
   * didn't change. A document saved meanwhile is left alone (its save worked the values out).
   * Pass `after` (the `last` of an earlier run) to carry on where it stopped. Pending drafts get
   * their values when next saved.
   */
  async recompute(
    collection: Slug<C>,
    options: {
      after?: ID
      batch?: number
      onBatch?: (progress: { scanned: number; updated: number; last: ID }) => void
    } = {},
  ): Promise<{ scanned: number; updated: number; last: ID | null }> {
    const config = this.collection(collection)
    if (!hasComputed(config.fields)) throw new QueryError(`"${collection}" has no computed fields`)
    const batch = Math.max(1, Math.min(1000, Math.trunc(options.batch ?? 100)))
    const guard = { user: null }
    let last: ID | null = options.after ?? null
    let scanned = 0
    let updated = 0
    for (;;) {
      const page = await this.db.find({
        collection,
        where: last === null ? undefined : { id: { gt: last } },
        sort: ['id'],
        limit: batch,
        page: 1,
      })
      if (page.docs.length === 0) break
      for (const doc of page.docs) {
        scanned++
        const { id, createdAt, updatedAt, ...data } = doc
        const next = await this.computeFields(config, data, 'stored', guard, doc)
        if (JSON.stringify(next) !== JSON.stringify(data)) {
          const written = await this.db.update({
            collection,
            id,
            data: { ...next, createdAt, updatedAt },
            where: { updatedAt: { equals: updatedAt as string } },
          })
          if (written) updated++
        }
        last = id
      }
      options.onBatch?.({ scanned, updated, last: last as ID })
      if (page.docs.length < batch) break
    }
    return { scanned, updated, last }
  }

  /** Computed fields of a global: see `compute`. */
  async computeGlobal<S extends GSlug<C>>(
    slug: S,
    data: Record<string, unknown>,
    options: AccessOptions & { locale?: string } = {},
  ): Promise<GDoc<C, S>> {
    return (await this.previewGlobal(slug, data, { ...options, depth: 0 })).doc
  }

  /**
   * A token that lets a page read one document's current draft for a while (default one hour),
   * without a login: `GET /api/cms/:collection/:id?preview=<token>`. The admin adds one to the
   * preview URL as `easy-cms-preview`, for sites on another origin. With `user`, the page reads
   * it with that user's access (fields they can't read are left out; a deactivated user's token
   * stops working); without, with full access.
   */
  createPreviewToken(
    target: { collection: string; id: ID } | { global: string },
    options: { expiresIn?: number; user?: AuthUser | null } = {},
  ): string {
    const seconds = options.expiresIn ?? 60 * 60
    const normalized =
      'global' in target ? target : { collection: target.collection, id: String(target.id) }
    const user = options.user ? String(options.user.id) : undefined
    const key = (options.user?.apiKey as { id: ID } | undefined)?.id
    return signPreviewToken(
      this.config.secret,
      normalized,
      Date.now() + seconds * 1000,
      user,
      key === undefined ? undefined : String(key),
    )
  }

  /** What a preview token opens, or `null` when it is invalid or expired. */
  verifyPreviewToken(token: string | null | undefined) {
    return token ? verifyPreviewToken(secretsOf(this.config), token) : null
  }

  /** Live preview of a global. See `preview`. */
  async previewGlobal<S extends GSlug<C>>(
    slug: S,
    data: Record<string, unknown>,
    options: DepthOptions = {},
  ): Promise<LivePreview<GDoc<C, S>>> {
    const config = this.global(slug)
    const guard = guardOf(options)
    await this.checkGlobalAccess(config, 'update', guard)
    const raw = asObject(data, slug)
    const input = await filterInput(
      config.fields,
      raw,
      await this.fieldChecker('update', guard, undefined, raw),
    )
    const key = this.globalKey(config, guard)
    const saved = (key ? await this.db.findGlobal({ slug: key }) : null) ?? {}
    const current = await this.globalDraft(config, saved, key)
    const merged = generateSlugs(
      config.fields,
      applyDefaults(
        config.fields,
        mergeForUpdate(config.fields, current, this.toMaps(config, input, current, options)),
        this.config.localization,
      ),
      this.config.localization,
    )
    if (config.drafts) merged.status = input.status ?? current.status ?? 'draft'
    const doc = await this.previewDoc(
      config,
      await this.computeFields(config, merged, 'stored', guard, current),
      { id: 0 },
      options,
    )
    const [out] = await this.output(config, [doc], guard, { ...options, draft: true })
    const { id: _id, ...global } = out as RawDocument
    return { doc: global as GDoc<C, S>, url: this.previewURL(config, global, options) }
  }

  /** Coerces preview input like a save would, keeping values that would fail validation. */
  private async previewDoc(
    config: CollectionConfig | GlobalConfig,
    data: Data,
    system: { id: ID; createdAt?: unknown },
    options: { locale?: string } = {},
  ): Promise<RawDocument> {
    const locale = this.localeOf(options)
    const { data: clean } = await validateFields(config.fields, data, {
      operation: 'update',
      root: data,
      skipRequired: true,
      localization: this.config.localization,
      ...(locale !== undefined && locale !== ALL_LOCALES ? { locale } : {}),
    })
    return {
      ...data,
      ...clean,
      ...(config.drafts ? { status: data.status } : {}),
      ...system,
      updatedAt: new Date().toISOString(),
    } as RawDocument
  }

  private previewURL(
    config: CollectionConfig | GlobalConfig,
    doc: Data,
    options: { locale?: string },
  ): string | null {
    if (!config.preview) return null
    const content = this.localeOf(options)
    const locale = content && content !== ALL_LOCALES ? content : this.config.admin.locale
    try {
      return config.preview({ doc, locale }) ?? null
    } catch (error) {
      this.logger.error(`preview URL of "${config.slug}" failed: ${errorText(error)}`, {
        error,
      })
      return null
    }
  }

  private async versionTarget(collection: string, id: ID, options: AccessOptions) {
    const config = this.collection(collection)
    if (!versionLimit(config)) throw new QueryError(`"${collection}" has no versions`)
    const parsed = parseId(id)
    const existing =
      parsed === undefined ? null : await this.db.findById({ collection, id: parsed })
    if (!existing || parsed === undefined) throw new NotFoundError(collection, id)
    // History holds unpublished content: only people who may edit the document can see it.
    await this.checkDocumentAccess(config, 'update', guardOf(options), parsed, undefined)
    return { config, parsed, existing }
  }

  private async updateDocument(
    collection: string,
    id: ID,
    raw: Data,
    options: UpdateOptions,
    mode: 'save' | 'unpublish' | 'restore' = 'save',
  ): Promise<RawDocument | null> {
    const config = this.collection(collection)
    const guard = guardOf(options)
    const parsed = parseId(id)
    const existing =
      parsed === undefined ? null : await this.db.findById({ collection, id: parsed })
    if (!existing || parsed === undefined) throw new NotFoundError(collection, id)
    const asked = raw
    const rule = await this.checkDocumentAccess(config, 'update', guard, parsed, raw)
    if (guard.enforce && inFolders(this.config, collection)) {
      const key = collection === MEDIA ? 'folder' : 'parent'
      if (Object.hasOwn(raw, key) && String(raw[key] ?? null) !== String(existing[key] ?? null))
        await this.folders.checkTarget(guard.user, collection, folderOf(collection, raw))
    }
    if (config.drafts && (mode === 'unpublish' || raw.status === 'published'))
      await this.checkDocumentGrant(guard, collection, 'publish', parsed)
    // With separate drafts, edits apply to the pending draft when there is one.
    const [drafted] = (await this.withDrafts(config, [existing])) as [RawDocument]
    const live = options.live === true && mode === 'save'
    const current = live ? existing : drafted
    // The drafts' status; without drafts, `status` may be a field of its own (a state machine's).
    if (live && config.drafts && Object.hasOwn(raw, 'status')) {
      const { status: _status, ...rest } = raw
      raw = rest
    }

    const { input, password } = splitPassword(config, raw)
    const own =
      config.slug === USERS
        ? await this.checkOwnCredentials(guard, existing, raw, password)
        : undefined
    if (password !== undefined) await this.auth.checkBreached(password)
    const filtered = await filterInput(
      config.fields,
      input,
      await this.fieldChecker('update', guard, parsed, input),
    )
    // Versions hold every locale, so a restore writes the maps as they are.
    const localized =
      mode === 'restore' ? filtered : this.toMaps(config, filtered, current, options)
    let merged = mergeForUpdate(config.fields, current, localized)
    if (config.drafts)
      merged.status = Object.hasOwn(filtered, 'status') ? filtered.status : current.status
    if (config.stateMachine)
      this.guardState(config, config.stateMachine, guard, existing, current, filtered, merged)
    const base = this.hookArgs(config, guard)
    merged = await this.transform(
      config.hooks?.beforeValidate,
      'data',
      { ...base, operation: 'update', previousDoc: current },
      merged,
    )
    let prepared = await this.prepare(
      config,
      await this.computeFields(
        config,
        generateSlugs(config.fields, merged, this.config.localization),
        'stored',
        guard,
        current,
      ),
      'update',
      parsed,
      // Upkeep isn't publishing: what is empty already may stay so, whoever has to fill it in.
      live ? { ...options, previous: current } : options,
      guard,
    )
    prepared = await this.transform(
      config.hooks?.beforeChange,
      'data',
      { ...base, operation: 'update', previousDoc: current },
      prepared,
    )
    const now = new Date().toISOString()

    // A draft of a published document: keep it as a version, leave the live document alone.
    if (
      mode !== 'unpublish' &&
      this.separateDrafts(config) &&
      existing.status === 'published' &&
      prepared.status === 'draft'
    ) {
      if (password !== undefined) {
        throw new ValidationError(collection, [
          { field: 'password', message: 'cannot be changed in a draft; publish instead' },
        ])
      }
      const draft = { ...prepared, id: parsed, createdAt: existing.createdAt, updatedAt: now }
      // The site doesn't show it yet: it is checked when it is published, or now with a schedule.
      if (config.schedule && guard.enforce && (rule || config.access?.checkAfterUpdate)) {
        const actions = (await this.pendingJobs(collection, parsed)).map((job) => job.action)
        if (actions.length > 0)
          await this.checkScheduledDraft(config, guard, draft, actions, asked, rule)
      }
      const outbox = this.outboxRow(config, 'draft', guard, draft, {
        docId: parsed,
        previousDoc: current,
      })
      const realtime = this.realtimeEvent(config, 'draft', draft, {
        docId: parsed,
        previous: existing,
      })
      await this.saveVersion(
        config,
        collectionParent(collection),
        parsed,
        draft,
        guard,
        this.savedRows(outbox, realtime),
      )
      await this.realtimeSaved(realtime, parsed)
      if (outbox) this.kickOutbox()
      else {
        await this.notify(config.hooks?.afterChange, 'afterChange', config.slug, {
          ...base,
          doc: draft,
          previousDoc: current,
          operation: 'update',
        })
        this.emitChange(config, 'draft', draft)
      }
      await this.audited(config, 'draft', draft, current, guard, mode)
      const [out] = await this.output(config, [draft as RawDocument], guard, {
        ...options,
        draft: true,
      })
      return out as RawDocument
    }

    if (config.slug === USERS) {
      await this.guardLastAdmin(parsed, existing, prepared)
      await this.signIn.rules.guardUser(parsed, existing, { ...existing, ...prepared })
      if (guard.enforce && prepared.role !== existing.role)
        await this.signIn.rules.guardRole(parsed)
    }
    if (password !== undefined) {
      await this.guardPassword({ ...existing, ...prepared })
      prepared.passwordHash = await hashPassword(password)
    }
    if (collection === MEDIA_FOLDERS) {
      await this.validateFolder(prepared, parsed)
      if (
        prepared.private !== existing.private ||
        String(prepared.parent ?? null) !== String(existing.parent ?? null)
      )
        await this.checkMoveLimit(
          await this.folders.privacyAfter(parsed, {
            private: prepared.private === true,
            parent: (prepared.parent as ID | null | undefined) ?? null,
          }),
        )
    }
    const after = await this.ruleAfterUpdate(config, guard, parsed, asked, rule)
    // A file moved between a public and a private folder moves to the other storage, renamed.
    let moved: Awaited<ReturnType<typeof this.relocate>> | undefined
    if (collection === MEDIA && this.folders.enabled) {
      const toPrivate = await this.folders.isPrivate(folderOf(MEDIA, prepared))
      if (toPrivate !== (existing.private === true)) {
        moved = await this.relocate(existing, toPrivate)
        Object.assign(prepared, moved.patch)
      }
    }

    const data = { ...prepared, createdAt: existing.createdAt, updatedAt: now }
    const outbox = this.outboxRow(
      config,
      'update',
      guard,
      { ...data, id: parsed },
      {
        docId: parsed,
        previousDoc: current,
        before: existing.status,
      },
    )
    const realtime = this.realtimeEvent(config, 'update', data, {
      docId: parsed,
      before: existing.status,
      previous: existing,
    })
    const rows = this.savedRows(outbox, realtime)
    const write = { collection, id: parsed, data, outbox: rows, ...(after ? { after } : {}) }
    let doc: RawDocument | null = null
    try {
      doc = options.where
        ? await this.db.update({ ...write, where: options.where })
        : await this.db.update(write)
    } finally {
      // Not saved: nothing points to the copies made for the move.
      if (!doc) await moved?.undo()
    }
    if (!doc) return null
    this.warnOutside(config, rule, doc)
    await this.realtimeSaved(realtime, parsed)
    if (moved) await moved.cleanUp()
    if (collection === MEDIA_FOLDERS) {
      this.folders.invalidate()
      // Made private (or public), or moved into a private folder: its files follow.
      if (
        prepared.private !== existing.private ||
        String(prepared.parent ?? null) !== String(existing.parent ?? null)
      )
        await this.settlePrivacy(parsed)
    }
    // Upkeep, not an edit: no version (which would also hide a pending draft behind it).
    if (!live) await this.saveVersion(config, collectionParent(collection), parsed, doc, guard)
    // A new password signs the user out everywhere.
    if (password !== undefined) await this.auth.revokeSessions(parsed)
    else if (config.slug === USERS && doc.active === false && existing.active !== false)
      await this.auth.revokeSessions(parsed)
    else if (config.slug === USERS) await this.auth.totp.roleChanged(existing, doc)
    // Changed by its owner, or whoever sits at their session: the address it had hears of it.
    if (own?.password) await this.auth.tellOwner(existing, 'password')
    if (own?.email) await this.auth.tellOwner(existing, 'email')
    if (outbox) this.kickOutbox()
    else {
      await this.notify(config.hooks?.afterChange, 'afterChange', config.slug, {
        ...base,
        doc,
        previousDoc: current,
        operation: 'update',
      })
      this.emitChange(config, 'update', doc, existing.status)
    }
    await this.audited(config, 'update', doc, current, guard, mode)
    const [out] = await this.output(config, [doc], guard, { ...options, draft: true })
    return out as RawDocument
  }

  /**
   * Deletes a document. Deleting a user with roles from the admin (`auth.rbac`): `transferTo`
   * gives the documents they own to another user; without it they have no owner.
   */
  async delete<S extends Slug<C>>(
    collection: S,
    id: ID,
    options: AccessOptions & { transferTo?: ID | null } = {},
  ): Promise<Doc<C, S>> {
    return this.traced('delete', String(collection), async () => {
      const config = this.collection(collection)
      const guard = guardOf(options)
      const parsed = parseId(id)
      const existing =
        parsed === undefined ? null : await this.db.findById({ collection, id: parsed })
      if (!existing || parsed === undefined) throw new NotFoundError(collection, id)
      await this.checkDocumentAccess(config, 'delete', guard, parsed, undefined)
      if (config.slug === USERS) {
        await this.guardLastAdmin(parsed, existing, { ...existing, active: false })
        await this.signIn.rules.guardUser(parsed, existing, null)
      }
      const base = this.hookArgs(config, guard)
      for (const hook of config.hooks?.beforeDelete ?? []) await hook({ ...base, id: parsed })
      if (config.slug === USERS) {
        const to = options.transferTo
        if (to !== undefined && to !== null) {
          const target = parseId(to)
          const heir =
            target === undefined ? null : await this.db.findById({ collection: USERS, id: target })
          if (!heir || String(heir.id) === String(parsed))
            throw new ValidationError(USERS, [
              { field: 'transferTo', message: 'must be another existing user' },
            ])
          await this.roles.transfer(parsed, heir.id)
        } else await this.roles.transfer(parsed, null)
        await this.auth.revokeSessions(parsed)
        await this.auth.sso.forget(parsed)
        await this.auth.totp.forget(parsed)
      }
      // A folder's files and subfolders move up to its parent (as if it were no longer private).
      if (collection === MEDIA_FOLDERS) {
        await this.checkMoveLimit(await this.folders.privacyAfter(parsed, { private: false }))
        await this.folders.release(existing)
      }
      const outbox = this.outboxRow(config, 'delete', guard, existing, { docId: parsed })
      const realtime = this.realtimeEvent(config, 'delete', existing, {
        docId: parsed,
        before: existing.status,
        previous: existing,
      })
      await this.db.delete({ collection, id: parsed, outbox: this.savedRows(outbox, realtime) })
      await this.realtimeSaved(realtime, parsed)
      if (collection === MEDIA_FOLDERS) {
        this.folders.invalidate()
        // What moved up may now be public (or private).
        const parent = (existing.parent as ID | null | undefined) ?? null
        if (parent !== null) await this.settlePrivacy(parent)
        else await this.settleTopLevel()
      }
      if (versionLimit(config)) await this.versions.deleteAll(collectionParent(collection), parsed)
      if (config.schedule) {
        for (const job of await this.pendingJobs(collection, parsed))
          await this.db.delete({ collection: SCHEDULED_JOBS, id: job.id })
      }
      if (outbox) this.kickOutbox()
      else {
        await this.notify(config.hooks?.afterDelete, 'afterDelete', config.slug, {
          ...base,
          id: parsed,
          doc: existing,
        })
        this.emitChange(config, 'delete', existing)
      }
      await this.audited(config, 'delete', existing, existing, guard)
      const [out] = await this.output(config, [existing], guard, { depth: 0, draft: true })
      return out as Doc<C, S>
    })
  }

  async findGlobal<S extends GSlug<C>, L extends string | undefined = undefined>(
    slug: S,
    options: ReadOptions & { readonly locale?: L } = {},
  ): Promise<GDoc<C, S, L>> {
    return this.traced('findGlobal', String(slug), async () => {
      const config = this.global(slug)
      const guard = guardOf(options)
      await this.checkGlobalAccess(config, 'read', guard)
      return this.readGlobal(config, this.globalKey(config, guard), guard, options) as Promise<
        GDoc<C, S, L>
      >
    })
  }

  /**
   * A global as stored under `key` (see `globalKey`); empty when there is no key, and when it is a
   * draft the read doesn't get. What was saved before the global had drafts has no status: shown.
   */
  private async readGlobal(
    config: GlobalConfig,
    key: string | null,
    guard: Guard,
    options: ReadOptions,
  ): Promise<Data> {
    const saved = key ? await this.db.findGlobal({ slug: key }) : null
    let stored = saved
    if (saved && readsDrafts(guard, options.draft)) {
      stored = await this.globalDraft(config, saved, key)
    } else if (config.drafts && saved?.status === 'draft') {
      stored = null
      this.warnHiddenGlobal(config.slug)
    }
    const data = fillMissing(
      config.fields,
      applyDefaults(config.fields, stored ?? {}, this.config.localization),
    )
    if (!stored) {
      data.updatedAt = null
      if (config.drafts) data.status = 'draft'
    }
    const [out] = await this.output(config, [{ ...data, id: 0 }], guard, options)
    const { id: _id, ...doc } = out as RawDocument
    return doc
  }

  private readonly hiddenGlobals = new Set<string>()

  /** Once per global: an empty header or footer on the site is hard to explain otherwise. */
  private warnHiddenGlobal(slug: string) {
    if (this.hiddenGlobals.has(slug)) return
    this.hiddenGlobals.add(slug)
    this.logger.warn(
      `The global "${slug}" is a draft: reads get it empty, unless they ask for drafts. To show it on the site, publish it in the admin, or save it with status: 'published'.`,
    )
  }

  /**
   * Where a global is kept: its slug, or `<slug>@<scope>` for globals with `scope` (e.g. one per
   * tenant). `null` when the call has no scope: reads give the global empty. `scope` is given by
   * scheduled jobs, which have no request.
   */
  private globalKey(config: GlobalConfig, guard: Guard, scope?: string): string | null {
    if (scope !== undefined) return `${config.slug}@${scope}`
    if (!config.scope) return config.slug
    const own = config.scope({ context: guard.context, user: guard.user })
    if (own === undefined) return config.slug
    return own === null ? null : `${config.slug}@${own}`
  }

  /** `globalKey` for changes, which need a scope. */
  private writeKey(config: GlobalConfig, guard: Guard, scope?: string): string {
    const key = this.globalKey(config, guard, scope)
    if (key === null)
      throw new QueryError(
        `"${config.slug}" has a value per scope (e.g. per tenant): choose one to change it`,
      )
    return key
  }

  async updateGlobal<S extends GSlug<C>>(
    slug: S,
    data: GInput<C, S>,
    options: DepthOptions = {},
  ): Promise<GDoc<C, S>> {
    return this.traced('updateGlobal', String(slug), async () => {
      return this.saveGlobal(slug, asObject(data, slug), options) as Promise<GDoc<C, S>>
    })
  }

  /** Takes a global off the site (`status: 'draft'`). See `unpublish`. */
  async unpublishGlobal<S extends GSlug<C>>(slug: S, options: DepthOptions = {}) {
    if (!this.global(slug).drafts) throw new QueryError(`"${slug}" has no drafts`)
    return this.saveGlobal(slug, { status: 'draft' }, options, 'unpublish') as Promise<GDoc<C, S>>
  }

  /** Throws away the unpublished draft of a published global. */
  async discardGlobalDraft<S extends GSlug<C>>(slug: S, options: DepthOptions = {}) {
    const config = this.global(slug)
    const guard = guardOf(options)
    await this.checkGlobalAccess(config, 'update', guard)
    const key = this.writeKey(config, guard)
    const saved = await this.db.findGlobal({ slug: key })
    if (saved && (await this.globalDraft(config, saved, key)) !== saved) {
      await this.saveVersion(config, globalParent(key), 0, saved, guard)
    }
    return this.findGlobal(slug, { ...options, draft: true })
  }

  /** Saved versions of a global, newest first. Needs update access. */
  async findGlobalVersions<S extends GSlug<C>>(
    slug: S,
    options: AccessOptions & { limit?: number; page?: number } = {},
  ): Promise<PaginatedDocs<VersionSummary>> {
    const { key } = await this.globalVersionTarget(slug, options)
    return this.versions.list(globalParent(key), 0, options.limit ?? 20, options.page ?? 1)
  }

  async findGlobalVersion<S extends GSlug<C>>(
    slug: S,
    versionId: ID,
    options: DepthOptions = {},
  ): Promise<Version<GDoc<C, S>> | null> {
    const { config, key } = await this.globalVersionTarget(slug, options)
    const version = await this.versions.get(globalParent(key), 0, versionId)
    if (!version) return null
    const data = fillMissing(
      config.fields,
      applyDefaults(config.fields, version.data, this.config.localization),
    )
    const [out] = await this.output(config, [{ ...data, id: 0 } as RawDocument], guardOf(options), {
      ...options,
      draft: true,
    })
    const { id: _id, ...doc } = out as RawDocument
    return { ...version, data: { ...doc, updatedAt: version.createdAt } as GDoc<C, S> }
  }

  /** Makes an old version of a global current (as a draft when the global has drafts). */
  async restoreGlobalVersion<S extends GSlug<C>>(
    slug: S,
    versionId: ID,
    options: DepthOptions = {},
  ): Promise<GDoc<C, S>> {
    const { config, key } = await this.globalVersionTarget(slug, options)
    const version = await this.versions.get(globalParent(key), 0, versionId)
    if (!version) throw new NotFoundError(`${slug} version`, versionId)
    const { status: _status, ...data } = version.data
    return this.saveGlobal(
      slug,
      config.drafts ? { ...data, status: 'draft' } : data,
      options,
      'restore',
    ) as Promise<GDoc<C, S>>
  }

  private async globalVersionTarget(slug: string, options: AccessOptions) {
    const config = this.global(slug)
    if (!versionLimit(config)) throw new QueryError(`"${slug}" has no versions`)
    const guard = guardOf(options)
    await this.checkGlobalAccess(config, 'update', guard)
    return { config, key: this.writeKey(config, guard) }
  }

  /** The global's pending draft when it has one (see `withDrafts`), otherwise `saved`. */
  private async globalDraft(config: GlobalConfig, saved: Data, key: string | null): Promise<Data> {
    if (!key || !this.separateDrafts(config) || saved.status !== 'published') return saved
    const version = (await this.versions.latest(globalParent(key), [0])).get('0')
    if (version?.status !== 'draft') return saved
    return { ...version.data, updatedAt: version.createdAt, status: 'draft' }
  }

  private async saveGlobal(
    slug: string,
    raw: Data,
    options: DepthOptions,
    mode: 'save' | 'unpublish' | 'restore' = 'save',
    /** The scope of a scheduled job (see `globalKey`). */
    scope?: string,
  ): Promise<Data> {
    const config = this.global(slug)
    const guard = guardOf(options)
    await this.checkGlobalAccess(config, 'update', guard)
    const key = this.writeKey(config, guard, scope)
    if (config.drafts && (mode === 'unpublish' || raw.status === 'published'))
      await this.checkGrant(guard, { global: slug }, 'publish')
    const input = await filterInput(
      config.fields,
      raw,
      await this.fieldChecker('update', guard, undefined, raw),
    )
    const existing = (await this.db.findGlobal({ slug: key })) ?? {}
    const current = await this.globalDraft(config, existing, key)
    const localized = mode === 'restore' ? input : this.toMaps(config, input, current, options)

    const merged = generateSlugs(
      config.fields,
      applyDefaults(
        config.fields,
        mergeForUpdate(config.fields, current, localized),
        this.config.localization,
      ),
      this.config.localization,
    )
    if (config.drafts) merged.status = input.status ?? current.status ?? 'draft'
    const base = this.hookArgs(config, guard)
    const validated = await this.transform(
      config.hooks?.beforeValidate,
      'data',
      { ...base, operation: 'update', previousDoc: current },
      merged,
    )
    let prepared = await this.prepare(
      config,
      await this.computeFields(config, validated, 'stored', guard, current),
      'update',
      undefined,
      options,
      guard,
    )
    prepared = await this.transform(
      config.hooks?.beforeChange,
      'data',
      { ...base, operation: 'update', previousDoc: current },
      prepared,
    )
    const now = new Date().toISOString()

    if (
      mode !== 'unpublish' &&
      this.separateDrafts(config) &&
      existing.status === 'published' &&
      prepared.status === 'draft'
    ) {
      const draft = { ...prepared, updatedAt: now }
      const outbox = this.outboxRow(config, 'draft', guard, draft, { previousDoc: current })
      await this.saveVersion(config, globalParent(key), 0, draft, guard, outbox)
      if (outbox) this.kickOutbox()
      else {
        await this.notify(config.hooks?.afterChange, 'afterChange', slug, {
          ...base,
          doc: draft,
          previousDoc: current,
          operation: 'update',
        })
        this.emitChange(config, 'draft', draft)
      }
      await this.audited(config, 'draft', draft, current, guard, mode)
      return this.readGlobal(config, key, guard, { ...options, draft: true })
    }

    const data = { ...prepared, updatedAt: now }
    const outbox = this.outboxRow(config, 'update', guard, data, {
      previousDoc: current,
      before: existing.status,
    })
    const doc = await this.db.updateGlobal({ slug: key, data, outbox })
    await this.saveVersion(config, globalParent(key), 0, doc, guard)
    if (outbox) this.kickOutbox()
    else {
      await this.notify(config.hooks?.afterChange, 'afterChange', slug, {
        ...base,
        doc,
        previousDoc: current,
        operation: 'update',
      })
      this.emitChange(config, 'update', doc, existing.status)
    }
    await this.audited(config, 'update', doc, current, guard, mode)
    return this.readGlobal(config, key, guard, { ...options, draft: true })
  }

  /**
   * Users changing their own password or email say their current password first, so a session
   * someone else got hold of can't lock them out. Admins changing other users don't.
   */
  private async checkOwnCredentials(
    guard: Guard,
    existing: RawDocument,
    raw: Data,
    password: string | undefined,
  ): Promise<{ password: boolean; email: boolean } | undefined> {
    const user = guard.user
    if (!guard.enforce || !user || user.apiKey || String(user.id) !== String(existing.id)) return
    const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : undefined
    const emailChanges = email !== undefined && email !== String(existing.email ?? '').toLowerCase()
    if (password === undefined && !emailChanges) return
    const changes = { password: password !== undefined, email: emailChanges }
    // Without a password (single sign-on only), the email stays; a first password may be set.
    if (typeof existing.passwordHash !== 'string') {
      if (emailChanges)
        throw new ValidationError(USERS, [
          { field: 'email', message: "can't be changed on an account without a password" },
        ])
      // A new way in: a session alone, which may be stolen, isn't enough.
      requireRecent(user)
      return changes
    }
    if (typeof raw.currentPassword !== 'string' || raw.currentPassword === '')
      throw new ValidationError(USERS, [
        { field: 'currentPassword', message: 'is required to change your password or email' },
      ])
    await this.auth.checkOwner(
      existing,
      { password: raw.currentPassword, code: raw.currentCode },
      { password: 'currentPassword', code: 'currentCode' },
    )
    return changes
  }

  /**
   * What `user` may do with one document. Resolves `where`-style access
   * against the document, so the admin UI can hide actions precisely.
   */
  async documentPermissions(
    collection: Slug<C>,
    id: ID,
    user: AuthUser | null,
    context: RequestContext = NO_CONTEXT,
  ): Promise<{ update: boolean; delete: boolean }> {
    const config = this.collection(collection)
    const parsed = parseId(id)
    if (parsed === undefined) return { update: false, delete: false }
    const guard: Guard = { enforce: true, user, context }
    const check = (operation: 'update' | 'delete') =>
      this.checkDocumentAccess(config, operation, guard, parsed, undefined).then(
        () => true,
        (error: unknown) => {
          if (
            error instanceof ForbiddenError ||
            error instanceof UnauthorizedError ||
            error instanceof NotFoundError
          )
            return false
          throw error
        },
      )
    return { update: await check('update'), delete: await check('delete') }
  }

  /**
   * Runs a collection's action (#386) as `user`, checking who may, `when` and its form: on one
   * document (`id`), up to 100 now (`ids`), or every document matching `where` in the background.
   */
  runAction(
    collection: Slug<C>,
    name: string,
    target: { id: ID },
    options: { user: AuthUser; input?: unknown; context?: RequestContext },
  ): Promise<ActionResult>
  runAction(
    collection: Slug<C>,
    name: string,
    target: { ids: readonly ID[] },
    options: { user: AuthUser; input?: unknown; context?: RequestContext },
  ): Promise<BulkResult>
  runAction(
    collection: Slug<C>,
    name: string,
    target: { where: Where },
    options: { user: AuthUser; input?: unknown; context?: RequestContext },
  ): Promise<BulkOperation>
  async runAction(
    collection: Slug<C>,
    name: string,
    target: { id: ID } | { ids: readonly ID[] } | { where: Where },
    options: { user: AuthUser; input?: unknown; context?: RequestContext },
  ): Promise<ActionResult | BulkResult | BulkOperation> {
    const slug = collection as string
    const cms = this as unknown as EasyCMS
    if ('id' in target) return runAction(cms, slug, name, target.id, options)
    const bulk = {
      user: options.user,
      input: options.input,
      ...(options.context ? { context: options.context } : {}),
    }
    if ('ids' in target) return bulkIds(cms, slug, `${ACTION_PREFIX}${name}`, target.ids, bulk)
    return startBulk(cms, slug, `${ACTION_PREFIX}${name}`, target.where, bulk)
  }

  /**
   * Runs a collection's list action (#508) once as `user`, checking who may, `when` and its form.
   * `where` is the list's filter, `{}` by default.
   */
  runListAction(
    collection: Slug<C>,
    name: string,
    options: { user: AuthUser; where?: Where; input?: unknown; context?: RequestContext },
  ): Promise<ActionResult> {
    return runListAction(this as unknown as EasyCMS, collection as string, name, options)
  }

  /** Closes the database connection. */
  /**
   * Waits until webhook deliveries in progress are done. Call it before a serverless function
   * returns, which may otherwise stop them.
   */
  flushWebhooks(): Promise<void> {
    return this.webhooks.flush()
  }

  /** The email adapter that sends now: the one an admin chose, else the config's `email`. */
  emailAdapter(): Promise<EmailAdapter | undefined> {
    return this.mailer.adapter()
  }

  /**
   * Sends an email with the config's `email` adapter (or the provider an admin chose), e.g. from a hook or plugin. Resolves once
   * the email is queued; it is sent in the background and retried from the queue if sending
   * fails. Without `email` in the config, the email is skipped with a warning.
   */
  sendEmail(message: EmailMessage): Promise<void> {
    return this.mailer.send(message)
  }

  /** Waits for emails being sent, e.g. before a serverless function returns. */
  flushEmails(): Promise<void> {
    return this.mailer.flush()
  }

  /** Work a request started that goes on after its response, e.g. a backup. */
  private readonly background = new Set<Promise<unknown>>()

  /**
   * Keeps track of work that goes on after a response (a backup): `settle()` waits for it, and
   * the API handler asks a serverless host to keep the function running until it is done.
   */
  inBackground(task: Promise<unknown>): void {
    const tracked = task
      .catch((error) => this.logger.error(`Background work failed: ${errorText(error)}`, { error }))
      .finally(() => this.background.delete(tracked))
    this.background.add(tracked)
  }

  /** What goes on after the response. A host that stops it midway may leave a write unfinished. */
  private get inFlight(): readonly Promise<unknown>[] {
    return [
      ...this.background,
      ...this.mailer.inFlight,
      ...this.webhooks.inFlight,
      ...(this.outbox?.inFlight ?? []),
      ...(this.searchIndex?.inFlight ?? []),
      ...this.jobs.inFlight,
    ]
  }

  /** Work goes on after the response: background tasks, emails, webhooks, outbox entries, tasks. */
  get busy(): boolean {
    return this.inFlight.length > 0
  }

  /**
   * Waits for what goes on after a response (backups, emails and webhooks being sent, the outbox,
   * tasks), e.g. before a serverless function returns. The API handlers do it with the host's
   * `waitUntil`.
   */
  async settle(): Promise<void> {
    // Each is waited for once: on Workers, work stopped with its request never leaves the list.
    const seen = new Set<Promise<unknown>>()
    for (;;) {
      const next = this.inFlight.filter((task) => !seen.has(task))
      if (next.length === 0) return
      for (const task of next) seen.add(task)
      await Promise.allSettled(next)
    }
  }

  /** The log of emails sent (`email-log`), for Settings → Email. */
  private emailLogStore(): EmailLogStore {
    const collection = EMAIL_LOG
    return {
      add: async (entry) => {
        const now = new Date().toISOString()
        return (
          await this.db.create({
            collection,
            data: {
              providerId: null,
              delivery: null,
              deliveryAt: null,
              ...entry,
              createdAt: now,
              updatedAt: now,
            } as unknown as Data,
          })
        ).id
      },
      update: async (id, patch) => {
        const row = await this.db.findById({ collection, id })
        if (!row) return
        const { id: _id, ...rest } = row
        await this.db.update({
          collection,
          id,
          data: { ...rest, ...patch, updatedAt: new Date().toISOString() } as unknown as Data,
        })
      },
    }
  }

  /** Deletes log entries of emails older than `emailLog.keepDays` (30). */
  private async pruneEmailLog(now: Date): Promise<void> {
    if (!this.config.collections.some((c) => c.slug === EMAIL_LOG)) return
    const keepDays =
      (this.config.emailLog === false ? undefined : this.config.emailLog?.keepDays) ?? 30
    const before = new Date(now.getTime() - keepDays * 86_400_000).toISOString()
    for (let round = 0; round < 20; round++) {
      const { docs } = await this.db.find({
        collection: EMAIL_LOG,
        where: { createdAt: { lt: before } },
        sort: ['createdAt'],
        limit: 500,
        page: 1,
      })
      for (const row of docs) await this.db.delete({ collection: EMAIL_LOG, id: row.id })
      if (docs.length < 500) return
    }
  }

  /** Emails queued until sent, stored in `email-deliveries`. */
  private emailQueue(): EmailQueue {
    const collection = EMAIL_DELIVERIES
    const toRow = (email: QueuedEmail, createdAt?: string) => {
      const now = new Date().toISOString()
      return { ...email, createdAt: createdAt ?? now, updatedAt: now } as unknown as Data
    }
    return {
      add: async (email) => (await this.db.create({ collection, data: toRow(email) })).id,
      update: async (id, email) => {
        const current = await this.db.findById({ collection, id })
        await this.db.update({
          collection,
          id,
          data: toRow(email, current?.createdAt as string | undefined),
        })
      },
      claim: async (id, current, next) => {
        const row = await this.db.findById({ collection, id })
        if (!row) return false
        return this.claim(collection, row, toRow(next, row.createdAt as string | undefined), {
          and: [
            { state: { equals: current.state } },
            { nextAttemptAt: { equals: current.nextAttemptAt } },
          ],
        })
      },
      remove: async (id) => {
        await this.db.delete({ collection, id })
      },
      due: async (now, limit) => {
        const { docs } = await this.db.find({
          collection,
          where: {
            and: [{ state: { equals: 'pending' } }, { nextAttemptAt: { lte: now.toISOString() } }],
          },
          sort: ['nextAttemptAt'],
          limit,
          page: 1,
        })
        return docs as unknown as (QueuedEmail & { id: ID })[]
      },
    }
  }

  /**
   * Waits until the outbox (`outbox: true`) ran what saves left so far, e.g. before a serverless
   * function returns. What fails stays queued for its retry.
   */
  flushOutbox(): Promise<void> {
    return this.outbox?.flush() ?? Promise.resolve()
  }

  /**
   * Searches the collections that have `search` with the config's `search` adapter: published
   * documents, best match first, read with the access options given (pass `overrideAccess: false`
   * and `user` to apply access rules). `total` counts matches before access rules, so a page can
   * hold fewer documents than `limit`.
   */
  async search(query: string, options: SearchOptions = {}): Promise<SearchResults> {
    return this.traced('search', '', async () => {
      const index = this.searchIndex
      if (!index) throw new QueryError('Search needs a `search` adapter in the config')
      const limit = options.limit ?? 10
      const page = options.page ?? 1
      if (!Number.isInteger(limit) || limit < 1 || limit > 100)
        throw new QueryError('limit must be an integer from 1 to 100')
      if (!Number.isInteger(page) || page < 1)
        throw new QueryError('page must be an integer from 1')
      const collections = options.collections ?? index.searchable
      for (const slug of collections)
        if (!index.configOf(slug)) throw new QueryError(`"${slug}" is not searchable`)
      const localization = this.config.localization
      const asked = options.locale && options.locale !== ALL_LOCALES ? options.locale : undefined
      if (asked !== undefined && localization && !localization.locales.includes(asked))
        throw new QueryError(`Unknown locale "${asked}"`)
      const locale = localization ? (asked ?? localization.defaultLocale ?? null) : null
      const text = query.trim().slice(0, 200)
      const empty = { hits: [], total: 0, page, limit, hasNextPage: false }
      if (!text || collections.length === 0) return empty
      const { collections: _, limit: __, page: ___, ...read } = options
      const { hits, total } = await index.search(
        { query: text, collections, locale, limit, offset: (page - 1) * limit },
        async (collection, ids) =>
          (
            await this.find(collection as Slug<C>, {
              ...read,
              ...(locale ? { locale } : {}),
              where: { id: { in: ids.map((id) => parseId(id) ?? id) } },
              limit: ids.length,
              draft: false,
            })
          ).docs as Record<string, unknown>[],
      )
      return { hits, total, page, limit, hasNextPage: page * limit < total }
    })
  }

  /**
   * Builds the search index again from the database, for every searchable collection or one:
   * after adding `search` to a collection, changing its fields, or to repair the index
   * (`easy-cms search:reindex`).
   */
  async reindexSearch(collection?: string): Promise<{ collection: string; documents: number }[]> {
    if (!this.searchIndex) throw new QueryError('Search needs a `search` adapter in the config')
    return this.searchIndex.reindex(collection)
  }

  /** @internal Builds an in-memory search index (`ephemeral`) when the CMS starts. */
  startSearch(): void {
    this.searchIndex?.start()
  }

  /**
   * Published documents of a collection in a locale, a page at a time, for the search index: the
   * locale's own values, without fallback.
   */
  private async *publishedPages(
    collection: string,
    locale: string | null,
  ): AsyncIterable<Record<string, unknown>[]> {
    const options = {
      draft: false,
      depth: 0,
      limit: 100,
      sort: 'id',
      fallbackLocale: false,
      ...(locale ? { locale } : {}),
    } as const
    if (this.db.findAfter) {
      let cursor = ''
      for (;;) {
        const found = await this.find(collection as Slug<C>, { ...options, cursor })
        yield found.docs as Record<string, unknown>[]
        if (!found.nextCursor) return
        cursor = found.nextCursor
      }
    }
    for (let page = 1; ; page++) {
      const found = await this.find(collection as Slug<C>, { ...options, page, count: false })
      yield found.docs as Record<string, unknown>[]
      if (!found.hasNextPage) return
    }
  }

  /**
   * A Local API call in a span (`easy-cms <operation> <collection>`) with `telemetry`; writes on
   * the database's connections for writes, when it has some.
   */
  private traced<T>(operation: string, target: string, task: () => Promise<T>): Promise<T> {
    const writing = WRITES.has(operation) ? this.db.writing?.bind(this.db) : undefined
    const fn = writing ? () => writing(task) : task
    if (!this.telemetry) return fn()
    return this.telemetry.span(
      `easy-cms ${operation}${target ? ` ${target}` : ''}`,
      {
        'easy_cms.operation': operation,
        ...(target ? { 'easy_cms.collection': target } : {}),
      },
      fn,
    )
  }

  /** @internal Puts a failed outbox entry back in line (Settings → Jobs). */
  retryOutbox(id: ID): Promise<boolean> {
    return this.outbox?.retry(id) ?? Promise.resolve(false)
  }

  async destroy(): Promise<void> {
    if (this.schedulerTimer) clearInterval(this.schedulerTimer)
    this.realtime?.close()
    await this.running
    await Promise.allSettled([...this.background])
    await this.outbox?.flush()
    await this.searchIndex?.flush()
    await this.webhooks.flush()
    await this.mailer.flush()
    await this.db.destroy()
  }

  // --- Scheduled publishing --------------------------------------------------

  private schedulerTimer: ReturnType<typeof setInterval> | undefined
  private running: Promise<unknown> = Promise.resolve()

  /** Runs `runJobs` every `interval` ms in this process (`createEasyCMS` does this by default). */
  startScheduler(interval = 60_000): void {
    if (this.schedulerTimer) return
    this.schedulerTimer = setInterval(() => {
      void this.runJobs().catch((error) =>
        this.logger.error(`Scheduled jobs failed: ${errorText(error)}`, { error }),
      )
    }, interval)
    this.schedulerTimer.unref?.()
  }

  /**
   * Runs due scheduled publishes and unpublishes, and retries failed webhook deliveries. What the
   * scheduler and the cron endpoint (`GET <api>/jobs/run`) call.
   */
  runJobs(now: Date = new Date()): Promise<{
    /** Scheduled publishes and unpublishes. */
    scheduled: { ran: number; failed: number }
    webhooks: { sent: number; failed: number }
    emails: { sent: number; failed: number }
    jobs: { ran: number; failed: number }
    /** Outbox entries (`outbox: true`) run, and those that failed (to be retried). */
    outbox: { ran: number; failed: number }
    /** Tasks (`tasks`, ADR-0077) run, and those that failed (to be retried or given up on). */
    tasks: { ran: number; failed: number }
    /** Effects of state machine transitions (ADR-0076) run again, and those that failed. */
    effects: { ran: number; failed: number }
    /** Steps of bulk actions on a list's matches (100 documents each). */
    bulk: { steps: number }
  }> {
    // One run at a time in this process: the scheduler and the cron endpoint wait for each other.
    // Other processes are kept apart by claiming each piece of work in the database.
    const run = this.running.then(() =>
      this.telemetry
        ? this.telemetry.span('easy-cms jobs.run', {}, () => this.runJobsNow(now))
        : this.runJobsNow(now),
    )
    this.running = run.catch(() => {})
    return run
  }

  private runJobsNow(now: Date) {
    // What jobs change is the scheduler's doing, in the audit log. Its log lines carry the run's
    // id, and the request's when the cron endpoint started it.
    const requestId = auditContext.getStore()?.requestId
    const run = {
      via: 'scheduler' as const,
      user: null,
      runId: randomUUID(),
      ...(requestId ? { requestId } : {}),
    }
    return auditContext.run(run, async () => {
      const scheduled = await this.runScheduled(now)
      await this.pruneFailedDeliveries(now)
      await runDueBackups(this as unknown as EasyCMS, now).catch((error) =>
        this.logger.error(`Backups: ${errorText(error)}`, { error }),
      )
      await this.audit
        .upkeep(now)
        .catch((error) => this.logger.error(`Audit log: ${errorText(error)}`, { error }))
      await this.ai
        ?.upkeep(now)
        .catch((error) => this.logger.error(`AI usage: ${errorText(error)}`, { error }))
      await this.rateLimiter
        ?.clear(now)
        .catch((error) => this.logger.error(`Rate limits: ${errorText(error)}`, { error }))
      await this.pruneEmailLog(now).catch((error) =>
        this.logger.error(`Email log: ${errorText(error)}`, { error }),
      )
      await this.realtime
        ?.prune(now)
        .catch((error) => this.logger.error(`Realtime: ${errorText(error)}`, { error }))
      if (this.config.tasks.length)
        await this.jobs
          .prune(now)
          .catch((error) => this.logger.error(`Tasks: ${errorText(error)}`, { error }))
      if (this.config.workflows.length)
        await (this.workflows as unknown as Workflows)
          .prune(now)
          .catch((error) => this.logger.error(`Workflows: ${errorText(error)}`, { error }))
      const result = {
        scheduled,
        webhooks: await this.retryWebhooks(now),
        emails: await this.mailer.retry(now),
        jobs: await this.runConfigJobs(now),
        outbox: (await this.outbox?.run(now)) ?? { ran: 0, failed: 0 },
        tasks: this.config.tasks.length
          ? await this.jobs.run(now).catch((error) => {
              this.logger.error(`Tasks: ${errorText(error)}`, { error })
              return { ran: 0, failed: 0 }
            })
          : { ran: 0, failed: 0 },
        effects: await this.retryEffects(now).catch((error) => {
          this.logger.error(`Transition effects: ${errorText(error)}`, { error })
          return { ran: 0, failed: 0 }
        }),
        bulk: await runBulkOperations(this as unknown as EasyCMS, now).catch((error) => {
          this.logger.error(`Bulk actions: ${errorText(error)}`, { error })
          return { steps: 0 }
        }),
      }
      if (this.telemetry?.measuresQueues)
        await this.countQueues(now).catch((error) =>
          this.logger.error(`Telemetry: ${errorText(error)}`, { error }),
        )
      // When jobs last ran, for Settings → Jobs: whether anything runs them at all (a cron on
      // serverless hosts). The real time, not `now`, which tests move.
      const ranAt = new Date().toISOString()
      await this.db
        .updateGlobal({ slug: JOBS_RAN, data: { at: ranAt, updatedAt: ranAt } })
        .catch((error) => this.logger.error(`Jobs: ${errorText(error)}`, { error }))
      return result
    })
  }

  /** @internal When jobs last ran (the scheduler, the cron endpoint or `easy-cms jobs:run`). */
  async jobsLastRan(): Promise<string | null> {
    const row = (await this.db.findGlobal({ slug: JOBS_RAN })) as { at?: unknown } | null
    return typeof row?.at === 'string' ? row.at : null
  }

  /**
   * `jobs` of the config that are due. When each last ran is a row of `job-runs`; an instance
   * claims a run by moving `lastRunAt` from the value it read, so each run happens once however
   * many instances run jobs.
   */
  private async runConfigJobs(now: Date): Promise<{ ran: number; failed: number }> {
    const { jobs } = this.config
    if (jobs.length === 0) return { ran: 0, failed: 0 }
    const { docs } = await this.db.find({ collection: JOB_RUNS, sort: ['name'], limit: 0, page: 1 })
    const rows = new Map(docs.map((row) => [String(row.name), row]))
    let legacy: Record<string, unknown> | undefined
    const stamp = now.toISOString()
    let ran = 0
    let failed = 0
    for (const job of jobs) {
      // What an admin set in Settings → Jobs comes first: paused, or (with `adminSchedule`) a
      // schedule in place of the config's.
      const fresh = rows.has(job.name)
        ? await this.db.findById({ collection: JOB_RUNS, id: rows.get(job.name)?.id as ID })
        : null
      const row = fresh ?? undefined
      if (row?.pausedAt) continue
      const schedule = jobSchedule(job, row)
      const due = (previous: unknown) => {
        const last = typeof previous === 'string' && previous !== '' ? previous : undefined
        if (schedule.at)
          return dueAt(now, schedule.at, schedule.every ?? 86_400, last, this.config.timeZone)
        return (
          schedule.every === undefined ||
          last === undefined ||
          now.getTime() - Date.parse(last) >= schedule.every * 1000
        )
      }
      let claimed: boolean
      if (row) {
        // Another instance claimed it for this moment before we read the row: a job without
        // `every` is always due, and a claim from that stamp would succeed and run it twice.
        if (row.lastRunAt === stamp || !due(row.lastRunAt)) continue
        claimed = await this.claim(
          JOB_RUNS,
          row,
          { lastRunAt: stamp, lastStatus: 'running', updatedAt: stamp },
          { lastRunAt: { equals: String(row.lastRunAt) } },
        )
      } else {
        // The first run here: carry over when it last ran before `job-runs` existed.
        legacy ??= ((await this.db.findGlobal({ slug: LEGACY_JOB_RUNS })) ?? {}) as Record<
          string,
          unknown
        >
        const previous = legacy[job.name]
        const run = due(previous)
        claimed = await this.db
          .create({
            collection: JOB_RUNS,
            data: {
              name: job.name,
              lastRunAt: run ? stamp : String(previous),
              lastStatus: run ? 'running' : null,
              lastError: null,
              lastDurationMs: null,
              createdAt: stamp,
              updatedAt: stamp,
            },
          })
          // `name` is unique: another instance created the row, and runs it, first.
          .then(
            () => run,
            () => false,
          )
      }
      if (!claimed) continue
      const started = Date.now()
      let error: string | null = null
      try {
        const work = async () => job.run({ cms: this as unknown as EasyCMS, now })
        await (this.telemetry
          ? this.telemetry.span(`easy-cms job ${job.name}`, { 'easy_cms.job': job.name }, work)
          : work())
        ran++
      } catch (caught) {
        failed++
        error = errorText(caught)
        this.logger.error(`Job ${job.name} failed: ${error}`, { error: caught, job: job.name })
      }
      this.telemetry?.jobRan(job.name, error === null, Date.now() - started)
      // The result, for Settings → Jobs: only this instance runs it at this time.
      await this.recordJobRun(job.name, stamp, error, Date.now() - started).catch((caught) =>
        this.logger.error(`Job ${job.name}: ${errorText(caught)}`, { error: caught }),
      )
    }
    return { ran, failed }
  }

  /** Background work waiting and failed, for `telemetry`'s queue gauges. */
  private async countQueues(now: Date) {
    const has = (slug: string) => this.config.collections.some((c) => c.slug === slug)
    const sizes = async (collection: string, pending: string[]) => ({
      pending: await this.db.count({ collection, where: { state: { in: pending } } }),
      failed: await this.db.count({ collection, where: { state: { equals: 'failed' } } }),
    })
    const queues: Record<string, { pending: number; failed: number }> = {}
    if (has(OUTBOX)) queues.outbox = await sizes(OUTBOX, ['pending', 'running'])
    if (has(WEBHOOK_DELIVERIES)) queues.webhooks = await sizes(WEBHOOK_DELIVERIES, ['pending'])
    if (has(EMAIL_DELIVERIES)) queues.emails = await sizes(EMAIL_DELIVERIES, ['pending'])
    let late = 0
    if (has(SCHEDULED_JOBS)) {
      queues.scheduled = await sizes(SCHEDULED_JOBS, ['pending', 'running'])
      late = await this.db.count({
        collection: SCHEDULED_JOBS,
        where: {
          and: [
            { state: { equals: 'pending' } },
            { runAt: { lt: new Date(now.getTime() - 10 * 60_000).toISOString() } },
          ],
        },
      })
    }
    this.telemetry?.queuesCounted(queues, late)
  }

  private async recordJobRun(name: string, at: string, error: string | null, ms: number) {
    const { docs } = await this.db.find({
      collection: JOB_RUNS,
      where: { name: { equals: name } },
      sort: ['name'],
      limit: 1,
      page: 1,
    })
    const row = docs[0]
    // Another run started since: its result is the one to keep.
    if (!row || row.lastRunAt !== at) return
    await this.claim(
      JOB_RUNS,
      row,
      {
        lastStatus: error ? 'failed' : 'ok',
        lastError: error,
        lastDurationMs: ms,
        updatedAt: new Date().toISOString(),
      },
      { lastRunAt: { equals: at } },
    )
  }

  /**
   * Runs `fn` in one database transaction (ADR-0072): every read and write made while it runs, by
   * `tx` or any other code it calls, joins it. It commits when `fn` resolves and rolls back when it
   * throws, rethrowing. Access rules and hooks apply as usual; `before*` hooks run inside it, while
   * `after*` hooks, webhooks, `cms.on` listeners, `cms.emit()` events and realtime events wait
   * for the commit, and are dropped on a rollback. Inside a transaction already, `fn` joins it.
   *
   * Files written to storage (uploads) are not rolled back.
   */
  async transaction<T>(fn: (tx: this) => Promise<T>): Promise<T> {
    if (this.txs.getStore()?.open) return fn(this)
    if (!this.db.transaction)
      throw new QueryError(
        `The "${this.config.db.name}" database adapter doesn't support transactions`,
      )
    const store = { open: true, after: [] as (() => unknown)[] }
    let result: T
    try {
      result = await this.db.transaction(() => this.txs.run(store, () => fn(this)))
    } finally {
      store.open = false
    }
    for (const later of store.after) {
      try {
        await later()
      } catch (error) {
        this.logger.error(`After a transaction: ${errorText(error)}`, { error })
      }
    }
    return result
  }

  /**
   * Raw SQL (ADR-0072), as a tagged template: `` await cms.sql`select count(*) as n from ecms_posts
   * where status = ${status}` ``. Each `${}` is a bound parameter, never part of the SQL text.
   * Returns the rows. Inside `transaction`, it runs in the transaction.
   *
   * It goes around Easy CMS: no access rules, hooks, validation, versions, webhooks or realtime
   * events. Tables are named with the database's `tablePrefix` (`ecms_` by default), and the SQL is
   * the database's own (SQLite or Postgres).
   */
  sql<Row extends Record<string, unknown> = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<Row[]> {
    if (!this.db.query)
      return Promise.reject(
        new QueryError(`The "${this.config.db.name}" database adapter doesn't support sql`),
      )
    return this.db.query(strings, values) as Promise<Row[]>
  }

  /** Inside `transaction`: queues `later` for after the commit and returns true. */
  private afterCommit(later: () => unknown): boolean {
    const tx = this.txs.getStore()
    if (!tx?.open) return false
    tx.after.push(later)
    return true
  }

  /** Runs the outbox now, or after the transaction commits: before, its rows can't be seen. */
  private kickOutbox(): void {
    if (!this.afterCommit(() => this.outbox?.kick())) this.outbox?.kick()
  }

  /**
   * Sends an event of the app or a plugin (`events` in the config, e.g. `order.paid`) to the
   * webhooks that list it. Returns at once; deliveries are queued and retried like content changes.
   */
  emit(event: string, data: Record<string, unknown>, about?: { collection: string; id: ID }): void {
    if (!this.config.events.includes(event))
      throw new QueryError(`Unknown event "${event}": add it to \`events\` in the config`)
    if (this.afterCommit(() => this.emit(event, data, about))) return
    this.webhooks.emit(event, about ?? {}, data)
    this.dispatch(event, data, about)
  }

  private readonly listeners = new Map<string, Set<EventListener>>()
  /** Listeners of every event (`events: '*'` in the config's `listeners`). */
  private readonly anyListeners = new Set<EventListener>()

  /**
   * Runs `handler` after each `event` on this server (#356): the config's and plugins' events, the
   * content changes webhooks get (`create`, `publish`…), and Easy CMS's own (`scheduled.failed`,
   * `delivery.failed`, `backup.failed`, `integration.failed`). It runs after the change, without
   * being waited for; its errors are logged. Returns a function that stops it.
   */
  on(event: string, handler: EventListener): () => void {
    const set = this.listeners.get(event) ?? new Set<EventListener>()
    set.add(handler)
    this.listeners.set(event, set)
    return () => set.delete(handler)
  }

  private dispatch(
    event: string,
    data: Record<string, unknown>,
    about?: { collection?: string; id?: ID; global?: string },
  ) {
    const set = [...(this.listeners.get(event) ?? []), ...this.anyListeners]
    if (set.length === 0) return
    for (const handler of set)
      queueMicrotask(() => {
        Promise.resolve()
          .then(() => handler({ event, data, ...(about ? { about } : {}) }))
          .catch((error) =>
            this.logger.error(`A listener of ${event} failed: ${errorText(error)}`, { error }),
          )
      })
  }

  /** @internal Easy CMS's own events (`SYSTEM_EVENTS`): to webhooks that list them and `cms.on`. */
  systemEvent(event: (typeof SYSTEM_EVENTS)[number], data: Record<string, unknown>) {
    this.webhooks.emit(event, {}, data)
    this.dispatch(event, data)
  }

  /**
   * Tries webhook deliveries that are due for another attempt. Deliveries are kept in the
   * database until they succeed, so they survive restarts.
   */
  retryWebhooks(now: Date = new Date()): Promise<{ sent: number; failed: number }> {
    return this.webhooks.retry(now)
  }

  /** Webhook deliveries until they succeed, stored in `webhook-deliveries`. */
  private webhookQueue(): WebhookQueue {
    const collection = WEBHOOK_DELIVERIES
    const toRow = (d: QueuedDelivery, createdAt?: string) => {
      const now = new Date().toISOString()
      return { ...d, createdAt: createdAt ?? now, updatedAt: now } as unknown as Data
    }
    return {
      add: async (delivery) => (await this.db.create({ collection, data: toRow(delivery) })).id,
      update: async (id, delivery) => {
        const current = await this.db.findById({ collection, id })
        await this.db.update({
          collection,
          id,
          data: toRow(delivery, current?.createdAt as string | undefined),
        })
      },
      claim: async (id, current, next) => {
        const row = await this.db.findById({ collection, id })
        if (!row) return false
        return this.claim(collection, row, toRow(next, row.createdAt as string | undefined), {
          and: [
            { state: { equals: current.state } },
            { nextAttemptAt: { equals: current.nextAttemptAt } },
          ],
        })
      },
      remove: async (id) => {
        await this.db.delete({ collection, id })
      },
      due: async (now, limit) => {
        const { docs } = await this.db.find({
          collection,
          where: {
            and: [{ state: { equals: 'pending' } }, { nextAttemptAt: { lte: now.toISOString() } }],
          },
          sort: ['nextAttemptAt'],
          limit,
          page: 1,
        })
        return docs as unknown as (QueuedDelivery & { id: ID })[]
      },
    }
  }

  /**
   * Takes a queued row for this process by writing `changes`, only if it still matches `expect`
   * (compare and set): `false` when another process changed it first.
   */
  private async claim(
    collection: string,
    row: RawDocument,
    changes: Record<string, unknown>,
    expect: Where,
  ): Promise<boolean> {
    const { id, ...data } = row
    return (
      (await this.db.update({ collection, id, data: { ...data, ...changes }, where: expect })) !==
      null
    )
  }

  /**
   * Publishes or unpublishes documents whose scheduled time has come. Safe to call often, e.g.
   * from a cron job (`GET <api>/jobs/run`) where no process keeps running, and from several
   * processes at once: each job is claimed before it runs.
   */
  async runScheduled(now: Date = new Date()): Promise<{ ran: number; failed: number }> {
    if (!this.config.collections.some((c) => c.slug === SCHEDULED_JOBS))
      return { ran: 0, failed: 0 }
    // Jobs claimed by a process that stopped before finishing them go back to the queue.
    const expired = new Date(now.getTime() - JOB_LEASE).toISOString()
    const stuck = await this.db.find({
      collection: SCHEDULED_JOBS,
      where: { and: [{ state: { equals: 'running' } }, { updatedAt: { lt: expired } }] },
      sort: ['updatedAt'],
      limit: 100,
      page: 1,
    })
    for (const row of stuck.docs)
      await this.claim(
        SCHEDULED_JOBS,
        row,
        { state: 'pending', updatedAt: now.toISOString() },
        { and: [{ state: { equals: 'running' } }, { updatedAt: { lt: expired } }] },
      )
    const due = await this.db.find({
      collection: SCHEDULED_JOBS,
      where: {
        and: [{ state: { equals: 'pending' } }, { runAt: { lte: now.toISOString() } }],
      },
      sort: ['runAt'],
      limit: 100,
      page: 1,
    })
    let ran = 0
    let failed = 0
    for (const row of due.docs) {
      const claimed = await this.claim(
        SCHEDULED_JOBS,
        row,
        { state: 'running', updatedAt: now.toISOString() },
        { state: { equals: 'pending' } },
      )
      // Another process took it.
      if (!claimed) continue
      const parent = String(row.parent)
      const action = row.action as ScheduledPublish['action']
      const run = async () => {
        if (parent.startsWith('global:')) {
          const { slug, scope } = splitGlobalKey(parent.slice('global:'.length))
          if (action === 'publish')
            await this.saveGlobal(slug, { status: 'published' }, {}, 'save', scope)
          else await this.saveGlobal(slug, { status: 'draft' }, {}, 'unpublish', scope)
        } else if (action === 'publish') {
          await this.updateDocument(parent, row.doc as ID, { status: 'published' }, { depth: 0 })
        } else {
          await this.updateDocument(
            parent,
            row.doc as ID,
            { status: 'draft' },
            { depth: 0 },
            'unpublish',
          )
        }
      }
      try {
        // An error that passes (the database didn't answer) is tried again, seconds apart (#333).
        for (let attempt = 0; ; attempt++) {
          try {
            await run()
            break
          } catch (error) {
            const wait = SCHEDULED_RETRY_DELAYS[attempt]
            if (wait === undefined || !isPassingError(error)) throw error
            this.logger.warn(
              `Scheduled ${action} of ${parent} ${row.doc}: ${errorText(error)}; trying again`,
            )
            await new Promise((resolve) => setTimeout(resolve, wait))
          }
        }
        await this.db.update({
          collection: SCHEDULED_JOBS,
          id: row.id,
          data: { ...row, state: 'done', updatedAt: new Date().toISOString() },
        })
        ran++
      } catch (error) {
        failed++
        // With its causes: a driver's own error is often only there.
        const message = errorText(error)
        this.logger.error(`Scheduled ${action} of ${parent} ${row.doc} failed: ${message}`, {
          error,
        })
        await this.db.update({
          collection: SCHEDULED_JOBS,
          id: row.id,
          data: {
            ...row,
            state: 'failed',
            error: message,
            updatedAt: new Date().toISOString(),
          },
        })
        this.systemEvent('scheduled.failed', {
          job: row.id,
          action,
          ...(row.collection ? { collection: row.collection } : { global: row.global }),
          doc: row.doc ?? null,
          error: message,
        })
      }
    }
    return { ran, failed }
  }

  /**
   * Puts a failed scheduled publish or unpublish back in the queue and runs what is due (#333).
   * Returns `false` when the job isn't a failed one.
   */
  async retryScheduled(id: ID): Promise<boolean> {
    const row = await this.db.findById({ collection: SCHEDULED_JOBS, id })
    if (!row || row.state !== 'failed') return false
    const claimed = await this.claim(
      SCHEDULED_JOBS,
      row,
      { state: 'pending', error: null, updatedAt: new Date().toISOString() },
      { state: { equals: 'failed' } },
    )
    if (claimed) await this.runScheduled()
    return claimed
  }

  /** Schedules a publish or unpublish, replacing a pending job with the same action. */
  async schedule<S extends Slug<C>>(
    collection: S,
    id: ID,
    job: { action: 'publish' | 'unpublish'; at: Date | string },
    options: AccessOptions = {},
  ): Promise<ScheduledPublish> {
    const { config, parsed, existing, rule } = await this.scheduleTarget(collection, id, options)
    const [draft] = (await this.withDrafts(config, [existing])) as [RawDocument]
    await this.checkScheduledDraft(config, guardOf(options), draft, [job.action], undefined, rule)
    return this.addJob(collection, parsed, job, options)
  }

  /** Pending jobs of a document, soonest first. */
  async findSchedule<S extends Slug<C>>(
    collection: S,
    id: ID,
    options: AccessOptions = {},
  ): Promise<ScheduledPublish[]> {
    const { parsed } = await this.scheduleTarget(collection, id, options)
    return this.withMissing(collection, parsed, await this.pendingJobs(collection, parsed))
  }

  async cancelSchedule<S extends Slug<C>>(
    collection: S,
    id: ID,
    jobId: ID,
    options: AccessOptions = {},
  ): Promise<void> {
    const { parsed } = await this.scheduleTarget(collection, id, options)
    await this.removeJob(collection, parsed, jobId)
  }

  async scheduleGlobal<S extends GSlug<C>>(
    slug: S,
    job: { action: 'publish' | 'unpublish'; at: Date | string },
    options: AccessOptions = {},
  ): Promise<ScheduledPublish> {
    const key = await this.globalScheduleTarget(slug, options)
    return this.addJob(`global:${key}`, 0, job, options)
  }

  async findGlobalSchedule<S extends GSlug<C>>(slug: S, options: AccessOptions = {}) {
    const key = await this.globalScheduleTarget(slug, options)
    return this.withMissing(`global:${key}`, 0, await this.pendingJobs(`global:${key}`, 0))
  }

  async cancelGlobalSchedule<S extends GSlug<C>>(
    slug: S,
    jobId: ID,
    options: AccessOptions = {},
  ): Promise<void> {
    const key = await this.globalScheduleTarget(slug, options)
    await this.removeJob(`global:${key}`, 0, jobId)
  }

  private async scheduleTarget(collection: string, id: ID, options: AccessOptions) {
    const config = this.collection(collection)
    if (!config.schedule) throw new QueryError(`"${collection}" has no schedule`)
    const parsed = parseId(id)
    const existing =
      parsed === undefined ? null : await this.db.findById({ collection, id: parsed })
    if (!existing || parsed === undefined) throw new NotFoundError(collection, id)
    const guard = guardOf(options)
    const rule = await this.checkDocumentAccess(config, 'update', guard, parsed, undefined)
    await this.checkDocumentGrant(guard, collection, 'publish', parsed)
    return { config, parsed, existing, rule }
  }

  private async globalScheduleTarget(slug: string, options: AccessOptions) {
    const config = this.global(slug)
    if (!config.schedule) throw new QueryError(`"${slug}" has no schedule`)
    const guard = guardOf(options)
    await this.checkGlobalAccess(config, 'update', guard)
    await this.checkGrant(guard, { global: slug }, 'publish')
    return this.writeKey(config, guard)
  }

  private async addJob(
    parent: string,
    doc: ID,
    job: { action: 'publish' | 'unpublish'; at: Date | string },
    options: AccessOptions,
  ): Promise<ScheduledPublish> {
    const runAt = new Date(job.at)
    const errors: FieldError[] = []
    if (job.action !== 'publish' && job.action !== 'unpublish')
      errors.push({ field: 'action', message: 'must be "publish" or "unpublish"' })
    if (Number.isNaN(runAt.getTime())) errors.push({ field: 'at', message: 'must be a valid date' })
    if (errors.length > 0) throw new ValidationError(SCHEDULED_JOBS, errors)
    for (const pending of await this.pendingJobs(parent, doc)) {
      if (pending.action === job.action)
        await this.db.delete({ collection: SCHEDULED_JOBS, id: pending.id })
    }
    const now = new Date().toISOString()
    const row = await this.db.create({
      collection: SCHEDULED_JOBS,
      data: {
        parent,
        doc,
        action: job.action,
        runAt: runAt.toISOString(),
        state: 'pending',
        error: null,
        author: guardOf(options).user?.id ?? null,
        createdAt: now,
        updatedAt: now,
      },
    })
    await this.audit.record({
      action: 'schedule',
      target: parent,
      ...(parent.startsWith('global:') ? {} : { doc }),
      ...(guardOf(options).user ? { user: guardOf(options).user } : {}),
      detail: { action: job.action, at: runAt.toISOString() },
    })
    const [added] = await this.withMissing(parent, doc, [toJob(row)])
    return added as ScheduledPublish
  }

  /** The jobs, each `publish` with what the document still lacks for it. */
  private async withMissing(
    parent: string,
    doc: ID,
    jobs: ScheduledPublish[],
  ): Promise<ScheduledPublish[]> {
    if (!jobs.some((job) => job.action === 'publish')) return jobs
    let missing: FieldError[]
    try {
      missing = await this.missingToPublish(parent, doc)
    } catch (error) {
      // E.g. a computed field that throws. The job itself is fine.
      this.logger.warn(`Could not check what ${parent} ${doc} lacks: ${errorText(error)}`)
      return jobs
    }
    if (missing.length === 0) return jobs
    return jobs.map((job) => (job.action === 'publish' ? { ...job, missing } : job))
  }

  /**
   * The required fields a scheduled publish would be refused for, were it to run now: checked as
   * `runScheduled` does, without a user and in the default locale. Hooks aren't run.
   */
  private async missingToPublish(parent: string, doc: ID): Promise<FieldError[]> {
    let config: CollectionConfig | GlobalConfig
    let current: Data | undefined
    if (parent.startsWith('global:')) {
      const key = parent.slice('global:'.length)
      config = this.global(splitGlobalKey(key).slug)
      current = await this.globalDraft(config, (await this.db.findGlobal({ slug: key })) ?? {}, key)
    } else {
      config = this.collection(parent)
      const existing = await this.db.findById({ collection: parent, id: doc })
      if (existing) [current] = await this.withDrafts(config, [existing])
    }
    if (!current) return []
    const { localization } = this.config
    const data = await this.computeFields(
      config,
      generateSlugs(config.fields, mergeForUpdate(config.fields, current, {}), localization),
      'stored',
      { user: null },
      current,
    )
    const requiredLocales = config.requiredLocales ?? localization?.requiredLocales
    const { errors } = await validateFields(config.fields, data, {
      operation: 'update',
      root: { ...data, status: 'published' },
      localization,
      ...(requiredLocales ? { requiredLocales } : {}),
    })
    // Drafts are checked for the rest when they are saved.
    return errors.filter((error) => error.rule === 'required')
  }

  /**
   * The next pending jobs across all collections and globals, soonest first; with access
   * enforced, only those the user may update. `from` and `to` (ISO) keep those due in that
   * range, e.g. for a calendar; `collection` (and `docs`, its ids) those of a list page.
   */
  async upcomingSchedules(
    options: AccessOptions & {
      limit?: number
      from?: string
      to?: string
      collection?: string
      docs?: readonly ID[]
    } = {},
  ): Promise<(ScheduledPublish & { collection?: string; global?: string; doc: ID })[]> {
    if (!this.config.collections.some((c) => c.slug === SCHEDULED_JOBS)) return []
    const guard = guardOf(options)
    const limit = options.limit ?? 10
    const due = {
      ...(options.from !== undefined ? { gte: options.from } : {}),
      ...(options.to !== undefined ? { lt: options.to } : {}),
    }
    const rows = await this.db.find({
      collection: SCHEDULED_JOBS,
      where: {
        and: [
          { state: { equals: 'pending' } },
          ...(Object.keys(due).length ? [{ runAt: due }] : []),
          ...(options.collection !== undefined ? [{ parent: { equals: options.collection } }] : []),
          // Jobs keep the document's id as a number (`doc`).
          ...(options.docs !== undefined ? [{ doc: { in: options.docs.map(Number) } }] : []),
        ],
      },
      sort: ['runAt'],
      limit: limit * 5,
      page: 1,
    })
    const allowed = new Map<string, boolean>()
    const may = async (parent: string) => {
      if (!guard.enforce) return true
      const cached = allowed.get(parent)
      if (cached !== undefined) return cached
      const global = parent.startsWith('global:')
        ? this.config.globals.find(
            (g) => g.slug === splitGlobalKey(parent.slice('global:'.length)).slug,
          )
        : undefined
      // A global kept per scope (e.g. tenant): only the jobs of the caller's.
      if (global && this.globalKey(global, guard) !== parent.slice('global:'.length)) {
        allowed.set(parent, false)
        return false
      }
      const config = parent.startsWith('global:')
        ? global
        : this.config.collections.find((c) => c.slug === parent)
      const access = config
        ? await evaluateAccess(config.access?.update, { user: guard.user, context: guard.context })
        : false
      const target = parent.startsWith('global:')
        ? { global: splitGlobalKey(parent.slice('global:'.length)).slug }
        : { collection: parent }
      const result =
        access !== false && (await this.roles.allows(guard.user, target, 'update')) !== false
      allowed.set(parent, result)
      return result
    }
    const jobs: (ScheduledPublish & { collection?: string; global?: string; doc: ID })[] = []
    for (const row of rows.docs) {
      const parent = String(row.parent)
      if (!(await may(parent))) continue
      const target = parent.startsWith('global:')
        ? { global: splitGlobalKey(parent.slice('global:'.length)).slug }
        : { collection: parent }
      jobs.push({ ...toJob(row), ...target, doc: row.doc as ID })
      if (jobs.length === limit) break
    }
    return jobs
  }

  private async pendingJobs(parent: string, doc: ID): Promise<ScheduledPublish[]> {
    const rows = await this.db.find({
      collection: SCHEDULED_JOBS,
      where: {
        and: [
          { parent: { equals: parent } },
          { doc: { equals: doc } },
          { state: { equals: 'pending' } },
        ],
      },
      sort: ['runAt'],
      limit: 0,
      page: 1,
    })
    return rows.docs.map(toJob)
  }

  private async removeJob(parent: string, doc: ID, jobId: ID) {
    const job = (await this.pendingJobs(parent, doc)).find((j) => String(j.id) === String(jobId))
    if (!job) throw new NotFoundError('scheduled job', jobId)
    await this.db.delete({ collection: SCHEDULED_JOBS, id: job.id })
    await this.audit.record({
      action: 'unschedule',
      target: parent,
      ...(parent.startsWith('global:') ? {} : { doc }),
      detail: { action: job.action, at: job.runAt },
    })
  }

  /**
   * @internal One attempt now for a saved webhook delivery or email (the admin's Retry): removed
   * when it is sent, otherwise kept as failed with the new error.
   */
  async retryDelivery(
    kind: 'webhook' | 'email',
    id: ID,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const collection = kind === 'webhook' ? WEBHOOK_DELIVERIES : EMAIL_DELIVERIES
    const row = await this.db.findById({ collection, id })
    if (!row) throw new NotFoundError(collection, id)
    // Claimed while it is sent (`sending`): the queue skips it, and a second click (or another
    // instance) sees it is taken rather than claiming it again.
    const busy = { ok: false, error: 'it is being sent right now; try again in a minute' } as const
    if (row.state !== 'pending' && row.state !== 'failed') return busy
    const claimed = await this.claim(
      collection,
      row,
      { state: 'sending', updatedAt: new Date().toISOString() },
      {
        and: [
          { state: { equals: row.state } },
          { nextAttemptAt: { equals: String(row.nextAttemptAt) } },
        ],
      },
    )
    if (!claimed) return busy
    const error =
      kind === 'webhook'
        ? await this.webhooks
            .sendNow(row as unknown as QueuedDelivery)
            .then((result) => (result.ok ? undefined : result.error))
        : await this.mailer.sendNow(String(row.message))
    if (error === undefined) {
      await this.db.delete({ collection, id })
      return { ok: true }
    }
    const { id: _id, ...data } = row
    await this.db.update({
      collection,
      id,
      data: {
        ...data,
        attempts: Number(row.attempts ?? 0) + 1,
        state: 'failed',
        error,
        updatedAt: new Date().toISOString(),
      },
    })
    return { ok: false, error }
  }

  /**
   * Removes webhook deliveries and emails that failed more than 30 days ago, and marks as failed
   * the ones an admin's Retry left `sending` because its instance stopped.
   */
  private async pruneFailedDeliveries(now: Date): Promise<void> {
    const before = new Date(now.getTime() - 30 * 86_400_000).toISOString()
    const stuck = new Date(now.getTime() - 5 * 60_000).toISOString()
    for (const collection of [WEBHOOK_DELIVERIES, EMAIL_DELIVERIES]) {
      if (!this.config.collections.some((c) => c.slug === collection)) continue
      const sending = await this.db.find({
        collection,
        where: { and: [{ state: { equals: 'sending' } }, { updatedAt: { lt: stuck } }] },
        sort: ['updatedAt'],
        limit: 100,
        page: 1,
      })
      for (const row of sending.docs)
        await this.claim(
          collection,
          row,
          {
            state: 'failed',
            error: 'Interrupted: the server stopped while sending',
            updatedAt: now.toISOString(),
          },
          { and: [{ state: { equals: 'sending' } }, { updatedAt: { lt: stuck } }] },
        )
      for (;;) {
        const { docs } = await this.db.find({
          collection,
          where: { and: [{ state: { equals: 'failed' } }, { updatedAt: { lt: before } }] },
          sort: ['updatedAt'],
          limit: 100,
          page: 1,
        })
        for (const doc of docs) await this.db.delete({ collection, id: doc.id })
        if (docs.length < 100) break
      }
    }
  }

  // -------------------------------------------------------------------------

  /** @internal */
  collection(slug: string): CollectionConfig {
    const config = this.config.collections.find((c) => c.slug === slug)
    if (!config) throw new QueryError(`Unknown collection "${slug}"`)
    return config
  }

  private global(slug: string): GlobalConfig {
    const config = this.config.globals.find((g) => g.slug === slug)
    if (!config) throw new QueryError(`Unknown global "${slug}"`)
    return config
  }

  /**
   * Refuses what a request's API key (see `ApiKeyPermissions`) or the user's role (`auth.rbac`)
   * does not allow. Returns a constraint when the role allows only the user's own account.
   */
  private async checkGrant(
    guard: Guard,
    target: { collection: string } | { global: string },
    operation: ApiKeyOperation,
  ): Promise<true | Where> {
    if (!guard.enforce) return true
    const name = 'collection' in target ? target.collection : target.global
    // Folders are part of the media library: grants on `media` cover them.
    const folders = 'collection' in target && target.collection === MEDIA_FOLDERS
    const granted = folders ? { collection: MEDIA } : target
    if (!keyAllows(guard.user, granted, operation))
      throw new ForbiddenError(`This API key may not ${operation} "${name}"`)
    let role = await this.roles.allows(guard.user, granted, operation)
    if (role === false) throw deny(guard.user)
    // "Own documents only" on media: folders they created.
    if (folders && role !== true && guard.user) role = { createdBy: { equals: guard.user.id } }
    const inFolder = await this.folders.where(guard.user, name, operation)
    if (inFolder === true) return role
    return role === true ? inFolder : { and: [role, inFolder] }
  }

  /** The query constraint read access adds, or `undefined` when there is none. Throws when denied. */
  private async readWhere(config: CollectionConfig, guard: Guard, where: Where | undefined) {
    // `$me`, `$today`… as this user, now (ADR-0078), in the caller's where and access's.
    const values = (w: Where | undefined) =>
      resolveWhereValues(w, { user: guard.user, timeZone: this.config.timeZone })
    if (!guard.enforce) {
      checkVirtualQuery(config, wherePaths(where))
      return values(where)
    }
    const own = await this.checkGrant(guard, { collection: config.slug }, 'read')
    const access = await evaluateAccess(config.access?.read, {
      user: guard.user,
      context: guard.context,
    })
    if (access === false) throw deny(guard.user)
    await this.checkQueryFields(config, guard, where)
    return values(andWhere(andWhere(where, access), own))
  }

  /**
   * Throws unless the caller may update or delete this document. A user who may not even read
   * it gets `NotFoundError`, as for an id that doesn't exist: a 403 would tell it does.
   * Returns the query the collection's own rule gave, if it did.
   */
  private async checkDocumentAccess(
    config: CollectionConfig,
    operation: 'update' | 'delete',
    guard: Guard,
    id: ID,
    data: Data | undefined,
  ): Promise<Where | undefined> {
    return this.hidingDenied(config.slug, guard, id, () =>
      this.documentAccess(config, operation, guard, id, data),
    )
  }

  /** Runs a check; a `ForbiddenError` for a document the user can't read becomes a 404. */
  private async hidingDenied<T>(
    collection: string,
    guard: Guard,
    id: ID,
    check: () => Promise<T>,
  ): Promise<T> {
    try {
      return await check()
    } catch (error) {
      if (error instanceof ForbiddenError && !(await this.mayRead(collection, guard, id)))
        throw new NotFoundError(collection, String(id))
      throw error
    }
  }

  private async mayRead(collection: string, guard: Guard, id: ID): Promise<boolean> {
    const config = this.collection(collection)
    try {
      const where = await this.readWhere(config, guard, { id: { equals: id } })
      return (await this.db.count({ collection, where })) > 0
    } catch {
      return false
    }
  }

  private async documentAccess(
    config: CollectionConfig,
    operation: 'update' | 'delete',
    guard: Guard,
    id: ID,
    data: Data | undefined,
  ): Promise<Where | undefined> {
    if (!guard.enforce) return undefined
    const own = await this.checkGrant(guard, { collection: config.slug }, operation)
    const allowed = await evaluateAccess(config.access?.[operation], {
      user: guard.user,
      context: guard.context,
      id,
      ...(data ? { data } : {}),
    })
    const access =
      allowed === false ? false : (andWhere(own === true ? undefined : own, allowed) ?? true)
    const rule = typeof allowed === 'object' ? allowed : undefined
    if (access === true) return rule
    if (access !== false) {
      const matches = await this.db.count({
        collection: config.slug,
        where: andWhere(access, { id: { equals: id } }),
      })
      if (matches > 0) return rule
    }
    throw deny(guard.user)
  }

  /**
   * What a document must match after this update (`access.checkAfterUpdate`, ADR-0089), given
   * `rule`, the query of `access.update`; `undefined` when nothing is checked. Throws when the
   * collection's function refuses the update.
   */
  private async ruleAfterUpdate(
    config: CollectionConfig,
    guard: Guard,
    id: ID,
    data: Data | undefined,
    rule: Where | undefined,
  ): Promise<Where | undefined> {
    const check = config.access?.checkAfterUpdate
    if (!guard.enforce || !check) return undefined
    if (check === true) return rule
    const allowed = await evaluateAccess(check, {
      user: guard.user,
      context: guard.context,
      id,
      ...(data ? { data } : {}),
    })
    if (allowed === false) throw new OutsideAccessError()
    return allowed === true ? undefined : allowed
  }

  /** `EASY_CMS_DEP011`, when `doc` surely doesn't match `rule` and the collection hasn't chosen. */
  private warnOutside(config: CollectionConfig, rule: Where | undefined, doc: Data) {
    if (rule && config.access?.checkAfterUpdate === undefined && matchesWhere(rule, doc) === false)
      warnCheckAfterUpdate(config.slug)
  }

  /**
   * Checks the draft that scheduled jobs will put in place (ADR-0089): they run without a user,
   * so by the rule of who schedules them, or changes the draft after. Nothing is written.
   */
  private async checkScheduledDraft(
    config: CollectionConfig,
    guard: Guard,
    draft: RawDocument,
    actions: Iterable<ScheduledPublish['action']>,
    data: Data | undefined,
    rule: Where | undefined,
  ) {
    if (!guard.enforce) return
    const after = await this.ruleAfterUpdate(config, guard, draft.id, data, rule)
    const { id, ...rest } = draft
    for (const action of new Set(actions)) {
      const doc = { ...rest, status: action === 'publish' ? 'published' : 'draft' }
      this.warnOutside(config, rule, doc)
      if (after)
        await this.db.update({ collection: config.slug, id, data: doc, after, dryRun: true })
    }
  }

  private async checkGlobalAccess(
    config: GlobalConfig,
    operation: 'read' | 'update',
    guard: Guard,
  ) {
    if (!guard.enforce) return
    await this.checkGrant(guard, { global: config.slug }, operation)
    const access = await evaluateAccess(config.access?.[operation], {
      user: guard.user,
      context: guard.context,
    })
    if (typeof access === 'object')
      throw new QueryError(`${operation} access of global "${config.slug}" must return a boolean`)
    if (!access) throw deny(guard.user)
  }

  private async fieldChecker(
    kind: 'read' | 'create' | 'update',
    guard: Guard,
    id: ID | undefined,
    data: Data | undefined,
  ) {
    if (!guard.enforce) return undefined
    return new FieldAccessChecker(
      kind,
      {
        user: guard.user,
        context: guard.context,
        ...(id !== undefined ? { id } : {}),
        ...(data ? { data } : {}),
      },
      await this.roles.fieldRules(guard.user),
    )
  }

  /** A document saved before its collection had a state machine reads as in `initial` (ADR-0076). */
  private withState<T extends Data>(config: CollectionConfig | GlobalConfig, doc: T): T {
    const machine = 'stateMachine' in config ? config.stateMachine : undefined
    if (!machine) return doc
    const field = stateFieldOf(machine)
    return doc[field] == null ? { ...doc, [field]: machine.initial } : doc
  }

  /** Works out computed fields (ADR-0075): `stored` ones when saving, `virtual` ones when read. */
  private async computeFields<T extends Data>(
    config: CollectionConfig | GlobalConfig,
    data: T,
    mode: ComputeMode,
    guard: Pick<Guard, 'user'>,
    originalDoc: Data | undefined,
  ): Promise<T> {
    if (!hasComputed(config.fields)) return data
    return (await applyComputed(config.fields, data, mode, {
      originalDoc,
      user: guard.user,
      cms: this as unknown as EasyCMS,
    })) as T
  }

  /**
   * Refuses filtering or sorting by fields the caller may not read: the results would tell
   * their values. Checks each field along a dotted path, through groups, arrays and blocks.
   * Virtual computed fields have no column: refused for everyone.
   */
  private async checkQueryFields(
    config: CollectionConfig,
    guard: Guard,
    where: Where | undefined,
    sort: readonly string[] = [],
  ) {
    const paths = [...wherePaths(where), ...sort.map((s) => s.replace(/^-/, ''))]
    if (paths.length === 0) return
    checkVirtualQuery(config, paths)
    if (!guard.enforce) return
    const read = await this.fieldChecker('read', guard, undefined, undefined)
    for (const path of paths) {
      let fields: readonly Field[] | undefined = config.fields
      for (const name of path.split('.')) {
        if (!fields) break
        const field: Field | undefined = fields.find((f) => f.name === name)
        if (!field) break
        if (field.hidden || (read && !(await read.allows(field))))
          throw new ForbiddenError(`You may not filter or sort by "${path}"`)
        fields =
          field.type === 'group' || field.type === 'array'
            ? field.fields
            : field.type === 'blocks'
              ? field.blocks.flatMap((b) => b.fields)
              : undefined
      }
    }
  }

  /** `checkGrant` for one document: a role limited to its own documents must own it. */
  private async checkDocumentGrant(
    guard: Guard,
    collection: string,
    operation: ApiKeyOperation,
    id: ID,
  ) {
    await this.hidingDenied(collection, guard, id, async () => {
      const own = await this.checkGrant(guard, { collection }, operation)
      if (own === true) return
      const matches = await this.db.count({
        collection,
        where: andWhere(own, { id: { equals: id } }),
      })
      if (matches === 0) throw deny(guard.user)
    })
  }

  /** Runs afterRead hooks, populates relationships and removes what the caller may not see. */
  private async output(
    config: CollectionConfig | GlobalConfig,
    docs: RawDocument[],
    guard: Guard,
    options: ReadOptions,
  ): Promise<RawDocument[]> {
    const read = await this.fieldChecker('read', guard, undefined, undefined)
    const finish = async (target: CollectionConfig | GlobalConfig, doc: RawDocument) => {
      const hooked = await this.transform(
        target.hooks?.afterRead,
        'doc',
        this.hookArgs(target, guard),
        doc as Data,
      )
      return (await stripFields(target.fields, hooked, read)) as RawDocument
    }
    const drafts = readsDrafts(guard, options.draft)
    const load: Loader = async (target, ids) => {
      const where = await this.readWhere(target, guard, { id: { in: [...ids] } }).catch((error) => {
        if (error instanceof ForbiddenError || error instanceof UnauthorizedError) return null
        throw error
      })
      if (where === null) return []
      const found = await this.db.find({
        collection: target.slug,
        where: this.whereFor(target, draftWhere(target, drafts, where), options),
        sort: [],
        limit: 0,
        page: 1,
      })
      const docs = drafts ? await this.withDrafts(target, found.docs) : found.docs
      return Promise.all(
        docs.map(async (d) =>
          finish(
            target,
            await this.computeFields(
              target,
              this.withState(target, this.pick(target, d, options) as RawDocument),
              'virtual',
              guard,
              undefined,
            ),
          ),
        ),
      )
    }
    const depth = Math.max(0, Math.min(MAX_DEPTH, Math.trunc(options.depth ?? DEFAULT_DEPTH)))
    // Pick the locale, populate (populated documents are finished by the loader), then finish.
    const localized = await Promise.all(
      docs.map(
        (d) =>
          this.computeFields(
            config,
            this.withState(config, this.pick(config, d, options) as RawDocument),
            'virtual',
            guard,
            undefined,
          ) as Promise<RawDocument>,
      ),
    )
    // Links in rich text get the linked document's URL (#326), in the locale read.
    const locale =
      options.locale && options.locale !== 'all'
        ? options.locale
        : (this.config.localization?.defaultLocale ?? this.config.admin.locale)
    const linkURL = (target: CollectionConfig, doc: RawDocument) =>
      target.preview?.({ doc: doc as Data, locale }) ?? null
    const populated = await populate(
      load,
      this.config.collections,
      config.fields,
      localized,
      depth,
      linkURL,
    )
    return Promise.all(populated.map((d) => finish(config, d)))
  }

  /** Creates a document: access, input filtering, hooks, validation, then afterChange. */
  private async createDocument(
    config: CollectionConfig,
    raw: Data,
    options: DepthOptions,
    hookGuard?: Guard,
  ): Promise<RawDocument> {
    const guard = guardOf(options)
    const collection = config.slug
    if (guard.enforce) {
      await this.checkGrant(guard, { collection }, 'create')
      if (config.drafts && raw.status === 'published')
        await this.checkGrant(guard, { collection }, 'publish')
      const allowed = await evaluateAccess(config.access?.create, {
        user: guard.user,
        context: guard.context,
        data: raw,
      })
      if (typeof allowed === 'object')
        throw new QueryError(`create access of "${collection}" must return a boolean`)
      if (!allowed) throw deny(guard.user)
      if (inFolders(this.config, collection))
        await this.folders.checkTarget(guard.user, collection, folderOf(collection, raw))
    }

    // A user without a password can't log in until they set one from an invitation link.
    const { input, password } = splitPassword(config, raw)
    if (password !== undefined) await this.auth.checkBreached(password)
    const filtered = await filterInput(
      config.fields,
      input,
      await this.fieldChecker('create', guard, undefined, input),
    )
    this.roles.fillOwner(collection, filtered, guard.user ?? hookGuard?.user ?? null)
    if (config.stateMachine && guard.enforce) {
      const field = stateFieldOf(config.stateMachine)
      if (Object.hasOwn(filtered, field) && filtered[field] !== config.stateMachine.initial)
        throw new ValidationError(collection, [
          {
            field,
            message: `starts as "${config.stateMachine.initial}"; change it with a transition`,
          },
        ])
    }
    const base = this.hookArgs(config, hookGuard ?? guard)
    let data = applyDefaults(
      config.fields,
      this.toMaps(config, filtered, {}, options),
      this.config.localization,
    )
    data = await this.transform(
      config.hooks?.beforeValidate,
      'data',
      { ...base, operation: 'create' },
      data,
    )
    let prepared = await this.prepare(
      config,
      await this.computeFields(
        config,
        generateSlugs(config.fields, data, this.config.localization),
        'stored',
        hookGuard ?? guard,
        undefined,
      ),
      'create',
      undefined,
      options,
      hookGuard ?? guard,
    )
    prepared = await this.transform(
      config.hooks?.beforeChange,
      'data',
      { ...base, operation: 'create' },
      prepared,
    )
    if (password !== undefined) {
      await this.guardPassword(prepared)
      prepared.passwordHash = await hashPassword(password)
    }
    if (collection === MEDIA_FOLDERS) await this.validateFolder(prepared, undefined)

    const now = new Date().toISOString()
    const row = { ...prepared, createdAt: now, updatedAt: now }
    const outbox = this.outboxRow(config, 'create', hookGuard ?? guard, row)
    const realtime = this.realtimeEvent(config, 'create', row)
    const doc = await this.db.create({
      collection,
      data: row,
      outbox: this.savedRows(outbox, realtime),
    })
    await this.realtimeSaved(realtime, doc.id)
    if (collection === MEDIA_FOLDERS) this.folders.invalidate()
    await this.saveVersion(config, collectionParent(collection), doc.id, doc, guard)
    if (outbox) this.kickOutbox()
    else {
      await this.notify(config.hooks?.afterChange, 'afterChange', collection, {
        ...base,
        doc,
        operation: 'create',
      })
      this.emitChange(config, 'create', doc)
    }
    await this.audited(config, 'create', doc, undefined, hookGuard ?? guard)
    const [out] = await this.output(config, [doc], hookGuard ?? guard, { ...options, draft: true })
    return out as RawDocument
  }

  /** The locale for an operation; `undefined` without localization. Throws on unknown locales. */
  private localeOf(options: { locale?: string }): string | undefined {
    const localization = this.config.localization
    if (!localization) return undefined
    const locale = options.locale ?? localization.defaultLocale
    if (locale !== ALL_LOCALES && !localization.locales.includes(locale)) {
      throw new QueryError(
        `Unknown locale "${locale}" (use one of: ${localization.locales.join(', ')}, ${ALL_LOCALES})`,
      )
    }
    return locale
  }

  /** Stored localized maps → the values of the requested locale. */
  private pick(
    config: CollectionConfig | GlobalConfig,
    doc: Data,
    options: { locale?: string; fallbackLocale?: boolean },
  ): Data {
    const localization = this.config.localization
    const locale = this.localeOf(options)
    if (!localization || locale === undefined) return doc
    const fallback = options.fallbackLocale ?? localization.fallback
    return pickLocale(config.fields, doc, locale, localization, fallback)
  }

  /** Input for one locale → stored localized maps, keeping the other locales from `current`. */
  private toMaps(
    config: CollectionConfig | GlobalConfig,
    input: Data,
    current: Data,
    options: { locale?: string },
  ): Data {
    const locale = this.localeOf(options)
    if (locale === undefined || locale === ALL_LOCALES) return input
    return toLocaleMaps(config.fields, input, current, locale)
  }

  /** Makes `where` match localized fields in the operation's locale. */
  private whereFor(
    config: CollectionConfig,
    where: Where | undefined,
    options: { locale?: string },
  ): Where | undefined {
    const locale = this.localeOf(options)
    const localization = this.config.localization
    if (locale === undefined || !localization) return where
    return localizeWhere(
      config.fields,
      where,
      locale === ALL_LOCALES ? localization.defaultLocale : locale,
      localization.locales,
    )
  }

  /** Drafts are kept as versions (instead of unpublishing) when both are enabled. */
  private separateDrafts(config: CollectionConfig | GlobalConfig): boolean {
    return config.drafts === true && versionLimit(config) !== undefined
  }

  /** Replaces published documents that have a newer draft with that draft. */
  private async withDrafts(
    config: CollectionConfig | GlobalConfig,
    docs: RawDocument[],
  ): Promise<RawDocument[]> {
    if (!this.separateDrafts(config)) return docs
    const published = docs.filter((d) => d.status === 'published').map((d) => d.id)
    const latest = await this.versions.latest(collectionParent(config.slug), published)
    // The state of a state machine (ADR-0076) is the live document's: drafts don't hold it.
    const field =
      'stateMachine' in config && config.stateMachine
        ? stateFieldOf(config.stateMachine)
        : undefined
    return docs.map((doc) => {
      const version = latest.get(String(doc.id))
      if (!(version && doc.status === 'published' && version.status === 'draft')) return doc
      const draft = draftOf(doc, version)
      return field ? ({ ...draft, [field]: doc[field] } as RawDocument) : draft
    })
  }

  /**
   * The tags `httpCache.purge` gets for a change: what readers see changed (anything, without
   * drafts; with drafts, a published document saved, published, unpublished or deleted).
   */
  private purgeTags(
    config: CollectionConfig | GlobalConfig,
    event: WebhookEvent,
    doc: Data,
    before: unknown,
  ): string[] | undefined {
    if (!this.config.httpCache?.purge || config.httpCache === false || event === 'draft') return
    if (config.drafts && doc.status !== 'published' && before !== 'published') return
    return this.isGlobal(config)
      ? cacheTags.global(config.slug)
      : cacheTags.document(config.slug, doc.id as ID)
  }

  /** Whether a change may change what the search index holds: a save of the document itself. */
  private searches(config: CollectionConfig | GlobalConfig, event: WebhookEvent): boolean {
    return event !== 'draft' && !this.isGlobal(config) && !!this.searchIndex?.configOf(config.slug)
  }

  private isGlobal(config: CollectionConfig | GlobalConfig): config is GlobalConfig {
    return !this.config.collections.includes(config as CollectionConfig)
  }

  /** The webhook events of a change; `before` is the stored status before it, if any. */
  private changeEvents(
    config: CollectionConfig | GlobalConfig,
    event: WebhookEvent,
    doc: Data,
    before?: unknown,
  ): {
    event: WebhookEvent
    target: { collection: string; id: ID } | { global: string }
    body: Data
  }[] {
    const isGlobal = this.isGlobal(config)
    if (!isGlobal && INTERNAL_COLLECTIONS.has(config.slug)) return []
    const body = isGlobal
      ? { ...snapshotOf(config.fields, doc), updatedAt: doc.updatedAt }
      : {
          id: doc.id,
          ...snapshotOf(config.fields, doc),
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
        }
    const target = isGlobal
      ? { global: config.slug }
      : { collection: config.slug, id: doc.id as ID }
    const events = [{ event, target, body }]
    if (event === 'draft' || event === 'delete' || !config.drafts) return events
    const after = doc.status
    if (after === 'published' && before !== 'published')
      events.push({ event: 'publish', target, body })
    if (after !== 'published' && before === 'published')
      events.push({ event: 'unpublish', target, body })
    return events
  }

  /**
   * Sends webhook events for a change and purges the HTTP cache. Not awaited; purge failures
   * are logged.
   */
  private emitChange(
    config: CollectionConfig | GlobalConfig,
    event: WebhookEvent,
    doc: Data,
    before?: unknown,
  ) {
    if (this.afterCommit(() => this.emitChange(config, event, doc, before))) return
    for (const change of this.changeEvents(config, event, doc, before)) {
      this.webhooks.emit(change.event, change.target, change.body)
      this.dispatch(change.event, change.body, change.target)
    }
    if (this.searches(config, event)) this.searchIndex?.syncLater(config.slug, doc.id as ID)
    const purge = this.config.httpCache?.purge
    const tags = this.purgeTags(config, event, doc, before)
    if (!purge || !tags) return
    void Promise.resolve()
      .then(() => purge(tags))
      .catch((error) => this.logger.error(`httpCache.purge failed: ${errorText(error)}`, { error }))
  }

  /**
   * The outbox row of a save (`outbox: true`): written in its transaction, then run by the outbox
   * in place of its after hooks and events. `undefined` without the outbox, or with nothing to run.
   */
  private outboxRow(
    config: CollectionConfig | GlobalConfig,
    event: 'create' | 'update' | 'draft' | 'delete',
    guard: Guard,
    doc: Data,
    extra: { docId?: ID; previousDoc?: Data; before?: unknown } = {},
  ): OutboxRow | undefined {
    if (!this.outbox) return undefined
    const hooks =
      event === 'delete'
        ? (config as CollectionConfig).hooks?.afterDelete
        : config.hooks?.afterChange
    const isGlobal = this.isGlobal(config)
    const effects =
      (isGlobal || !INTERNAL_COLLECTIONS.has(config.slug)) &&
      ((this.config.webhooks?.length ?? 0) > 0 || this.config.httpCache?.purge !== undefined)
    if (!hooks?.length && !effects && !this.searches(config, event)) return undefined
    return this.outbox.row({
      event,
      target: config.slug,
      global: isGlobal,
      docId: extra.docId,
      before: typeof extra.before === 'string' ? extra.before : null,
      doc,
      previousDoc: extra.previousDoc,
      user: guard.user,
    })
  }

  /**
   * The realtime event of a save of a collection with `realtime: true` (ADR-0070): publish and
   * unpublish as `changeEvents` tells them; a draft kept as a version only for draft readers.
   */
  private realtimeEvent(
    config: CollectionConfig | GlobalConfig,
    event: 'create' | 'update' | 'draft' | 'delete',
    doc: Data,
    extra: { docId?: ID; before?: unknown; previous?: Data } = {},
  ): OutboxRow | undefined {
    if (!this.realtime || this.isGlobal(config) || config.realtime !== true) return undefined
    const drafts = config.drafts === true
    const after = doc.status
    let change: RealtimeChange = event === 'draft' ? 'update' : event
    if (event === 'update' && drafts) {
      if (after === 'published' && extra.before !== 'published') change = 'publish'
      else if (after !== 'published' && extra.before === 'published') change = 'unpublish'
    }
    return realtimeRow({
      collection: config.slug,
      docId: extra.docId,
      event: change,
      draft: event === 'draft',
      published: !drafts || after === 'published' || extra.before === 'published',
      before: extra.previous,
    })
  }

  /** The rows a save writes in its transaction: the outbox's, and the realtime event's. */
  private savedRows(
    outbox: OutboxRow | undefined,
    realtime: OutboxRow | undefined,
  ): OutboxRow | OutboxRow[] | undefined {
    // An adapter without transactions gets the event after the save (`realtimeSaved`).
    const event = this.db.outbox === true ? realtime : undefined
    if (outbox && event) return [outbox, event]
    return outbox ?? event
  }

  /** After a save committed: its realtime event, if not written with it, and a read of events. */
  private async realtimeSaved(realtime: OutboxRow | undefined, id: ID): Promise<void> {
    if (!realtime) return
    if (this.db.outbox !== true)
      await this.db
        .create({ collection: realtime.collection, data: realtime.data(id) })
        .catch((error) =>
          this.logger.error(`Realtime: writing an event failed: ${errorText(error)}`, {
            error,
          }),
        )
    if (!this.afterCommit(() => this.realtime?.kick())) this.realtime?.kick()
  }

  /**
   * Follows changes of a collection with `realtime: true` (ADR-0070), on this instance and every
   * other on the same database: each event carries the document as `user` reads it (with
   * `overrideAccess: false`), `delete` and `leave` only its id. Ends with `close()` or `break`.
   *
   * ```ts
   * for await (const change of cms.subscribe('posts', { where: { status: { equals: 'published' } } }))
   *   console.log(change.event, change.id)
   * ```
   */
  subscribe<S extends Slug<C>>(
    collection: S,
    options: SubscribeOptions = {},
  ): RealtimeSubscription<Doc<C, S>> {
    const config = this.collection(collection)
    const realtime = this.realtime
    if (!realtime || config.realtime !== true)
      throw new QueryError(`"${collection}" has no realtime: set \`realtime: true\` on it`)
    const guard = guardOf(options)
    const id = options.id === undefined ? undefined : parseId(options.id)
    if (options.id !== undefined && id === undefined)
      throw new QueryError(`Invalid id "${String(options.id)}"`)
    const subscription: Subscription = {
      collection,
      id,
      where: options.where,
      draft: readsDrafts(guard, options.draft),
      depth: options.depth,
      locale: options.locale,
      fallbackLocale: options.fallbackLocale,
    }
    type Item = RealtimeEvent<Doc<C, S>> | { readonly event: 'reset' }
    const queue: Item[] = []
    let ended = false
    let failure: unknown
    let wake: (() => void) | undefined
    const notify = () => {
      wake?.()
      wake = undefined
    }
    let markReady: () => void = () => {}
    const ready = new Promise<void>((resolve) => {
      markReady = resolve
    })
    const opened = (async () => {
      // Refused access or a bad `where` fail now, as `find` would.
      const where = andWhere(options.where, id === undefined ? true : { id: { equals: id } })
      if (guard.enforce)
        await this.count(collection, {
          ...(where ? { where } : {}),
          user: guard.user,
          context: guard.context,
          overrideAccess: false,
          draft: subscription.draft,
          ...(options.locale ? { locale: options.locale } : {}),
          max: 0,
        })
      return realtime.open({
        subscriptions: [subscription],
        reader: { user: guard.user, context: guard.context, overrideAccess: !guard.enforce },
        after: options.after,
        send: (message: RealtimeMessage) => {
          if (message.event === 'ready') markReady()
          else {
            queue.push(message as Item)
            notify()
          }
        },
        onClose: () => {
          ended = true
          notify()
        },
      })
    })()
    opened.catch((error) => {
      failure = error
      markReady()
      notify()
    })
    const close = () => {
      ended = true
      notify()
      void opened.then((subscriber) => subscriber.close()).catch(() => {})
    }
    const iterator: RealtimeSubscription<Doc<C, S>> = {
      ready: ready.then(() => {
        if (failure) throw failure
      }),
      close,
      async next() {
        for (;;) {
          const item = queue.shift()
          if (item) return { value: item, done: false }
          if (failure) throw failure
          if (ended) return { value: undefined, done: true }
          await new Promise<void>((resolve) => {
            wake = resolve
          })
        }
      },
      async return() {
        close()
        return { value: undefined, done: true }
      },
      [Symbol.asyncIterator]() {
        return this
      },
    }
    // `ready` rejecting with nobody awaiting it isn't an unhandled rejection: `next` throws it.
    iterator.ready.catch(() => {})
    return iterator
  }

  /** Runs an outbox entry: what its save would have run right after it, without the outbox. */
  private async runOutbox(
    entry: OutboxEntry,
    done: ReadonlySet<OutboxStep>,
    mark: (step: OutboxStep) => Promise<void>,
  ): Promise<void> {
    const config = entry.global
      ? this.config.globals.find((g) => g.slug === entry.target)
      : this.config.collections.find((c) => c.slug === entry.target)
    // Removed from the config since.
    if (!config) return
    const { doc, event } = entry
    if (!done.has('hooks')) {
      const base = this.hookArgs(config, { enforce: false, user: entry.user, context: {} })
      const hooks =
        event === 'delete'
          ? (config as CollectionConfig).hooks?.afterDelete
          : config.hooks?.afterChange
      const args =
        event === 'delete'
          ? { ...base, id: parseId(entry.docId ?? undefined), doc }
          : {
              ...base,
              doc,
              ...(entry.previousDoc ? { previousDoc: entry.previousDoc } : {}),
              operation: event === 'create' ? 'create' : 'update',
            }
      for (const hook of hooks ?? [])
        await (hook as unknown as (a: Record<string, unknown>) => unknown)(args)
      if (hooks?.length) await mark('hooks')
    }
    if (!done.has('webhooks')) {
      const changes = this.changeEvents(config, event, doc, entry.before)
      for (const change of changes) {
        await this.webhooks.emitSaved(change.event, change.target, change.body)
        this.dispatch(change.event, change.body, change.target)
      }
      if (changes.length > 0 && (this.config.webhooks?.length ?? 0) > 0) await mark('webhooks')
    }
    if (!done.has('search') && this.searchIndex && this.searches(config, event)) {
      await this.searchIndex.sync(config.slug, parseId(entry.docId ?? undefined) as ID)
      await mark('search')
    }
    const purge = this.config.httpCache?.purge
    const tags = this.purgeTags(config, event, doc, entry.before)
    if (purge && tags) await purge(tags)
  }

  /**
   * Writes the audit log entry for a change (`audit`): publishing, unpublishing and restoring
   * are told apart from other saves.
   */
  private async audited(
    config: CollectionConfig | GlobalConfig,
    event: 'create' | 'update' | 'draft' | 'delete',
    doc: Data,
    previous: Data | undefined,
    guard: Guard,
    mode: 'save' | 'unpublish' | 'restore' = 'save',
  ) {
    if (!this.audit.enabled) return
    let action: string = event
    // Who may use a folder: recorded as a change of permissions.
    if (
      config.slug === MEDIA_FOLDERS &&
      event === 'update' &&
      JSON.stringify(doc.permissions ?? null) !== JSON.stringify(previous?.permissions ?? null)
    )
      action = 'folder.permissions'
    else if (event === 'update' || event === 'draft') {
      const was = previous?.status
      if (mode === 'restore') action = 'restore'
      else if (config.drafts && doc.status === 'published' && was !== 'published')
        action = 'publish'
      else if (
        config.drafts &&
        event === 'update' &&
        doc.status !== 'published' &&
        was === 'published'
      )
        action = 'unpublish'
    }
    const global = !this.config.collections.includes(config as CollectionConfig)
    await this.audit.content(
      config,
      global,
      action,
      event === 'delete' ? undefined : doc,
      event === 'create' ? undefined : previous,
      guard.user,
      guard.context,
    )
  }

  /** Records a version after a save, when the collection or global keeps versions. */
  private async saveVersion(
    config: CollectionConfig | GlobalConfig,
    parent: string,
    id: ID,
    doc: Data,
    guard: Guard,
    /** Written with the version: for a draft, the version is the save. */
    outbox?: OutboxRow | readonly OutboxRow[],
  ): Promise<void> {
    const max = versionLimit(config)
    if (max === undefined) return
    await this.versions.save({
      parent,
      doc: id,
      status: config.drafts ? ((doc.status as 'draft' | 'published') ?? 'draft') : null,
      snapshot: snapshotOf(config.fields, doc),
      author: guard.user?.id ?? null,
      max,
      outbox,
    })
  }

  private hookArgs(config: CollectionConfig | GlobalConfig, guard: Guard) {
    return {
      user: guard.user,
      cms: this as unknown as EasyCMS,
      slug: config.slug,
      context: guard.context,
    }
  }

  /**
   * Runs hooks that may replace a value, passed as `data` (before hooks) or `doc` (afterRead).
   * Returning `undefined` keeps the value; a throw cancels the operation.
   */
  private async transform(
    hooks: readonly ((args: never) => unknown)[] | undefined,
    key: 'data' | 'doc',
    args: Record<string, unknown>,
    value: Data,
  ): Promise<Data> {
    let current = value
    for (const hook of hooks ?? []) {
      const result = await (hook as (a: Record<string, unknown>) => unknown)({
        ...args,
        [key]: current,
      })
      if (result !== undefined && result !== null && typeof result === 'object')
        current = result as Data
    }
    return current
  }

  /** Runs hooks after the change is saved: failures are logged, never undo the save (NFR-REL-03). */
  private async notify(
    hooks: readonly ((args: never) => unknown)[] | undefined,
    name: string,
    slug: string,
    args: Record<string, unknown>,
  ) {
    if (hooks?.length && this.afterCommit(() => this.notify(hooks, name, slug, args))) return
    for (const hook of hooks ?? []) {
      try {
        await (hook as (a: Record<string, unknown>) => unknown)(args)
      } catch (error) {
        this.logger.error(
          `${name} hook of "${slug}" failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
  }

  /** Writes resized copies with sharp, when installed and configured. */
  private async resizeImage(
    data: Uint8Array,
    mimeType: string,
    filename: string,
    sizes: readonly ImageSize[],
    stored: string[],
    storage: StorageAdapter = this.storage,
  ): Promise<
    Record<string, { filename: string; width: number; height: number; filesize: number }>
  > {
    if (
      sizes.length === 0 ||
      !['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(mimeType)
    )
      return {}
    const sharp = await loadSharp()
    if (!sharp) {
      this.logger.warn(
        'upload.imageSizes is set but sharp is not installed; skipping resized copies',
      )
      return {}
    }
    const result: Record<
      string,
      { filename: string; width: number; height: number; filesize: number }
    > = {}
    for (const size of sizes) {
      const { data: out, info } = await sharp(data)
        .rotate()
        .resize({
          width: size.width,
          ...(size.height ? { height: size.height } : {}),
          fit: size.fit ?? 'cover',
          withoutEnlargement: true,
        })
        .toBuffer({ resolveWithObject: true })
      const key = sizeKey(filename, size.name)
      await storage.put(key, new Uint8Array(out), { contentType: mimeType })
      stored.push(key)
      result[size.name] = {
        filename: key,
        width: info.width,
        height: info.height,
        filesize: out.byteLength,
      }
    }
    return result
  }

  /** Validates, checks uniqueness and references. Returns clean data or throws `ValidationError`. */
  private async prepare(
    config: CollectionConfig | GlobalConfig,
    data: Data,
    operation: 'create' | 'update',
    selfId: ID | undefined,
    options: { locale?: string; previous?: Data } = {},
    guard: Pick<Guard, 'user' | 'context'> = { user: null, context: NO_CONTEXT },
  ): Promise<Data> {
    const isDraft = config.drafts === true && (data.status ?? 'draft') === 'draft'
    const locale = this.localeOf(options)
    const { localization } = this.config
    const requiredLocales = config.requiredLocales ?? localization?.requiredLocales
    const defaultMissing: string[] = []
    const result = await validateFields(config.fields, data, {
      operation,
      root: data,
      skipRequired: isDraft,
      localization,
      ...(requiredLocales
        ? { requiredLocales }
        : { onDefaultMissing: (path: string) => defaultMissing.push(path) }),
      ...(locale !== undefined && locale !== ALL_LOCALES ? { locale } : {}),
      ...(options.previous ? { previous: options.previous } : {}),
    })
    const errors: FieldError[] = [...result.errors]
    const clean: Data = { ...result.data }

    if (config.drafts) {
      const status = data.status ?? 'draft'
      if (status !== 'draft' && status !== 'published') {
        errors.push({ field: 'status', message: 'must be "draft" or "published"' })
      }
      clean.status = status
    }

    // With roles from the admin, any role in Settings → Roles.
    if (
      config.slug === USERS &&
      this.roles.enabled &&
      typeof clean.role === 'string' &&
      !(await this.roles.exists(clean.role))
    )
      errors.push({ field: 'role', message: `there is no role "${clean.role}"` })

    const isCollection = this.config.collections.includes(config as CollectionConfig)
    if (isCollection && errors.length === 0) {
      await this.makeSlugsUnique(config as CollectionConfig, clean, selfId)
      errors.push(...(await this.checkUnique(config as CollectionConfig, clean, selfId)))
    }
    errors.push(...(await this.checkReferences(result.references, guard)))
    if (errors.length === 0)
      errors.push(...(await this.checkFilterOptions(result.references, selfId, guard)))

    if (errors.length > 0) throw new ValidationError(config.slug, errors)
    if (localization && defaultMissing.length > 0)
      warnRequiredLocales(
        isCollection ? 'collection' : 'global',
        config.slug,
        defaultMissing,
        localization.defaultLocale,
      )
    return clean
  }

  /** Refuses changes that would leave no active admin (and lock everyone out). */
  /**
   * With break-glass accounts (`auth.password: { breakGlass }`), other accounts get no password:
   * they couldn't use it. The first account, made before anyone can sign in with a provider, may.
   */
  private async guardPassword(user: Data) {
    if (
      (await this.signIn.rules.current()).password.kind !== 'breakGlass' ||
      (await this.auth.sso.passwordAllowed(user))
    )
      return
    if (!(await this.auth.hasUsers())) return
    throw new ValidationError(USERS, [
      {
        field: 'password',
        message: 'passwords are off: this account signs in with single sign-on',
      },
    ])
  }

  private async guardLastAdmin(id: ID, before: Data, after: Data) {
    const wasAdmin = before.role === 'admin' && before.active !== false
    const staysAdmin = after.role === 'admin' && after.active !== false
    if (!wasAdmin || staysAdmin) return
    const others = await this.db.count({
      collection: USERS,
      where: {
        and: [
          { role: { equals: 'admin' } },
          { active: { not_equals: false } },
          { id: { not_equals: id } },
        ],
      },
    })
    if (others === 0) {
      throw new ValidationError(USERS, [
        { field: 'role', message: 'cannot remove the last active admin' },
      ])
    }
  }

  private async makeSlugsUnique(config: CollectionConfig, data: Data, selfId: ID | undefined) {
    for (const field of config.fields) {
      if (field.type !== 'slug') continue
      // Only among documents with the same value of `uniqueWithin` (e.g. the same parent).
      const scope: Where | undefined =
        field.uniqueWithin === undefined
          ? undefined
          : {
              and: uniqueWithinOf(field).map((name) => ({
                [name]: { equals: data[name] ?? null },
              })),
            }
      const unique = async (path: string, base: string) => {
        let candidate = base
        for (let n = 2; await this.isTaken(config.slug, path, candidate, selfId, scope); n++) {
          candidate = `${base}-${n}`
        }
        return candidate
      }
      const value = data[field.name]
      if (field.localized && value && typeof value === 'object') {
        // Unique per locale: each locale has its own column.
        const map = { ...(value as Data) }
        for (const [locale, slug] of Object.entries(map)) {
          if (typeof slug === 'string' && slug !== '')
            map[locale] = await unique(`${field.name}.${locale}`, slug)
        }
        data[field.name] = map
      } else if (typeof value === 'string' && value !== '') {
        data[field.name] = await unique(field.name, value)
      }
    }
  }

  private async checkUnique(
    config: CollectionConfig,
    data: Data,
    selfId: ID | undefined,
  ): Promise<FieldError[]> {
    const errors: FieldError[] = []
    for (const field of config.fields) {
      const value = data[field.name]
      if (!field.unique || field.type === 'slug' || value === null || value === undefined) continue
      const checks: [path: string, error: string, value: unknown][] =
        field.localized && typeof value === 'object'
          ? Object.entries(value as Data).map(([locale, v]) => [
              `${field.name}.${locale}`,
              locale === this.config.localization?.defaultLocale
                ? field.name
                : `${field.name}.${locale}`,
              v,
            ])
          : [[field.name, field.name, value]]
      // Only among documents with the same value of `uniqueWithin` (e.g. the same tenant).
      const scope: Where | undefined =
        field.uniqueWithin === undefined
          ? undefined
          : {
              and: uniqueWithinOf(field).map((name) => ({
                [name]: { equals: data[name] ?? null },
              })),
            }
      for (const [path, errorField, v] of checks) {
        if (v === null || v === undefined) continue
        if (await this.isTaken(config.slug, path, v, selfId, scope)) {
          errors.push({ field: errorField, message: 'must be unique', rule: 'unique' })
        }
      }
    }
    return errors
  }

  private async isTaken(
    collection: string,
    field: string,
    value: unknown,
    selfId: ID | undefined,
    scope?: Where,
  ) {
    const where: Where = {
      and: [
        { [field]: { equals: value } },
        ...(selfId === undefined ? [] : [{ id: { not_equals: selfId } }]),
        ...(scope ? [scope] : []),
      ],
    }
    return (await this.db.count({ collection, where })) > 0
  }

  /**
   * What folder keys are unique within for a call (`uniqueWithin` of the `key` field of media
   * folders, e.g. the tenant): the value a folder made by this call would get from its hooks.
   */
  private async folderScope(
    guard: Pick<Guard, 'user' | 'context'>,
  ): Promise<Record<string, unknown>> {
    return this.uniqueScope(MEDIA_FOLDERS, 'key', guard)
  }

  /**
   * Where a unique field's values must differ for a call (`uniqueWithin`, e.g. the tenant): the
   * value a document created by this call would get there from its hooks, as `{ [field]: value }`;
   * `{}` when the field is unique everywhere. For finding documents by such a field, e.g. a page
   * by its path in the current tenant.
   */
  async uniqueScope(
    collection: string,
    field: string,
    options: Pick<AccessOptions, 'user' | 'context'> = {},
  ): Promise<Record<string, unknown>> {
    const config = this.config.collections.find((c) => c.slug === collection)
    const target = config?.fields.find((f) => f.name === field)
    const within = target ? uniqueWithinOf(target) : []
    if (!config || within.length === 0) return {}
    const guard = {
      enforce: false,
      user: options.user ?? null,
      context: options.context ?? NO_CONTEXT,
    }
    // Hooks that need more than an empty document leave the scope unknown.
    const data = await this.transform(
      config.hooks?.beforeValidate,
      'data',
      { ...this.hookArgs(config, guard), operation: 'create' },
      {},
    ).catch(() => ({}) as Data)
    return Object.fromEntries(within.map((name) => [name, data[name] ?? null]))
  }

  /**
   * @internal The id of the media folder with this key (`folder` of upload fields), made when
   * needed; `null` when the call has no scope to make it in (e.g. all tenants) and none exists.
   */
  async keyedFolder(key: string, options: AccessOptions = {}): Promise<ID | null> {
    const scope = await this.folderScope(guardOf(options))
    const complete = Object.values(scope).every((v) => v !== null && v !== undefined)
    return this.folders.keyed(key, scope, complete)
  }

  /** Each reference is one its relationship's `filterOptions` allow. */
  private async checkFilterOptions(
    references: readonly Reference[],
    selfId: ID | undefined,
    guard: Pick<Guard, 'user' | 'context'>,
  ): Promise<FieldError[]> {
    const errors: FieldError[] = []
    const cms = this as unknown as EasyCMS
    const { user, context } = guard
    // By field and collection: a relationship to several collections filters each its own way.
    const allowed = new Map<FilterOptions, Map<string, Where | true>>()
    for (const ref of references) {
      const filter = ref.filterOptions
      if (!filter) continue
      const byCollection = allowed.get(filter) ?? new Map<string, Where | true>()
      allowed.set(filter, byCollection)
      if (!byCollection.has(ref.collection))
        byCollection.set(
          ref.collection,
          await filter({ id: selfId, relationTo: ref.collection, user, cms, context }),
        )
      const where = byCollection.get(ref.collection) as Where | true
      if (where === true) continue
      const target = this.config.collections.find((c) => c.slug === ref.collection)
      const localization = this.config.localization
      const scoped = target
        ? this.whereFor(target, where, localization ? { locale: localization.defaultLocale } : {})
        : where
      const count = await this.db.count({
        collection: ref.collection,
        where: { and: [{ id: { equals: ref.id } }, ...(scoped ? [scoped] : [])] },
      })
      if (count === 0)
        errors.push({ field: ref.field, message: 'is not one of the allowed choices' })
    }
    return errors
  }

  private async checkReferences(
    references: readonly Reference[],
    guard: Pick<Guard, 'user' | 'context'>,
  ): Promise<FieldError[]> {
    const byCollection = new Map<string, Reference[]>()
    const errors: FieldError[] = []
    for (const ref of references) {
      const target = this.config.collections.find((c) => c.slug === ref.collection)
      // A link in rich text needs a collection whose documents have a URL (#326).
      if (ref.link && (!target || INTERNAL_COLLECTIONS.has(ref.collection))) {
        errors.push({
          field: ref.field,
          message: `links to "${ref.collection}", which is not a collection`,
        })
        continue
      }
      if (ref.link && typeof target?.preview !== 'function') {
        errors.push({
          field: ref.field,
          message: `links to "${ref.collection}", whose documents have no URL (set its preview)`,
        })
        continue
      }
      // `media` is checked once it exists (M5).
      if (!target) continue
      byCollection.set(ref.collection, [...(byCollection.get(ref.collection) ?? []), ref])
    }
    for (const [collection, refs] of byCollection) {
      const found = await this.db.findByIds({
        collection,
        ids: [...new Set(refs.map((r) => r.id))],
      })
      const byId = new Map(found.map((d) => [d.id, d]))
      for (const ref of refs) {
        const doc = byId.get(ref.id)
        if (!doc) {
          errors.push({ field: ref.field, message: `${collection} ${ref.id} does not exist` })
          continue
        }
        // An upload's `mimeTypes`: a gallery of images takes no PDF.
        const type = typeof doc.mimeType === 'string' ? doc.mimeType : ''
        if (ref.mimeTypes && !mimeAllowedBy(type, ref.mimeTypes)) {
          const images = ref.mimeTypes.every((t) => t.toLowerCase() === 'image/*')
          errors.push({
            field: ref.field,
            message: images
              ? `must be an image (${doc.filename ?? ref.id} is ${type || 'not one'})`
              : `must be ${ref.mimeTypes.join(', ')} (${doc.filename ?? ref.id} is ${type || 'unknown'})`,
          })
        }
        // `folderOnly`: a file from that folder or one inside it.
        if (
          ref.folderOnly &&
          this.folders.enabled &&
          !(await this.folders.inKeyed(
            ref.folderOnly,
            (doc.folder as ID | null | undefined) ?? null,
            await this.folderScope(guard),
          ))
        )
          errors.push({
            field: ref.field,
            message: `must be a file from the "${ref.folderOnly}" folder (${doc.filename ?? ref.id} is not)`,
          })
      }
    }
    return errors
  }
}

/** A document as live preview shows it, and the page to show it on. */
export interface LivePreview<T> {
  readonly doc: T
  /** From the collection's `preview` function; `null` without one. */
  readonly url: string | null
}

/** A published document shown with its newer draft's content. */
function draftOf(doc: RawDocument, version: Version): RawDocument {
  return {
    ...version.data,
    id: doc.id,
    createdAt: doc.createdAt,
    updatedAt: version.createdAt,
    status: 'draft',
  } as RawDocument
}

/** Restricts reads to published documents unless drafts were asked for. */
function draftWhere(
  config: CollectionConfig | GlobalConfig,
  draft: boolean | undefined,
  where: Where | undefined,
) {
  if (!config.drafts || draft) return where
  return andWhere(where, { status: { equals: 'published' } })
}

type SharpFactory = (input: Uint8Array) => {
  rotate(): ReturnType<SharpFactory>
  resize(options: Record<string, unknown>): ReturnType<SharpFactory>
  toBuffer(options: {
    resolveWithObject: true
  }): Promise<{ data: Uint8Array; info: { width: number; height: number } }>
}

let sharpModule: Promise<SharpFactory | undefined> | undefined
/** sharp is an optional peer dependency. */
function loadSharp(): Promise<SharpFactory | undefined> {
  sharpModule ??= import('sharp' as string).then(
    (mod: { default: SharpFactory }) => mod.default,
    () => undefined,
  )
  return sharpModule
}

/**
 * Virtual computed fields (ADR-0075) and joins (ADR-0082) have no column: filtering or sorting by
 * one is refused.
 */
function checkVirtualQuery(config: CollectionConfig, paths: readonly string[]) {
  const joins = joinFieldsOf(config)
  if (joins.length > 0)
    for (const path of paths) {
      const name = path.split('.')[0]
      if (joins.some((join) => join.name === name)) throw new QueryError(joinQueryMessage(path))
    }
  if (!hasComputed(config.fields)) return
  for (const path of paths) {
    const field = virtualAlong(config.fields, path)
    if (field) throw new QueryError(virtualQueryMessage(path, field))
  }
}

const NO_CONTEXT: RequestContext = Object.freeze({})

/** Transition effects: retried after these delays, then failed; a claimed one is left alone this long. */
const EFFECT_DELAYS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 12 * 3_600_000]
const EFFECT_LEASE = 5 * 60_000

/** Operations that run on the database's connections for writes (`Database.writing`). */
const WRITES = new Set(['create', 'update', 'delete', 'updateGlobal'])

function withoutContext(permissions: ApiKeyPermissions | undefined): ApiKeyPermissions {
  const { context: _context, ...rest } = permissions ?? {}
  return rest
}

/** `site@3` → `{ slug: 'site', scope: '3' }` (see `globalKey`). */
function splitGlobalKey(key: string): { slug: string; scope?: string } {
  const at = key.indexOf('@')
  return at < 0 ? { slug: key } : { slug: key.slice(0, at), scope: key.slice(at + 1) }
}

function guardOf(options: AccessOptions): Guard {
  return {
    enforce: options.overrideAccess === false,
    user: options.user ?? null,
    context: options.context ?? NO_CONTEXT,
  }
}

/**
 * Whether a read gets drafts: trusted calls and staff (API keys included) when they ask; never
 * visitors or site members (`auth.members`), whatever they ask, as the REST API promises.
 */
function readsDrafts(guard: Guard, draft: boolean | undefined): boolean {
  return draft === true && (!guard.enforce || (guard.user !== null && guard.user.member !== true))
}

function deny(user: AuthUser | null) {
  return user ? new ForbiddenError() : new UnauthorizedError()
}

/** Pulls `password` out of users input and checks it. */
function splitPassword(config: CollectionConfig, raw: Data): { input: Data; password?: string } {
  if (config.slug !== USERS) return { input: raw }
  const { currentPassword: _current, currentCode: _code, ...rest } = raw
  if (!Object.hasOwn(rest, 'password')) return { input: rest }
  const { password, ...input } = rest
  if (password === undefined || password === null || password === '') return { input }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(USERS, [
      { field: 'password', message: `must be at least ${MIN_PASSWORD_LENGTH} characters` },
    ])
  }
  if (COMMON_PASSWORDS.has(password.normalize('NFKC').toLowerCase())) {
    throw new ValidationError(USERS, [
      { field: 'password', message: 'is one of the most common passwords; choose another' },
    ])
  }
  return { input, password }
}

function asObject(data: unknown, name: string): Data {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ValidationError(name, [{ field: '', message: 'data must be an object' }])
  }
  return data as Data
}

/** Collections whose documents are in media folders (`upload.folders`). */
function inFolders(config: ResolvedConfig, collection: string): boolean {
  return config.upload.folders && (collection === MEDIA || collection === MEDIA_FOLDERS)
}

/** The folder a file (`folder`) or folder (`parent`) is put in; `null`: the top level. */
function folderOf(collection: string, data: Record<string, unknown>): ID | null {
  const value = data[collection === MEDIA ? 'folder' : 'parent']
  return value === undefined || value === '' ? null : (value as ID | null)
}

const MAX_LINK = 7 * 24 * 60 * 60
/** How long a browser may take to start sending a file straight to the storage. */
const UPLOAD_URL_SECONDS = 15 * 60
/** How long after `createUpload` it may be completed (a large file can take a while). */
const UPLOAD_TICKET_SECONDS = 24 * 60 * 60
/** Enough of a file to tell its type, Office files included. */
const SNIFF_BYTES = 64 * 1024

/** What `createUpload` signs, for `completeUpload`. */
interface UploadTicket {
  key: string
  private: boolean
  name: string
  size: number
  type: string
  user: ID | null
  /** Unix seconds. */
  expires: number
  data: Record<string, unknown>
}
/** Files one request may move between public and private storage. */
const MAX_FILES_TO_MOVE = 200
/** The row of the globals table that holds when each of the config's `jobs` last ran. */
/**
 * How often a job runs and at what time: what an admin set in Settings → Jobs when the job allows
 * it (`adminSchedule`), else the config's.
 */
export function jobSchedule(
  job: JobConfig,
  row: RawDocument | undefined,
): { every: number | undefined; at: string | undefined; overridden: boolean } {
  const every = row?.everyOverride
  const at = row?.atOverride
  if (job.adminSchedule && (typeof every === 'number' || typeof at === 'string'))
    return {
      every: typeof every === 'number' ? every : undefined,
      at: typeof at === 'string' && at !== '' ? at : undefined,
      overridden: true,
    }
  return { every: job.every, at: job.at, overridden: false }
}

/** When jobs last ran, kept in the globals table (no migration). */
const JOBS_RAN = 'easy-cms:jobs-ran'
/** Where job runs were kept before the `job-runs` collection: read once, when a job has no row. */
const LEGACY_JOB_RUNS = 'easy-cms:jobs'
/** A scheduled job claimed this long ago by a process that never finished it goes back to the queue. */
const JOB_LEASE = 10 * 60_000
/** Waits before trying a scheduled job again after an error that passes (#333). */
const SCHEDULED_RETRY_DELAYS = [1_000, 3_000]

/** `3600`, `'30m'`, `'1h'`, `'7d'` as seconds; at most 7 days. */
function durationSeconds(value: number | string): number {
  const match = typeof value === 'string' ? /^(\d+)\s*([smhd])$/.exec(value.trim()) : null
  const seconds =
    typeof value === 'number'
      ? value
      : match
        ? Number(match[1]) * { s: 1, m: 60, h: 3600, d: 86400 }[match[2] as 's' | 'm' | 'h' | 'd']
        : Number.NaN
  if (!Number.isFinite(seconds) || seconds <= 0)
    throw new QueryError(`expiresIn must be seconds or like '30m', '1h', '7d' (got ${value})`)
  if (seconds > MAX_LINK) throw new QueryError('expiresIn can be at most 7 days')
  return Math.floor(seconds)
}

/** What a cursor belongs to: the collection, filter, sort, locale and drafts it was read with. */
function cursorQuery(
  collection: string,
  where: Where | undefined,
  sort: readonly string[],
  locale: string | undefined,
  draft: boolean,
): string {
  const key = JSON.stringify([collection, where ?? null, sort, locale ?? null, draft])
  return hash('sha256', key, 'base64url').slice(0, 16)
}

/** A cursor: the last row's keys and its query, as base64url JSON. Not secret, only a position. */
function writeCursor(keys: readonly unknown[], query: string): string {
  return toBase64Url({ k: keys, q: query })
}

/** The keys to continue after: `null` for `''`, the first page. */
function readCursor(cursor: string, query: string): unknown[] | null {
  if (cursor === '') return null
  let parsed: unknown
  try {
    parsed = fromBase64Url(cursor)
  } catch {
    throw new QueryError('cursor is not a cursor from this API')
  }
  const { k, q } = (parsed ?? {}) as { k?: unknown; q?: unknown }
  if (!Array.isArray(k) || typeof q !== 'string')
    throw new QueryError('cursor is not a cursor from this API')
  if (q !== query)
    throw new QueryError('cursor was made for another query: keep where, sort and locale the same')
  return k
}
