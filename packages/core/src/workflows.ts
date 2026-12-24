// Durable workflows (ADR-0077, #514): a function that runs over minutes or days, its steps kept in
// the database. A run is replayed from the start each time it advances; finished steps return what
// they returned before, so work is never done twice and a restart loses nothing. Runs advance as
// tasks of the task queue (#513): its leases, retries and times to run.
import { WORKFLOW_EVENTS, WORKFLOW_RUNS, WORKFLOW_STEPS } from './builtins.js'
import type { Config } from './config.js'
import type { Database, RawDocument } from './database.js'
import { ERROR_KIND, errorText, NotFoundError, QueryError, SharedError } from './errors.js'
import type { EasyCMS } from './local-api.js'
import type { Logger } from './logger.js'
import { randomUUID } from './runtime/crypto.js'
import { durationMs, NonRetryableError, type TaskConfig } from './task-queue.js'

type Data = Record<string, unknown>
type MaybePromise<T> = T | Promise<T>

/** The internal task that advances runs. */
export const WORKFLOW_TASK = 'easy-cms:workflow'

/** What a workflow's `run` gets. */
export interface WorkflowArgs<I = unknown> {
  readonly input: I
  readonly step: WorkflowStep
  readonly cms: EasyCMS
  /** The run's id (`start`'s `id`, or a random one). */
  readonly runId: string
}

/** The steps a workflow takes; each is kept, and replays return what it gave the first time. */
export interface WorkflowStep {
  /**
   * Runs `fn` once and keeps its result (JSON). A throw retries the step later (`retries`, default
   * 5; 1m, 5m, 30m, 2h, 12h); `NonRetryableError`, or the last retry, throws `StepFailedError`
   * into the workflow, where you may catch it (to undo what was done) or let the run fail.
   */
  run<T>(name: string, fn: () => MaybePromise<T>, options?: { retries?: number }): Promise<T>
  /** Waits (`'10m'`, `'2h'`, `'3d'`, or milliseconds) without holding a process. */
  sleep(name: string, duration: number | string): Promise<void>
  /**
   * Waits for `cms.workflows.sendEvent(event, payload)` whose payload has `match`'s values, and
   * returns the payload; `null` once `timeout` passes. An event sent before the run got here
   * (after it started) counts. An event goes to one wait of a run: a second wait for the same
   * event takes another one, the oldest first.
   */
  waitForEvent<T = Data>(
    event: string,
    options?: { match?: Data; timeout?: number | string },
  ): Promise<T | null>
  /** The time, kept like a step so a replay gets the same (use instead of `new Date()`). */
  now(): Promise<Date>
  /** A random number in [0, 1), kept like a step (use instead of `Math.random()`). */
  random(): Promise<number>
}

/** A workflow (`workflows` in the config), made with `defineWorkflow`. */
export interface WorkflowConfig<I = unknown, N extends string = string> {
  /** Unique (with `version`), e.g. `order-checkout`. */
  readonly name: N
  /**
   * Starts at 1. New runs use the highest; a run keeps the version it started with, and replays
   * with that one's `run` while the config still has it. Raise it when steps change order.
   */
  readonly version?: number
  readonly run: (args: WorkflowArgs<I>) => MaybePromise<unknown>
}

/**
 * A workflow for `workflows` in the config. Type its input on `run`'s argument, so
 * `cms.workflows.start` checks it: `run: async ({ input, step }: WorkflowArgs<{ orderId: number }>) => …`.
 */
export function defineWorkflow<const N extends string, I = unknown>(
  workflow: WorkflowConfig<I, N>,
): WorkflowConfig<I, N> {
  return workflow
}

/** A step that failed for good, thrown into the workflow: catch it to undo, or let the run fail. */
export class StepFailedError extends SharedError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'StepFailedError'

  constructor(
    readonly step: string,
    message: string,
  ) {
    super(`Step "${step}" failed: ${message}`)
    this.name = 'StepFailedError'
  }
}

