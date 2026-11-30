import {
  type AdminJobs,
  ConfigError,
  createRestHandler,
  defineConfig,
  defineTask,
  NonRetryableError,
  resolveConfig,
  type TaskArgs,
} from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

const ran: string[] = []
let failures = 0

const config = defineConfig({
  secret: SECRET,
  db: db(),
  collections: [{ slug: 'orders', fields: [{ name: 'total', type: 'number' }] }],
  tasks: [
    defineTask({
      name: 'send-receipt',
      run: ({ payload, attempt }: TaskArgs<{ orderId: number }>) => {
        ran.push(`receipt:${payload.orderId}:${attempt}`)
      },
    }),
    defineTask({
      name: 'flaky',
      retries: 2,
      backoff: [60_000],
      run: ({ payload, attempt }: TaskArgs<{ n: number }>) => {
        if (failures > 0) {
          failures--
          throw new Error(`down (${attempt})`)
        }
        ran.push(`flaky:${payload.n}:${attempt}`)
      },
    }),
    defineTask({
      name: 'broken',
      run: () => {
        throw new NonRetryableError('bad input')
      },
    }),
    defineTask({
      name: 'one-at-a-time',
      concurrency: 1,
      run: () => {
        ran.push('one')
      },
    }),
  ],
})

const minutes = (n: number) => new Date(Date.now() + n * 60_000)

