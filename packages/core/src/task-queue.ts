// The task queue (ADR-0077, #513): one-off work with a payload, run after a delay or right away,
// retried with backoff until it succeeds, in the database like the outbox (ADR-0052/0053): rows
// are claimed by compare and set with a lease, so each runs in one process at a time.
import type { ID } from './access.js'
import { TASK_QUEUE } from './builtins.js'
import type { Config } from './config.js'
import type { Database, RawDocument } from './database.js'
import { ERROR_KIND, errorText, NotFoundError, QueryError, SharedError } from './errors.js'
import type { EasyCMS } from './local-api.js'
import type { Logger } from './logger.js'

type MaybePromise<T> = T | Promise<T>

/** What a task's `run` gets. */
export interface TaskArgs<P = unknown> {
  readonly payload: P
  readonly cms: EasyCMS
  /** 1 the first time, 2 on the first retry… */
  readonly attempt: number
  /** The task's id. */
  readonly id: ID
  /** The moment the jobs run for (`runJobs(now)`), the current time otherwise. */
  readonly now: Date
}

/** One kind of task (`tasks` in the config), made with `defineTask`. */
export interface TaskConfig<P = unknown, N extends string = string> {
  /** Unique, e.g. `send-receipt`: what `cms.jobs.enqueue` names. */
  readonly name: N
  /** Retries after the first attempt fails. Default 5. */
  readonly retries?: number
  /** Milliseconds before each retry. Default: 1m, 5m, 30m, 2h, 12h (the last repeats). */
  readonly backoff?: readonly number[]
  /** At most this many run at once (across processes, about). Default: no limit. */
  readonly concurrency?: number
  /**
   * Does the work. Throw to retry later; throw `NonRetryableError` to fail at once. It may run more
   * than once (a process that stops halfway): make it safe to repeat.
   */
  readonly run: (args: TaskArgs<P>) => MaybePromise<unknown>
}

/**
 * A task kind for `tasks` in the config. Type its payload on `run`'s argument, so `cms.jobs.enqueue`
 * checks it: `run: ({ payload }: TaskArgs<{ orderId: number }>) => …`.
 */
export function defineTask<const N extends string, P = unknown>(
  task: TaskConfig<P, N>,
): TaskConfig<P, N> {
  return task
}

/** Thrown by a task's `run`: fail it now, without retries. */
export class NonRetryableError extends SharedError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'NonRetryableError'

  constructor(message: string) {
    super(message)
    this.name = 'NonRetryableError'
  }
}

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled'

/** A task as `cms.jobs.get` and `list` return it. */
export interface TaskRecord {
  readonly id: ID
  readonly name: string
  readonly payload: unknown
  readonly status: TaskStatus
  readonly attempts: number
  /** When it runs (next): its delay, or its next retry. */
  readonly runAt: string
  readonly idempotencyKey: string | null
  readonly error: string | null
  readonly createdAt: string
  readonly finishedAt: string | null
}

export interface EnqueueOptions {
  /** Wait this long first: milliseconds, or `'10m'`, `'2h'`, `'1d'`. */
  readonly delay?: number | string
  /** Run at (or after) this moment instead. */
  readonly runAt?: Date | string
  /**
   * Enqueuing again with the same key returns the task already there (until it is removed, after
   * the retention), e.g. `receipt-${orderId}`.
   */
  readonly idempotencyKey?: string
}

/** Easy CMS's own tasks, left out of `list` and `counts` (Settings → Jobs) unless named. */
const INTERNAL_TASKS = ['easy-cms:workflow']

/** The largest payload, as JSON: store bigger data in a file and pass its id. */
export const MAX_PAYLOAD = 256 * 1024
const DEFAULT_BACKOFF = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 12 * 3_600_000]
const DEFAULT_RETRIES = 5
/** A claimed task is left alone this long, in case its process stops; then it runs again. */
const LEASE = 5 * 60_000
const BATCH = 50
/** Finished tasks are removed after this many days (`taskRetentionDays`). */
export const DEFAULT_RETENTION_DAYS = 30

const UNITS: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }

