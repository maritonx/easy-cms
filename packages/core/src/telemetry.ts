import type * as Otel from '@opentelemetry/api'
import { INTERNAL_COLLECTIONS } from './builtins.js'
import type { Database } from './database.js'
import { ConfigError } from './errors.js'
import { setTraceIds } from './logger.js'
import { VERSION } from './version.js'

/** `telemetry` in the config: OpenTelemetry traces and metrics, both on with `true`. */
export interface TelemetryConfig {
  /** Spans for API requests, Local API calls, database calls and background jobs. Default true. */
  readonly traces?: boolean
  /** Request and database durations, job runs and queue sizes. Default true. */
  readonly metrics?: boolean
}

type Attributes = Record<string, string | number | boolean>

/** Queues whose sizes are reported, as `easy_cms.queue.size` with `queue` and `state`. */
export type QueueSizes = Record<string, { pending: number; failed: number }>

/** Database calls that get a span: those of `Database` that take a collection or a global. */
const DB_CALLS = new Set([
  'find',
  'findPage',
  'findAfter',
  'findById',
  'findByIds',
  'count',
  'aggregate',
  'create',
  'update',
  'increment',
  'delete',
  'findGlobal',
  'updateGlobal',
])

/**
 * OpenTelemetry for one CMS (`telemetry` in the config, ADR-0057): spans and metrics through
 * `@opentelemetry/api`, sent wherever the app's own SDK sends them. Spans carry names of
 * collections, routes and operations, never values from queries or documents.
 */
export class Telemetry {
  private readonly tracer: Otel.Tracer | undefined
  private readonly meter: Otel.Meter | undefined
  private readonly httpDuration: Otel.Histogram | undefined
  private readonly dbDuration: Otel.Histogram | undefined
  private readonly jobRuns: Otel.Counter | undefined
  private readonly jobDuration: Otel.Histogram | undefined
  private queues: QueueSizes = {}
  private late = 0

  private constructor(
    private readonly api: typeof Otel,
    traces: boolean,
    metrics: boolean,
  ) {
    this.tracer = traces ? api.trace.getTracer('easy-cms', VERSION) : undefined
    if (metrics) {
      const meter = api.metrics.getMeter('easy-cms', VERSION)
      this.meter = meter
      this.httpDuration = meter.createHistogram('http.server.request.duration', {
        unit: 's',
        description: 'Duration of API requests',
      })
      this.dbDuration = meter.createHistogram('db.client.operation.duration', {
        unit: 's',
        description: 'Duration of database calls',
      })
      this.jobRuns = meter.createCounter('easy_cms.jobs.runs', {
        description: 'Runs of the config’s jobs, by job and result',
      })
      this.jobDuration = meter.createHistogram('easy_cms.jobs.duration', {
        unit: 's',
        description: 'Duration of the config’s jobs',
      })
      meter
        .createObservableGauge('easy_cms.queue.size', {
          description: 'Background work waiting or failed, as of the last job run',
        })
        .addCallback((result) => {
          for (const [queue, sizes] of Object.entries(this.queues))
            for (const state of ['pending', 'failed'] as const)
              result.observe(sizes[state], { queue, state })
        })
      meter
        .createObservableGauge('easy_cms.scheduled.late', {
          description: 'Scheduled publishes more than 10 minutes late, as of the last job run',
        })
        .addCallback((result) => result.observe(this.late))
    }
    if (traces)
      setTraceIds(() => {
        const context = api.trace.getActiveSpan()?.spanContext()
        return context && api.isSpanContextValid(context)
          ? { traceId: context.traceId, spanId: context.spanId }
          : undefined
      })
  }

  /** `undefined` without `telemetry`; throws when `@opentelemetry/api` isn't installed. */
  static async load(config: boolean | TelemetryConfig | undefined): Promise<Telemetry | undefined> {
    if (!config) return undefined
    const { traces = true, metrics = true } = config === true ? {} : config
    if (!traces && !metrics) return undefined
    let api: typeof Otel
    try {
      api = await import('@opentelemetry/api')
    } catch {
      throw new ConfigError([
        {
          path: 'telemetry',
          message: 'needs @opentelemetry/api',
          hint: 'npm install @opentelemetry/api, and set up the OpenTelemetry SDK in your app',
        },
      ])
    }
    return new Telemetry(api, traces, metrics)
  }