export type WorkflowStatus =
  | 'pending'
  | 'running'
  | 'sleeping'
  | 'waiting'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'needs_attention'

export interface WorkflowStepRecord {
  readonly seq: number
  readonly name: string
  readonly kind: 'run' | 'sleep' | 'event' | 'value'
  /** `waiting`: a sleep or an event not here yet; `retrying`: failed, to run again. */
  readonly status: 'done' | 'failed' | 'waiting' | 'retrying'
  readonly output: unknown
  readonly error: string | null
  readonly attempts: number
  /** When a sleep ends, or a wait for an event times out. */
  readonly until: string | null
  readonly updatedAt: string
}

export interface WorkflowRunRecord {
  readonly id: string
  readonly name: string
  readonly version: number
  readonly status: WorkflowStatus
  readonly input: unknown
  readonly output: unknown
  readonly error: string | null
  /** The event a waiting run waits for. */
  readonly waitingFor: string | null
  /** When a sleeping or retrying run goes on (or a wait times out). */
  readonly wakeAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
  readonly finishedAt: string | null
}

/** Retries of a step after it first fails, and their delays (the last repeats). */
const STEP_RETRIES = 5
const STEP_BACKOFF = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 12 * 3_600_000]
/** A run advancing is left alone this long, in case its process stops. */
const LEASE = 5 * 60_000
/** Events are kept this long, for runs that get to their wait later. */
const EVENT_TTL = 7 * 86_400_000
/** The largest result a step keeps, and the largest input, as JSON. */
const MAX_JSON = 256 * 1024

const FINISHED: readonly WorkflowStatus[] = ['completed', 'failed', 'cancelled']

/** Asks the run to stop here and go on later. */
class Suspend {
  constructor(
    readonly status: 'pending' | 'sleeping' | 'waiting',
    readonly wakeAt: string | null,
    readonly waitingFor: string | null = null,
  ) {}
}

/** The code took another path than the recorded steps (e.g. a deploy reordered them). */
class Mismatch extends Error {
  constructor(
    readonly seq: number,
    message: string,
  ) {
    super(message)
  }
}

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)

function json(value: unknown, what: string): string {
  const out = JSON.stringify(value === undefined ? null : value)
  if (new TextEncoder().encode(out).length > MAX_JSON)
    throw new QueryError(
      `${what} is over ${MAX_JSON / 1024} KB as JSON: keep it in a file and pass its id`,
    )
  return out
}

function parse(value: unknown): unknown {
  if (typeof value !== 'string') return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/** Whether `payload` has every value of `match` (compared as JSON). */
const matches = (payload: unknown, match: Data | undefined) =>
  !match ||
  (typeof payload === 'object' &&
    payload !== null &&
    Object.entries(match).every(
      ([key, value]) => JSON.stringify((payload as Data)[key]) === JSON.stringify(value),
    ))

function runOf(row: RawDocument): WorkflowRunRecord {
  return {
    id: String(row.runId),
    name: String(row.name),
    version: Number(row.version ?? 1),
    status: row.status as WorkflowStatus,
    input: parse(row.input),
    output: parse(row.output),
    error: text(row.error),
    waitingFor: text(row.waitingFor),
    wakeAt: text(row.wakeAt),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt),
    finishedAt: text(row.finishedAt),
  }
}

function stepOf(row: RawDocument): WorkflowStepRecord {
  return {
    seq: Number(row.seq),
    name: String(row.name),
    kind: row.kind as WorkflowStepRecord['kind'],
    status: row.status as WorkflowStepRecord['status'],
    output: parse(row.output),
    error: text(row.error),
    attempts: Number(row.attempts ?? 0),
    until: text(row.until),
    updatedAt: String(row.updatedAt),
  }
}