describe('the task queue (ADR-0077, #513)', () => {
  it('runs a task right away, with its payload, and keeps a record of it', async () => {
    ran.length = 0
    const cms = await open(config)
    const id = await cms.jobs.enqueue('send-receipt', { orderId: 7 })
    await cms.jobs.idle()
    expect(ran).toEqual(['receipt:7:1'])
    expect(await cms.jobs.get(id)).toMatchObject({
      name: 'send-receipt',
      payload: { orderId: 7 },
      status: 'done',
      attempts: 1,
      error: null,
    })
    expect((await cms.jobs.list({ status: 'done' })).map((t) => t.id)).toEqual([id])
    await cms.destroy()
  })

  it('exists only once its transaction commits', async () => {
    ran.length = 0
    const cms = await open(config)
    await expect(
      cms.transaction(async (tx) => {
        await tx.jobs.enqueue('send-receipt', { orderId: 1 })
        throw new Error('rolled back')
      }),
    ).rejects.toThrow('rolled back')
    expect(await cms.jobs.list()).toEqual([])
    await cms.transaction(async (tx) => {
      await tx.jobs.enqueue('send-receipt', { orderId: 2 })
      expect(ran).toEqual([])
    })
    await cms.jobs.idle()
    expect(ran).toEqual(['receipt:2:1'])
    await cms.destroy()
  })

  it('waits for its delay, then runs with the jobs', async () => {
    ran.length = 0
    const cms = await open(config)
    const id = await cms.jobs.enqueue('send-receipt', { orderId: 3 }, { delay: '10m' })
    await cms.jobs.idle()
    expect((await cms.runJobs(minutes(5))).tasks).toEqual({ ran: 0, failed: 0 })
    expect((await cms.runJobs(minutes(11))).tasks).toEqual({ ran: 1, failed: 0 })
    expect(ran).toEqual(['receipt:3:1'])
    expect((await cms.jobs.get(id))?.status).toBe('done')
    await cms.destroy()
  })

  it('retries with backoff, fails at once on NonRetryableError, and gives up after its retries', async () => {
    ran.length = 0
    failures = 1
    const cms = await open(config)
    const flaky = await cms.jobs.enqueue('flaky', { n: 1 })
    await cms.jobs.idle()
    expect(await cms.jobs.get(flaky)).toMatchObject({
      status: 'pending',
      attempts: 1,
      error: 'down (1)',
    })
    expect((await cms.runJobs(minutes(0.5))).tasks.ran).toBe(0)
    expect((await cms.runJobs(minutes(2))).tasks).toEqual({ ran: 1, failed: 0 })
    expect(ran).toEqual(['flaky:1:2'])

    const broken = await cms.jobs.enqueue('broken')
    await cms.jobs.idle()
    expect(await cms.jobs.get(broken)).toMatchObject({
      status: 'failed',
      attempts: 1,
      error: 'bad input',
    })

    failures = 10
    const hopeless = await cms.jobs.enqueue('flaky', { n: 2 })
    await cms.jobs.idle()
    await cms.runJobs(minutes(2))
    await cms.runJobs(minutes(4))
    expect(await cms.jobs.get(hopeless)).toMatchObject({ status: 'failed', attempts: 3 })
    // Retried by hand: back in line, and it runs.
    failures = 0
    expect(await cms.jobs.retry(hopeless)).toBe(true)
    await cms.jobs.idle()
    expect((await cms.jobs.get(hopeless))?.status).toBe('done')
    await cms.destroy()
  })

  it('returns the same task for the same idempotency key', async () => {
    const cms = await open(config)
    const a = await cms.jobs.enqueue(
      'send-receipt',
      { orderId: 9 },
      { idempotencyKey: 'receipt-9' },
    )
    const b = await cms.jobs.enqueue(
      'send-receipt',
      { orderId: 9 },
      { idempotencyKey: 'receipt-9' },
    )
    expect(b).toBe(a)
    expect(await cms.jobs.list({ name: 'send-receipt' })).toHaveLength(1)
    await cms.destroy()
  })

  it('refuses unknown tasks and large payloads, and cancels waiting ones', async () => {
    const cms = await open(config)
    await expect(cms.jobs.enqueue('nope' as never)).rejects.toThrow('No task named "nope"')
    await expect(
      cms.jobs.enqueue('send-receipt', { orderId: 1, big: 'x'.repeat(300_000) } as never),
    ).rejects.toThrow(/over 256 KB/)
    const later = await cms.jobs.enqueue('send-receipt', { orderId: 4 }, { delay: '1h' })
    expect(await cms.jobs.cancel(later)).toBe(true)
    expect((await cms.runJobs(minutes(61))).tasks.ran).toBe(0)
    expect((await cms.jobs.get(later))?.status).toBe('cancelled')
    await cms.destroy()
  })

  it('keeps to its concurrency, and runs again a task whose process stopped', async () => {
    ran.length = 0
    const cms = await open(config)
    const first = await cms.jobs.enqueue('one-at-a-time', null, { delay: '1m' })
    const second = await cms.jobs.enqueue('one-at-a-time', null, { delay: '1m' })
    // Another process holds the first, its lease still running.
    const row = await cms.db.findById({ collection: 'task-queue', id: first })
    await cms.db.update({
      collection: 'task-queue',
      id: first,
      data: { ...row, status: 'running', runAt: minutes(5).toISOString() },
    })
    expect((await cms.runJobs(minutes(2))).tasks.ran).toBe(0)
    expect((await cms.jobs.get(second))?.status).toBe('pending')
    // That process stopped: once its lease is over, both run here.
    expect((await cms.runJobs(minutes(6))).tasks.ran).toBe(2)
    expect(ran).toEqual(['one', 'one'])
    await cms.destroy()
  })

  it('removes finished tasks after the retention', async () => {
    const cms = await open({ ...config, taskRetentionDays: 1 })
    const id = await cms.jobs.enqueue('send-receipt', { orderId: 5 })
    await cms.jobs.idle()
    await cms.runJobs(minutes(60))
    expect(await cms.jobs.get(id)).not.toBeNull()
    await cms.runJobs(minutes(60 * 25))
    expect(await cms.jobs.get(id)).toBeNull()
    await cms.destroy()
  })

  it('shows tasks in Settings → Jobs, where admins retry and cancel them', async () => {
    const cms = await open(config)
    await cms.create('users', {
      email: 'admin@x.test',
      password: 'a-long-test-pass',
      role: 'admin',
    } as never)
    const { token } = await cms.auth.login({ email: 'admin@x.test', password: 'a-long-test-pass' })
    const handle = createRestHandler(cms)
    const call = async (method: string, path: string) =>
      handle(
        new Request(`http://cms.test/api/cms/admin/jobs${path}`, {
          method,
          headers: { authorization: `Bearer ${token}` },
        }),
      )
    const broken = await cms.jobs.enqueue('broken')
    const later = await cms.jobs.enqueue('send-receipt', { orderId: 6 }, { delay: '1h' })
    await cms.jobs.idle()
    const jobs = (await (await call('GET', '')).json()) as AdminJobs
    expect(jobs.builtIn).toContain('tasks')
    expect(jobs.tasks).toMatchObject({ waiting: 1, running: 0, failed: 1 })
    expect(jobs.tasks?.entries.map((e) => [e.name, e.status])).toEqual([
      ['send-receipt', 'pending'],
      ['broken', 'failed'],
    ])
    expect((await call('POST', `/tasks/${later}/cancel`)).status).toBe(200)
    expect((await cms.jobs.get(later))?.status).toBe('cancelled')
    expect((await call('POST', `/tasks/${later}/cancel`)).status).toBe(409)
    expect((await call('POST', `/tasks/${broken}/retry`)).status).toBe(200)
    await cms.jobs.idle()
    // Every failed one at once.
    const all = (await (await call('POST', '/tasks/retry-failed')).json()) as AdminJobs & {
      retried: number
    }
    expect(all.retried).toBe(1)
    expect(all.tasks?.entries.find((e) => e.id === broken)?.payload).toBeNull()
    await cms.jobs.idle()
    // Retried twice: on its own, then with the others.
    expect((await cms.jobs.get(broken))?.attempts).toBe(3)
    await cms.destroy()
  })

  it('says what is wrong with tasks when the config loads', async () => {
    const run = () => {}
    const cases: [unknown, RegExp][] = [
      [[{ name: 'Bad Name', run }], /name.*lowercase/],
      [
        [
          { name: 'a', run },
          { name: 'a', run },
        ],
        /"a" is used by another task/,
      ],
      [[{ name: 'a' }], /tasks\.a\.run.*must be a function/],
      [[{ name: 'a', run, retries: -1 }], /retries/],
      [[{ name: 'a', run, concurrency: 0 }], /concurrency/],
      [[{ name: 'a', run, backoff: [] }], /backoff/],
    ]
    for (const [tasks, message] of cases) {
      const attempt = resolveConfig(
        defineConfig({ secret: SECRET, db: db(), tasks: tasks as never }),
      )
      await expect(attempt).rejects.toThrow(ConfigError)
      await expect(attempt).rejects.toThrow(message)
    }
  })
})