  /**
   * For each signal that is on, whether an OpenTelemetry SDK takes it, as of now. Without one,
   * `@opentelemetry/api` hands out no-ops and nothing is sent anywhere (the dashboard says so).
   */
  sdk(): { traces?: boolean; metrics?: boolean } {
    const api = this.api
    const sdk: { traces?: boolean; metrics?: boolean } = {}
    if (this.tracer) {
      // The global tracer provider is a proxy whose delegate stays the API's no-op until an SDK
      // registers (`setGlobalTracerProvider`); tracers handed out before then follow it, so the
      // SDK may start after us. A fresh proxy's delegate is that no-op.
      const provider = api.trace.getTracerProvider() as { getDelegate?: () => unknown }
      const delegate = provider.getDelegate?.() ?? provider
      sdk.traces = delegate !== new api.ProxyTracerProvider().getDelegate()
    }
    // Meters aren't proxied: one got before an SDK registered stays a no-op for good, so the
    // meter we got at load says it, not the global provider now.
    if (this.meter) sdk.metrics = this.meter !== api.createNoopMeter()
    return sdk
  }

  /** Runs `fn` in a span; with traces off, just runs it. Errors mark the span and go on. */
  async span<T>(
    name: string,
    attributes: Attributes,
    fn: (span: Otel.Span | undefined) => Promise<T>,
    kind: 'internal' | 'server' | 'client' = 'internal',
  ): Promise<T> {
    if (!this.tracer) return fn(undefined)
    const spanKind = { internal: 0, server: 1, client: 2 }[kind] as Otel.SpanKind
    return this.active(this.tracer, name, { kind: spanKind, attributes }, fn)
  }

  /**
   * Background work that a request starts and that outlives it (the outbox after a save): a span
   * that starts its own trace, with a link to the active span. Inside the request's trace it
   * would sit under a span that ended long before.
   */
  async detached<T>(name: string, fn: () => Promise<T>): Promise<T> {
    if (!this.tracer) return fn()
    const from = this.api.trace.getActiveSpan()?.spanContext()
    const links = from && this.api.isSpanContextValid(from) ? [{ context: from }] : []
    return this.active(this.tracer, name, { root: true, links }, () => fn())
  }

  /** Runs `fn` in a new active span, which errors mark. */
  private active<T>(
    tracer: Otel.Tracer,
    name: string,
    options: Otel.SpanOptions,
    fn: (span: Otel.Span) => Promise<T>,
  ): Promise<T> {
    return tracer.startActiveSpan(name, options, async (span) => {
      try {
        return await fn(span)
      } catch (error) {
        span.setStatus({ code: this.api.SpanStatusCode.ERROR })
        span.setAttribute('error.type', errorType(error))
        throw error
      } finally {
        span.end()
      }
    })
  }

  /**
   * An API request: a server span when nothing traces it yet (`easy-cms serve`), else a span
   * inside the framework's (Next.js, Nuxt with an SDK).
   */
  async request(method: string, route: string, fn: () => Promise<Response>): Promise<Response> {
    const started = performance.now()
    const kind = this.api.trace.getActiveSpan() ? 'internal' : 'server'
    const attributes = { 'http.request.method': method, 'http.route': route }
    let status = 500
    try {
      return await this.span(
        `easy-cms ${method} ${route}`,
        attributes,
        async (span) => {
          const response = await fn()
          status = response.status
          span?.setAttribute('http.response.status_code', status)
          if (status >= 500) span?.setStatus({ code: this.api.SpanStatusCode.ERROR })
          return response
        },
        kind,
      )
    } finally {
      this.httpDuration?.record((performance.now() - started) / 1000, {
        ...attributes,
        'http.response.status_code': status,
      })
    }
  }