/** The internal task that advances a run: added to `tasks` when the config has workflows. */
export const workflowTask: TaskConfig<{ runId: string }> = {
  name: WORKFLOW_TASK,
  run: ({ payload, cms, now }) => cms.workflows.advance(payload.runId, now),
}

/**
 * `cms.workflows`: start runs of the config's `workflows`, send them events, look at, cancel and
 * retry them.
 */
export class Workflows {
  constructor(
    private readonly db: Database,
    private readonly workflows: readonly WorkflowConfig<never>[],
    private readonly logger: Logger,
    private readonly cms: () => EasyCMS,
    private readonly retentionDays: number,
  ) {}

  private latest(name: string): WorkflowConfig<never> {
    const versions = this.workflows.filter((w) => w.name === name)
    if (versions.length === 0)
      throw new QueryError(`No workflow named "${name}" (workflows in the config)`)
    return versions.reduce((a, b) => ((b.version ?? 1) > (a.version ?? 1) ? b : a))
  }

  private async row(runId: string): Promise<RawDocument | null> {
    const { docs } = await this.db.find({
      collection: WORKFLOW_RUNS,
      where: { runId: { equals: runId } },
      sort: ['id'],
      limit: 1,
      page: 1,
    })
    return docs[0] ?? null
  }

  /** Advances a run after `delay` ms (now by default): a task of the queue. */
  private schedule(runId: string, at?: string | null) {
    return this.cms().jobs.enqueue(
      WORKFLOW_TASK as never,
      { runId } as never,
      at ? { runAt: at } : {},
    )
  }

  /**
   * Starts a run of the workflow's latest version. `id` names it and makes starting idempotent:
   * the same id gives the run already there. Inside `cms.transaction` it starts once it commits.
   */
  async start(
    name: string,
    input?: unknown,
    options: { id?: string } = {},
  ): Promise<WorkflowRunRecord> {
    const workflow = this.latest(name)
    const runId = options.id ?? randomUUID()
    const existing = await this.row(runId)
    if (existing) return runOf(existing)
    const stamp = new Date().toISOString()
    let row: RawDocument
    try {
      row = await this.db.create({
        collection: WORKFLOW_RUNS,
        data: {
          runId,
          name,
          version: workflow.version ?? 1,
          status: 'pending',
          input: json(input, 'The input'),
          output: null,
          error: null,
          waitingFor: null,
          wakeAt: null,
          leaseUntil: null,
          attentionAt: null,
          finishedAt: null,
          createdAt: stamp,
          updatedAt: stamp,
        },
      })
    } catch (error) {
      // Started at the same moment elsewhere, with the same id.
      const raced = await this.row(runId)
      if (raced) return runOf(raced)
      throw error
    }
    await this.schedule(runId)
    return runOf(row)
  }

  async get(runId: string): Promise<(WorkflowRunRecord & { steps: WorkflowStepRecord[] }) | null> {
    const row = await this.row(runId)
    if (!row) return null
    return { ...runOf(row), steps: (await this.stepRows(runId)).map(stepOf) }
  }

  /** The latest runs first, of one workflow or status if given (at most `limit`, default 100). */
  async list(
    options: {
      name?: string
      status?: WorkflowStatus | readonly WorkflowStatus[]
      limit?: number
    } = {},
  ): Promise<WorkflowRunRecord[]> {
    const where = [
      ...(options.name ? [{ name: { equals: options.name } }] : []),
      ...(options.status ? [{ status: { in: [options.status].flat() } }] : []),
    ]
    const { docs } = await this.db.find({
      collection: WORKFLOW_RUNS,
      where: where.length ? { and: where } : undefined,
      sort: ['-id'],
      limit: Math.max(1, Math.min(500, Math.trunc(options.limit ?? 100))),
      page: 1,
    })
    return docs.map(runOf)
  }