/** `1500`, `'90s'`, `'10m'`, `'2h'`, `'1d'` → milliseconds. */
export function durationMs(value: number | string): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
  const match =
    typeof value === 'string' ? /^(\d+(?:\.\d+)?)\s*(s|m|h|d)$/.exec(value.trim()) : null
  if (!match) throw new QueryError(`"${String(value)}" is not a duration, e.g. 30s, 10m, 2h or 1d`)
  return Number(match[1]) * (UNITS[match[2] as string] as number)
}

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)

function recordOf(row: RawDocument): TaskRecord {
  let payload: unknown = null
  try {
    payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : null
  } catch {
    payload = null
  }
  const status = row.status as TaskStatus
  return {
    id: row.id,
    name: String(row.name),
    payload,
    status,
    attempts: Number(row.attempts ?? 0),
    runAt: String(row.runAt),
    idempotencyKey: text(row.idempotencyKey),
    error: text(row.error),
    createdAt: String(row.createdAt),
    finishedAt: text(row.finishedAt),
  }
}

/**
 * `cms.jobs`: enqueue tasks of the config's `tasks`, look at them, cancel and retry them. Tasks run
 * with the jobs (`runJobs`: the scheduler, the cron endpoint, `easy-cms jobs:run`), and a task due
 * now also starts right after it is enqueued, in the same process.
 */
export class TaskQueue {
  private draining: Promise<{ ran: number; failed: number }> | undefined
  private again = false

  constructor(
    private readonly db: Database,
    private readonly tasks: readonly TaskConfig<never>[],
    private readonly logger: Logger,
    private readonly cms: () => EasyCMS,
    /** Runs `fn` after the current transaction commits; `false` outside one. */
    private readonly afterCommit: (fn: () => unknown) => boolean,
    private readonly retentionDays: number = DEFAULT_RETENTION_DAYS,
  ) {}

  private task(name: string): TaskConfig<never> {
    const task = this.tasks.find((t) => t.name === name)
    if (!task) throw new QueryError(`No task named "${name}" (tasks in the config)`)
    return task
  }

  /**
   * Adds a task to run once: now, after `delay`, or at `runAt`. Inside `cms.transaction` it exists
   * (and runs) only once the transaction commits. Returns its id.
   */
  async enqueue(name: string, payload?: unknown, options: EnqueueOptions = {}): Promise<ID> {
    this.task(name)
    const json = JSON.stringify(payload ?? null)
    if (new TextEncoder().encode(json).length > MAX_PAYLOAD)
      throw new QueryError(
        `The payload of "${name}" is over ${MAX_PAYLOAD / 1024} KB: store it in a file and pass its id`,
      )
    const key = options.idempotencyKey
    if (key !== undefined) {
      const found = await this.db.find({
        collection: TASK_QUEUE,
        where: { and: [{ name: { equals: name } }, { idempotencyKey: { equals: key } }] },
        sort: ['id'],
        limit: 1,
        page: 1,
      })
      if (found.docs[0]) return found.docs[0].id
    }
    const now = new Date()
    const runAt =
      options.runAt !== undefined
        ? new Date(options.runAt)
        : new Date(now.getTime() + (options.delay === undefined ? 0 : durationMs(options.delay)))
    if (Number.isNaN(runAt.getTime())) throw new QueryError('runAt is not a date')
    const stamp = now.toISOString()
    const row = await this.db.create({
      collection: TASK_QUEUE,
      data: {
        name,
        payload: json,
        status: 'pending',
        attempts: 0,
        runAt: runAt.toISOString(),
        idempotencyKey: key ?? null,
        error: null,
        finishedAt: null,
        createdAt: stamp,
        updatedAt: stamp,
      },
    })
    if (runAt.getTime() <= now.getTime() && !this.afterCommit(() => this.kick())) this.kick()
    return row.id
  }

  async get(id: ID): Promise<TaskRecord | null> {
    const row = await this.db.findById({ collection: TASK_QUEUE, id })
    return row ? recordOf(row) : null
  }