  /** The database with a client span and a duration per call (`db <call> <collection>`). */
  database(db: Database, system: string): Database {
    return new Proxy(db, {
      get: (target, key, receiver) => {
        const value = Reflect.get(target, key, receiver)
        if (typeof key !== 'string' || !DB_CALLS.has(key) || typeof value !== 'function')
          return value
        return (args: { collection?: string; slug?: string }, ...rest: unknown[]) => {
          const name = args?.collection ?? args?.slug ?? ''
          const attributes = {
            'db.system.name': system,
            'db.operation.name': key,
            'db.collection.name': name,
          }
          const started = performance.now()
          return this.span(
            `db ${key} ${name}`,
            attributes,
            () => Promise.resolve(value.call(target, args, ...rest)),
            'client',
          ).finally(() => this.dbDuration?.record((performance.now() - started) / 1000, attributes))
        }
      },
    })
  }

  /** A run of one of the config's jobs, for `easy_cms.jobs.*`. */
  jobRan(name: string, ok: boolean, ms: number): void {
    const attributes = { job: name, result: ok ? 'ok' : 'failed' }
    this.jobRuns?.add(1, attributes)
    this.jobDuration?.record(ms / 1000, { job: name })
  }

  /** Whether the queue gauges are reported (and worth counting for). */
  get measuresQueues(): boolean {
    return this.jobRuns !== undefined
  }

  /** Queue sizes found by the last job run, for the gauges. */
  queuesCounted(queues: QueueSizes, late: number): void {
    this.queues = queues
    this.late = late
  }
}

/** The kind of an error, for `error.type`: its class or code, not its message. */
function errorType(error: unknown): string {
  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && code) return code
    const name = (error as { name?: unknown }).name
    if (typeof name === 'string' && name) return name
  }
  return 'Error'
}

/**
 * The built-in REST routes (rest/handler.ts) as templates, for `routeOf`: add one with each new
 * route, or its requests are named `other`. `:collection` and `:global` match only the config's
 * slugs; any other parameter matches one segment.
 */