  /**
   * Sends an event: runs waiting for it (with a matching payload) go on. Kept 7 days, for runs
   * that get to their wait later. Returns how many waiting runs it woke.
   */
  async sendEvent(event: string, payload: Data = {}): Promise<number> {
    const now = new Date()
    await this.db.create({
      collection: WORKFLOW_EVENTS,
      data: {
        name: event,
        payload: json(payload, 'The event'),
        expiresAt: new Date(now.getTime() + EVENT_TTL).toISOString(),
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    })
    const { docs } = await this.db.find({
      collection: WORKFLOW_RUNS,
      where: { and: [{ status: { equals: 'waiting' } }, { waitingFor: { equals: event } }] },
      sort: ['id'],
      limit: 0,
      page: 1,
    })
    for (const row of docs) await this.schedule(String(row.runId))
    return docs.length
  }

  /** Stops a run that hasn't finished; `false` when it has. */
  async cancel(runId: string): Promise<boolean> {
    const row = await this.row(runId)
    if (!row) throw new NotFoundError(WORKFLOW_RUNS, runId)
    if (FINISHED.includes(row.status as WorkflowStatus)) return false
    const stamp = new Date().toISOString()
    return (
      (await this.db.update({
        collection: WORKFLOW_RUNS,
        id: row.id,
        data: { ...row, status: 'cancelled', finishedAt: stamp, wakeAt: null, updatedAt: stamp },
        where: { status: { equals: row.status as string } },
      })) !== null
    )
  }

  /**
   * Runs a failed run, or one that needs attention, again from where it stopped: the failed step
   * runs again; for one whose code changed, the steps from where it went another way run with the
   * code as it is now. `false` for other runs.
   */
  async retry(runId: string): Promise<boolean> {
    const row = await this.row(runId)
    if (!row) throw new NotFoundError(WORKFLOW_RUNS, runId)
    if (row.status !== 'failed' && row.status !== 'needs_attention') return false
    const steps = await this.stepRows(runId)
    const from = row.status === 'needs_attention' ? Number(row.attentionAt ?? Infinity) : Infinity
    for (const step of steps)
      if (step.status === 'failed' || Number(step.seq) >= from)
        await this.db.delete({ collection: WORKFLOW_STEPS, id: step.id })
    const stamp = new Date().toISOString()
    const latest = this.workflows.some(
      (w) => w.name === row.name && (w.version ?? 1) === Number(row.version),
    )
      ? Number(row.version)
      : (this.latest(String(row.name)).version ?? 1)
    const done =
      (await this.db.update({
        collection: WORKFLOW_RUNS,
        id: row.id,
        data: {
          ...row,
          status: 'pending',
          version: latest,
          error: null,
          attentionAt: null,
          finishedAt: null,
          updatedAt: stamp,
        },
        where: { status: { equals: row.status as string } },
      })) !== null
    if (done) await this.schedule(runId)
    return done
  }

  /** How many runs are in each state that needs looking at, for Settings → Jobs. */
  async counts(): Promise<{ active: number; failed: number; attention: number }> {
    const count = (status: WorkflowStatus[]) =>
      this.db.count({ collection: WORKFLOW_RUNS, where: { status: { in: status } } })
    return {
      active: await count(['pending', 'running', 'sleeping', 'waiting']),
      failed: await count(['failed']),
      attention: await count(['needs_attention']),
    }
  }

  private async stepRows(runId: string): Promise<RawDocument[]> {
    return (
      await this.db.find({
        collection: WORKFLOW_STEPS,
        where: { runId: { equals: runId } },
        sort: ['seq'],
        limit: 0,
        page: 1,
      })
    ).docs
  }

  /** How many events of this name were sent since `since`. */
  private countEventsSince(event: string, since: string) {
    return this.db.count({
      collection: WORKFLOW_EVENTS,
      where: { and: [{ name: { equals: event } }, { createdAt: { gte: since } }] },
    })
  }

  /** The events of this name sent since `since`, oldest first: id, payload and payload as JSON. */
  private async eventsSince(event: string, since: string) {
    const { docs } = await this.db.find({
      collection: WORKFLOW_EVENTS,
      where: { and: [{ name: { equals: event } }, { createdAt: { gte: since } }] },
      sort: ['id'],
      limit: 500,
      page: 1,
    })
    return docs.map((row) => {
      const payload = parse(row.payload)
      return { id: String(row.id), payload, json: JSON.stringify(payload) }
    })
  }

  /**
   * Advances a run (what its task does): replays it, running the next steps, until it finishes or
   * waits. A run another process is advancing is left alone.
   */
  async advance(runId: string, now: Date = new Date()): Promise<void> {
    const row = await this.row(runId)
    if (!row) return
    const status = row.status as WorkflowStatus
    const lease = text(row.leaseUntil)
    const free =
      status === 'pending' ||
      status === 'sleeping' ||
      status === 'waiting' ||
      (status === 'running' && (!lease || lease <= now.toISOString()))
    if (!free) return
    const claimed = await this.db.update({
      collection: WORKFLOW_RUNS,
      id: row.id,
      data: {
        ...row,
        status: 'running',
        leaseUntil: new Date(now.getTime() + LEASE).toISOString(),
        updatedAt: now.toISOString(),
      },
      where: {
        and: [{ status: { equals: status } }, { updatedAt: { equals: row.updatedAt as string } }],
      },
    })
    if (!claimed) return
    const finish = (data: Data) =>
      this.db.update({
        collection: WORKFLOW_RUNS,
        id: row.id,
        data: { ...claimed, ...data, leaseUntil: null, updatedAt: new Date().toISOString() },
      })
    const workflow = this.workflows.find(
      (w) => w.name === row.name && (w.version ?? 1) === Number(row.version),
    )
    if (!workflow) {
      await finish({
        status: 'needs_attention',
        attentionAt: 0,
        error: `Version ${String(row.version)} of "${String(row.name)}" is no longer in the config: retry to run it with the latest`,
      })
      return
    }
    // By position: a run's steps are recorded in the order the code takes them.
    const steps = new Map((await this.stepRows(runId)).map((r) => [Number(r.seq), r]))
    const createdAt = String(row.createdAt)
    /** The events waits took while advancing this time, by step position. */
    const took = new Map<number, string>()
    /** How many events of each name there were when a wait looked (before it read them). */
    const seen = new Map<string, number>()
    let seq = 0
    let suspended: Suspend | undefined
    const suspend = (s: Suspend): never => {
      suspended ??= s
      throw suspended
    }
    const save = async (at: number, kind: string, name: string, data: Data) => {
      const found = steps.get(at)
      const stamp = new Date().toISOString()
      if (found) {
        const updated = { ...found, ...data, updatedAt: stamp }
        await this.db.update({ collection: WORKFLOW_STEPS, id: found.id, data: updated })
        steps.set(at, updated as RawDocument)
      } else {
        const created = await this.db.create({
          collection: WORKFLOW_STEPS,
          data: {
            runId,
            seq: at,
            name,
            kind,
            status: 'waiting',
            output: null,
            error: null,
            attempts: 0,
            until: null,
            ...data,
            createdAt: stamp,
            updatedAt: stamp,
          },
        })
        steps.set(at, created)
      }
    }
    /** The step recorded at this position, checked against the code's. */
    const recorded = (name: string, kind: string) => {
      if (suspended) throw suspended
      const at = seq++
      const found = steps.get(at)
      if (found && (found.name !== name || found.kind !== kind))
        throw new Mismatch(
          at,
          `Step ${at + 1} is "${String(found.name)}" in this run but "${name}" in the code now: the steps changed. Retry to go on with the code as it is, or cancel`,
        )
      return { at, found }
    }

    const step: WorkflowStep = {
      run: async <T>(
        name: string,
        fn: () => MaybePromise<T>,
        options: { retries?: number } = {},
      ) => {
        const { at, found } = recorded(name, 'run')
        if (found?.status === 'done') return parse(found.output) as T
        if (found?.status === 'failed') throw new StepFailedError(name, String(found.error ?? ''))
        try {
          const result = await fn()
          await save(at, 'run', name, {
            status: 'done',
            output: json(result, `The result of step "${name}"`),
            error: null,
          })
          return result
        } catch (error) {
          const message = errorText(error, 1000)
          const attempts = Number(found?.attempts ?? 0) + 1
          const retries = options.retries ?? STEP_RETRIES
          this.logger.error(`Workflow ${String(row.name)} (${runId}), step ${name}: ${message}`, {
            error,
          })
          if (error instanceof NonRetryableError || attempts > retries) {
            await save(at, 'run', name, {
              status: 'failed',
              attempts,
              error: message,
            })
            throw new StepFailedError(name, message)
          }
          const delay = STEP_BACKOFF[Math.min(attempts - 1, STEP_BACKOFF.length - 1)] as number
          await save(at, 'run', name, {
            status: 'retrying',
            attempts,
            error: message,
          })
          return suspend(new Suspend('pending', new Date(now.getTime() + delay).toISOString()))
        }
      },
      sleep: async (name: string, duration: number | string) => {
        const { at, found } = recorded(name, 'sleep')
        if (found?.status === 'done') return
        const until =
          text(found?.until) ?? new Date(now.getTime() + durationMs(duration)).toISOString()
        if (until <= now.toISOString()) {
          await save(at, 'sleep', name, { status: 'done', until })
          return
        }
        if (!found) await save(at, 'sleep', name, { status: 'waiting', until })
        suspend(new Suspend('sleeping', until))
      },
      waitForEvent: async <T = Data>(
        event: string,
        options: { match?: Data; timeout?: number | string } = {},
      ) => {
        const { at, found } = recorded(event, 'event')
        if (found?.status === 'done') return parse(found.output) as T | null
        // An event goes to one wait of a run. Each earlier wait for this event that got one took
        // the oldest matching event not taken before it: the oldest with the payload it kept.
        seen.set(event, await this.countEventsSince(event, createdAt))
        const events = await this.eventsSince(event, createdAt)
        const taken = new Set(took.values())
        for (const [position, earlier] of [...steps].sort(([a], [b]) => a - b)) {
          if (position >= at || took.has(position)) continue
          if (earlier.kind !== 'event' || earlier.name !== event || earlier.status !== 'done')
            continue
          const kept = parse(earlier.output)
          if (kept === null) continue // timed out
          const same = JSON.stringify(kept)
          const one = events.find((e) => !taken.has(e.id) && e.json === same)
          if (one) taken.add(one.id)
        }
        const next = events.find((e) => !taken.has(e.id) && matches(e.payload, options.match))
        if (next) {
          took.set(at, next.id)
          await save(at, 'event', event, { status: 'done', output: next.json })
          return next.payload as T
        }
        const until =
          text(found?.until) ??
          (options.timeout === undefined
            ? null
            : new Date(now.getTime() + durationMs(options.timeout)).toISOString())
        if (until && until <= now.toISOString()) {
          await save(at, 'event', event, { status: 'done', output: 'null', until })
          return null
        }
        if (!found) await save(at, 'event', event, { status: 'waiting', until })
        return suspend(new Suspend('waiting', until, event))
      },
      now: async () => {
        const { at, found } = recorded('now', 'value')
        if (found?.status === 'done') return new Date(String(parse(found.output)))
        const value = new Date()
        await save(at, 'value', 'now', {
          status: 'done',
          output: JSON.stringify(value.toISOString()),
        })
        return value
      },
      random: async () => {
        const { at, found } = recorded('random', 'value')
        if (found?.status === 'done') return Number(parse(found.output))
        const value = Math.random()
        await save(at, 'value', 'random', { status: 'done', output: JSON.stringify(value) })
        return value
      },
    }

    try {
      const output = await workflow.run({
        input: parse(row.input) as never,
        step,
        cms: this.cms(),
        runId,
      })
      // The code caught the request to stop: it still stops.
      if (suspended) throw suspended
      await finish({
        status: 'completed',
        output: json(output, 'The result'),
        error: null,
        waitingFor: null,
        wakeAt: null,
        finishedAt: new Date().toISOString(),
      })
    } catch (error) {
      const stop = suspended ?? (error instanceof Suspend ? error : undefined)
      if (stop) {
        await finish({
          status: stop.status,
          wakeAt: stop.wakeAt,
          waitingFor: stop.waitingFor,
        })
        if (stop.wakeAt) await this.schedule(runId, stop.wakeAt)
        // An event sent after the wait looked, but before the run was saved as waiting, found no
        // waiting run to wake (`sendEvent` saves the event first, then looks): go on again.
        if (
          stop.waitingFor &&
          (await this.countEventsSince(stop.waitingFor, createdAt)) >
            (seen.get(stop.waitingFor) ?? Infinity)
        )
          await this.schedule(runId)
        return
      }
      if (error instanceof Mismatch) {
        await finish({ status: 'needs_attention', attentionAt: error.seq, error: error.message })
        return
      }
      const message = errorText(error, 1000)
      if (!(error instanceof StepFailedError))
        this.logger.error(`Workflow ${String(row.name)} (${runId}): ${message}`, { error })
      await finish({
        status: 'failed',
        error: message,
        wakeAt: null,
        waitingFor: null,
        finishedAt: new Date().toISOString(),
      })
    }
  }

  /** Removes finished runs (and their steps) older than the retention, and expired events. */
  async prune(now: Date = new Date()): Promise<void> {
    const before = new Date(now.getTime() - this.retentionDays * 86_400_000).toISOString()
    const { docs } = await this.db.find({
      collection: WORKFLOW_RUNS,
      where: { and: [{ status: { in: [...FINISHED] } }, { finishedAt: { lt: before } }] },
      sort: ['id'],
      limit: 200,
      page: 1,
    })
    for (const run of docs) {
      for (const step of await this.stepRows(String(run.runId)))
        await this.db.delete({ collection: WORKFLOW_STEPS, id: step.id })
      await this.db.delete({ collection: WORKFLOW_RUNS, id: run.id })
    }
    const expired = await this.db.find({
      collection: WORKFLOW_EVENTS,
      where: { expiresAt: { lt: now.toISOString() } },
      sort: ['id'],
      limit: 500,
      page: 1,
    })
    for (const event of expired.docs)
      await this.db.delete({ collection: WORKFLOW_EVENTS, id: event.id })
  }
}

type WorkflowsOf<C> = C extends { readonly workflows: readonly (infer W)[] } ? W : never
/** The names of the config's workflows; any string when they aren't known. */
export type WorkflowNameOf<C extends Config> = [WorkflowsOf<C>] extends [never]
  ? string
  : WorkflowsOf<C> extends { readonly name: infer N extends string }
    ? string extends N
      ? string
      : N
    : string
/** The input a workflow takes, from its `run`'s argument. */
export type WorkflowInputOf<C extends Config, N> =
  Extract<WorkflowsOf<C>, { readonly name: N }> extends WorkflowConfig<infer I, string>
    ? [I] extends [never]
      ? unknown
      : I
    : unknown

/** `cms.workflows`, with the config's workflow names and inputs typed. */
export type WorkflowsOfConfig<C extends Config> = Omit<Workflows, 'start'> & {
  start<N extends WorkflowNameOf<C>>(
    name: N,
    input?: WorkflowInputOf<C, N>,
    options?: { id?: string },
  ): Promise<WorkflowRunRecord>
}