  /** The latest tasks first, of one name or status if given (at most `limit`, default 100). */
  async list(
    options: { name?: string; status?: TaskStatus | readonly TaskStatus[]; limit?: number } = {},
  ): Promise<TaskRecord[]> {
    const where = [
      // Easy CMS's own tasks (`easy-cms:…`, e.g. advancing workflows) only when asked by name.
      options.name ? { name: { equals: options.name } } : { name: { not_in: INTERNAL_TASKS } },
      ...(options.status ? [{ status: { in: [options.status].flat() } }] : []),
    ]
    const { docs } = await this.db.find({
      collection: TASK_QUEUE,
      where: where.length ? { and: where } : undefined,
      sort: ['-id'],
      limit: Math.max(1, Math.min(500, Math.trunc(options.limit ?? 100))),
      page: 1,
    })
    return docs.map(recordOf)
  }

  /** Cancels a waiting (or failed) task; `false` when it is running or done. */
  async cancel(id: ID): Promise<boolean> {
    const row = await this.db.findById({ collection: TASK_QUEUE, id })
    if (!row) throw new NotFoundError(TASK_QUEUE, id)
    if (row.status !== 'pending' && row.status !== 'failed') return false
    const stamp = new Date().toISOString()
    return (
      (await this.db.update({
        collection: TASK_QUEUE,
        id: row.id,
        data: { ...row, status: 'cancelled', finishedAt: stamp, updatedAt: stamp },
        where: { status: { equals: row.status as string } },
      })) !== null
    )
  }

  /** Puts a failed or cancelled task back in line, to run now; `false` otherwise. */
  async retry(id: ID): Promise<boolean> {
    const row = await this.db.findById({ collection: TASK_QUEUE, id })
    if (!row) throw new NotFoundError(TASK_QUEUE, id)
    if (row.status !== 'failed' && row.status !== 'cancelled') return false
    const stamp = new Date().toISOString()
    const done =
      (await this.db.update({
        collection: TASK_QUEUE,
        id: row.id,
        data: { ...row, status: 'pending', runAt: stamp, finishedAt: null, updatedAt: stamp },
        where: { status: { equals: row.status as string } },
      })) !== null
    if (done) this.kick()
    return done
  }

  /** How many are waiting, running and failed, for Settings → Jobs. */
  async counts(): Promise<{ waiting: number; running: number; failed: number }> {
    const count = (status: TaskStatus) =>
      this.db.count({
        collection: TASK_QUEUE,
        where: { and: [{ status: { equals: status } }, { name: { not_in: INTERNAL_TASKS } }] },
      })
    return {
      waiting: await count('pending'),
      running: await count('running'),
      failed: await count('failed'),
    }
  }

  /** Runs what is due in this process, in the background (after an enqueue or a retry). */
  kick(): void {
    if (this.draining) {
      this.again = true
      return
    }
    this.draining = this.run(new Date())
      .catch((error) => {
        this.logger.error(`Tasks: ${errorText(error)}`, { error })
        return { ran: 0, failed: 0 }
      })
      .finally(() => {
        this.draining = undefined
        if (this.again) {
          this.again = false
          this.kick()
        }
      })
  }

  /** What is going on now, for `EasyCMS.settle`. */
  get inFlight(): readonly Promise<unknown>[] {
    return this.draining ? [this.draining] : []
  }

  /** Waits for what `kick` started (tests, and before a serverless function returns). */
  async idle(): Promise<void> {
    while (this.draining) await this.draining
  }

  /**
   * Runs the tasks due at `now` (and those whose process stopped), batch after batch, until none
   * is left: what `runJobs` calls. Returns how many ran and how many failed (to be retried or
   * given up on).
   */
  async run(now: Date = new Date()): Promise<{ ran: number; failed: number }> {
    let ran = 0
    let failed = 0
    const tried = new Set<string>()
    for (let round = 0; round < 20; round++) {
      const stamp = now.toISOString()
      const { docs } = await this.db.find({
        collection: TASK_QUEUE,
        where: {
          and: [{ status: { in: ['pending', 'running'] } }, { runAt: { lte: stamp } }],
        },
        sort: ['runAt'],
        limit: BATCH,
        page: 1,
      })
      const fresh = docs.filter((row) => !tried.has(String(row.id)))
      if (fresh.length === 0) break
      for (const row of fresh) {
        tried.add(String(row.id))
        const result = await this.runOne(row, now)
        if (result === 'done') ran++
        else if (result === 'failed') failed++
      }
    }
    return { ran, failed }
  }