const BUILT_IN_ROUTES = [
  // `/users/<action>` too, as before 0.60.
  ...[
    'login',
    'logout',
    'me',
    'init',
    'signup',
    'verify-email',
    'forgot-password',
    'reset-password',
    'first-register',
  ].flatMap((action) => [`/auth/${action}`, `/users/${action}`]),
  '/auth/totp',
  '/auth/totp/setup',
  '/auth/totp/confirm',
  '/auth/totp/recovery-codes',
  '/auth/totp/off',
  '/auth/totp/reset',
  '/auth/identities',
  '/auth/identities/:id',
  '/auth/test',
  '/auth/:provider/login',
  '/auth/:provider/link',
  '/auth/:provider/callback',
  '/jobs/run',
  '/search',
  '/realtime',
  '/api-keys',
  '/admin/status',
  '/admin/backups',
  '/admin/backups/settings',
  '/admin/backups/:id',
  '/admin/backups/:id/download',
  '/admin/email',
  '/admin/email/provider',
  '/admin/email/suppressions',
  '/admin/email/suppressions/:id',
  '/admin/email/log',
  '/admin/email/verify',
  '/admin/email/test',
  '/admin/sign-in',
  '/admin/sign-in/rules',
  '/admin/audit',
  '/admin/audit.csv',
  '/admin/audit/verify',
  '/admin/roles',
  '/admin/roles/:id',
  '/admin/roles/:id/history',
  '/admin/ai',
  '/admin/ai/status',
  '/admin/ai/translate',
  '/admin/ai/alt-text',
  '/admin/integrations',
  '/admin/integrations/:id',
  '/admin/integrations/:id/app',
  '/admin/integrations/:id/authorize',
  '/admin/integrations/:id/callback',
  '/admin/integrations/:id/consent',
  '/admin/integrations/:id/lookup/:name',
  '/admin/integrations/:id/pending/:pending',
  '/admin/integrations/:id/connections',
  '/admin/integrations/:id/connections/:connection',
  '/admin/integrations/:id/connections/:connection/test',
  '/admin/integrations/:id/webhook/:token',
  '/admin/deliveries',
  '/admin/deliveries/:kind',
  '/admin/deliveries/:kind/retry',
  '/admin/deliveries/:kind/:id',
  '/admin/deliveries/:kind/:id/retry',
  '/admin/jobs',
  '/admin/jobs/run',
  '/admin/jobs/:name',
  '/admin/jobs/outbox/:id',
  '/admin/jobs/scheduled/:id',
  '/admin/jobs/tasks/retry-failed',
  '/admin/jobs/tasks/:id/retry',
  '/admin/jobs/tasks/:id/cancel',
  '/admin/jobs/workflows/retry-failed',
  '/admin/jobs/workflows/:id/retry',
  '/admin/jobs/workflows/:id/cancel',
  '/admin/ui/schema',
  '/admin/ui/dashboard',
  '/admin/ui/counts',
  '/admin/ui/search',
  '/admin/ui/scheduled',
  '/admin/ui/bulk',
  '/admin/ui/sso',
  '/admin/ui/block-summaries',
  '/admin/ui/media-usage',
  '/admin/ui/modules/:name',
  '/admin/ui/css/:file',
  '/admin/ui/total/:collection',
  '/admin/ui/owned/:collection',
  '/admin/ui/access/:collection/:id',
  '/admin/ui/views/:collection',
  '/admin/ui/views/:collection/default',
  '/admin/ui/views/:collection/:id',
  '/media/file/:name',
  '/media/private/:name',
  '/media/uploads',
  '/media/uploads/complete',
  '/globals/:global',
  ...['', '/:id', '/:id/restore'].map((rest) => `/globals/:global/versions${rest}`),
  '/globals/:global/schedule',
  '/globals/:global/schedule/:id',
  ...['compute', 'preview', 'unpublish', 'discard-draft'].map((a) => `/globals/:global/${a}`),
  '/:collection',
  '/:collection/:id',
  '/:collection/export.csv',
  '/:collection/compute',
  '/:collection/preview',
  '/:collection/bulk',
  '/:collection/bulk/:id',
  '/:collection/bulk/:id/cancel',
  '/:collection/actions/:name',
  '/:collection/list-actions/:name',
  '/:collection/:id/transitions',
  '/:collection/:id/transitions/:name',
  '/:collection/:id/actions/:name',
  '/:collection/:id/password-link',
  ...['', '/:id', '/:id/restore'].map((rest) => `/:collection/:id/versions${rest}`),
  '/:collection/:id/schedule',
  '/:collection/:id/schedule/:id',
  ...['compute', 'preview', 'unpublish', 'discard-draft'].map((a) => `/:collection/:id/${a}`),
]

/** More fixed segments first: `/:collection/bulk` before `/:collection/:id`. */
const ROUTES = BUILT_IN_ROUTES.map((route) => {
  const parts = route.split('/').slice(1)
  return { route, parts, fixed: parts.filter((p) => !p.startsWith(':')).length }
}).sort((a, b) => b.fixed - a.fixed)

/** What `:collection` and `:global` may be: the config's slugs. */
export interface RouteSlugs {
  readonly collections: readonly { readonly slug: string }[]
  readonly globals: readonly { readonly slug: string }[]
}

/**
 * The built-in route of a path under the API (its decoded segments) as a template, e.g.
 * `/:collection/:id`; `undefined` when none has it. Spans and metrics then have a few names, and
 * never a value from the path: no ids or emails, and no new series for each made-up URL.
 */
export function routeOf(segments: readonly string[], slugs: RouteSlugs): string | undefined {
  const fits = (part: string, segment: string) => {
    if (part === ':collection')
      return !INTERNAL_COLLECTIONS.has(segment) && slugs.collections.some((c) => c.slug === segment)
    if (part === ':global') return slugs.globals.some((g) => g.slug === segment)
    return part.startsWith(':') || part === segment
  }
  return ROUTES.find(
    ({ parts }) =>
      parts.length === segments.length && parts.every((part, i) => fits(part, segments[i] ?? '')),
  )?.route
}