  private async runOne(row: RawDocument, now: Date): Promise<'done' | 'failed' | 'skipped'> {
    const task = this.tasks.find((t) => t.name === row.name)
    if (task?.concurrency !== undefined) {
      const running = await this.db.count({
        collection: TASK_QUEUE,
        where: {
          and: [
            { name: { equals: task.name } },
            { status: { equals: 'running' } },
            { runAt: { gt: now.toISOString() } },
          ],
        },
      })
      if (running >= task.concurrency) return 'skipped'
    }
    const attempts = Number(row.attempts ?? 0)
    const stamp = now.toISOString()
    const claimed = await this.db.update({
      collection: TASK_QUEUE,
      id: row.id,
      data: {
        ...row,
        status: 'running',
        runAt: new Date(now.getTime() + LEASE).toISOString(),
        updatedAt: stamp,
      },
      where: {
        and: [
          { status: { equals: row.status as string } },
          { attempts: { equals: attempts } },
          { runAt: { equals: row.runAt as string } },
        ],
      },
    })
    if (!claimed) return 'skipped'
    const finish = (data: Record<string, unknown>) =>
      this.db.update({
        collection: TASK_QUEUE,
        id: row.id,
        data: { ...claimed, ...data, updatedAt: new Date().toISOString() },
      })
    try {
      if (!task) throw new NonRetryableError(`No task named "${String(row.name)}" in the config`)
      await task.run({
        payload: recordOf(row).payload as never,
        cms: this.cms(),
        attempt: attempts + 1,
        id: row.id,
        now,
      })
      await finish({
        status: 'done',
        attempts: attempts + 1,
        error: null,
        finishedAt: new Date().toISOString(),
      })
      return 'done'
    } catch (error) {
      const message = errorText(error, 1000)
      this.logger.error(`Task ${String(row.name)} (${String(row.id)}): ${message}`, { error })
      const retries = task?.retries ?? DEFAULT_RETRIES
      const giveUp = error instanceof NonRetryableError || attempts + 1 > retries
      const backoff = task?.backoff?.length ? task.backoff : DEFAULT_BACKOFF
      const delay = backoff[Math.min(attempts, backoff.length - 1)] as number
      await finish({
        status: giveUp ? 'failed' : 'pending',
        attempts: attempts + 1,
        error: message,
        runAt: giveUp ? stamp : new Date(now.getTime() + delay).toISOString(),
        ...(giveUp ? { finishedAt: new Date().toISOString() } : {}),
      })
      return 'failed'
    }
  }

  /** Removes finished tasks older than the retention. */
  async prune(now: Date = new Date()): Promise<number> {
    const before = new Date(now.getTime() - this.retentionDays * 86_400_000).toISOString()
    const { docs } = await this.db.find({
      collection: TASK_QUEUE,
      where: {
        and: [{ status: { in: ['done', 'failed', 'cancelled'] } }, { finishedAt: { lt: before } }],
      },
      sort: ['id'],
      limit: 500,
      page: 1,
    })
    for (const row of docs) await this.db.delete({ collection: TASK_QUEUE, id: row.id })
    return docs.length
  }
}

type TasksOf<C> = C extends { readonly tasks: readonly (infer T)[] } ? T : never
/** The names of the config's tasks; any string when they aren't known. */
export type TaskNameOf<C extends Config> = [TasksOf<C>] extends [never]
  ? string
  : TasksOf<C> extends { readonly name: infer N extends string }
    ? string extends N
      ? string
      : N
    : string
/** The payload a task takes, from its `defineTask<P>`. */
export type TaskPayloadOf<C extends Config, N> =
  Extract<TasksOf<C>, { readonly name: N }> extends TaskConfig<infer P, string>
    ? [P] extends [never]
      ? unknown
      : P
    : unknown

/** `cms.jobs`, with the config's task names and payloads typed. */
export type TaskQueueOf<C extends Config> = Omit<TaskQueue, 'enqueue'> & {
  enqueue<N extends TaskNameOf<C>>(
    name: N,
    payload?: TaskPayloadOf<C, N>,
    options?: EnqueueOptions,
  ): Promise<ID>
}
