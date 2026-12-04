import {
  type AdminJobs,
  ConfigError,
  createRestHandler,
  defineConfig,
  defineWorkflow,
  NonRetryableError,
  resolveConfig,
  StepFailedError,
  type WorkflowArgs,
} from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

/** What steps did, in order: a step that ran twice shows twice. */
const did: string[] = []
let chargeFails = 0
let renamed = false
let sendWhileStopping = false

const checkout = defineWorkflow({
  name: 'order-checkout',
  run: async ({ input, step }: WorkflowArgs<{ orderId: number }>) => {
    const charge = await step.run('charge', () => {
      did.push(`charge:${input.orderId}`)
      if (chargeFails > 0) {
        chargeFails--
        throw new Error('gateway timeout')
      }
      return { chargeId: `ch_${input.orderId}` }
    })
    const paid = await step.waitForEvent<{ chargeId: string }>('payment.confirmed', {
      match: { chargeId: charge.chargeId },
      timeout: '24h',
    })
    if (!paid) {
      await step.run('cancel', () => did.push(`cancel:${input.orderId}`))
      return { status: 'cancelled' }
    }
    await step.run(renamed ? 'reserve-stock' : 'stock', () => did.push(`stock:${input.orderId}`))
    await step.run('email', () => did.push(`email:${input.orderId}`))
    return { status: 'done' }
  },
})

const config = defineConfig({
  secret: SECRET,
  db: db(),
  workflows: [
    checkout,
    defineWorkflow({
      name: 'reminder',
      run: async ({ step }: WorkflowArgs<{ to: string }>) => {
        await step.sleep('wait', '1h')
        // An event sent while it slept still counts.
        const ack = await step.waitForEvent('ack', { timeout: '1m' })
        await step.run('send', () => did.push(`remind:${ack ? 'acked' : 'not'}`))
      },
    }),
    defineWorkflow({
      name: 'refund',
      run: async ({ step }) => {
        try {
          await step.run('refund', () => {
            throw new NonRetryableError('card closed')
          })
        } catch (error) {
          if (!(error instanceof StepFailedError)) throw error
          // Undo by hand: a step of its own.
          await step.run('undo', () => did.push('undo'))
          return { undone: error.step }
        }
      },
    }),
    defineWorkflow({
      name: 'two-approvals',
      run: async ({ step }) => {
        // Two waits for the same event: each takes an event of its own.
        const first = await step.waitForEvent('approved', { match: { doc: 'a' } })
        const second = await step.waitForEvent('approved', { match: { doc: 'a' } })
        return [first, second]
      },
    }),
    defineWorkflow({
      name: 'two-approvals-later',
      run: async ({ step }) => {
        // Events sent while it sleeps count for the waits after.
        await step.sleep('pause', '1m')
        const first = await step.waitForEvent('approved', { match: { doc: 'a' } })
        const second = await step.waitForEvent('approved', { match: { doc: 'a' } })
        return [first, second]
      },
    }),
    defineWorkflow({
      name: 'late-event',
      run: async ({ step, cms }) => {
        try {
          return await step.waitForEvent('late')
        } catch (error) {
          // The event comes after the run looked for it but before it is saved as waiting, so
          // `sendEvent` finds no waiting run to wake.
          if (sendWhileStopping) {
            sendWhileStopping = false
            await cms.workflows.sendEvent('late', { n: 1 })
          }
          throw error
        }
      },
    }),
    defineWorkflow({
      name: 'versioned',
      version: 1,
      run: async ({ step }) => {
        await step.sleep('pause', '1m')
        await step.run('v1', () => did.push('v1'))
      },
    }),
  ],
})

const later = (minutes: number) => new Date(Date.now() + minutes * 60_000)

describe('durable workflows (ADR-0077, #514)', () => {
  it('runs steps, waits for an event, and goes on when it comes', async () => {
    did.length = 0
    const cms = await open(config)
    const run = await cms.workflows.start('order-checkout', { orderId: 1 }, { id: 'order-1' })
    expect(run).toMatchObject({ id: 'order-1', status: 'pending', version: 1 })
    await cms.jobs.idle()
    expect(await cms.workflows.get('order-1')).toMatchObject({
      status: 'waiting',
      waitingFor: 'payment.confirmed',
    })
    // Another charge's event doesn't match.
    expect(await cms.workflows.sendEvent('payment.confirmed', { chargeId: 'ch_9' })).toBe(1)
    await cms.jobs.idle()
    expect((await cms.workflows.get('order-1'))?.status).toBe('waiting')
    await cms.workflows.sendEvent('payment.confirmed', { chargeId: 'ch_1' })
    await cms.jobs.idle()
    const done = await cms.workflows.get('order-1')
    expect(done).toMatchObject({ status: 'completed', output: { status: 'done' } })
    expect(done?.steps.map((s) => [s.name, s.status])).toEqual([
      ['charge', 'done'],
      ['payment.confirmed', 'done'],
      ['stock', 'done'],
      ['email', 'done'],
    ])
    // Replays returned the charge kept the first time: it ran once.
    expect(did).toEqual(['charge:1', 'stock:1', 'email:1'])
    // The same id gives the same run.
    expect(
      (await cms.workflows.start('order-checkout', { orderId: 1 }, { id: 'order-1' })).status,
    ).toBe('completed')
    await cms.destroy()
  })

  it('times out a wait, and takes the other branch', async () => {
    did.length = 0
    const cms = await open(config)
    await cms.workflows.start('order-checkout', { orderId: 2 }, { id: 'order-2' })
    await cms.jobs.idle()
    await cms.runJobs(later(60))
    expect((await cms.workflows.get('order-2'))?.status).toBe('waiting')
    await cms.runJobs(later(25 * 60))
    expect(await cms.workflows.get('order-2')).toMatchObject({
      status: 'completed',
      output: { status: 'cancelled' },
    })
    expect(did).toEqual(['charge:2', 'cancel:2'])
    await cms.destroy()
  })

  it('sleeps without holding a process, and counts an event sent meanwhile', async () => {
    did.length = 0
    const cms = await open(config)
    await cms.workflows.start('reminder', { to: 'a@x.test' }, { id: 'r1' })
    await cms.jobs.idle()
    expect(await cms.workflows.get('r1')).toMatchObject({ status: 'sleeping' })
    await cms.workflows.sendEvent('ack', {})
    await cms.runJobs(later(30))
    expect((await cms.workflows.get('r1'))?.status).toBe('sleeping')
    await cms.runJobs(later(61))
    expect((await cms.workflows.get('r1'))?.status).toBe('completed')
    expect(did).toEqual(['remind:acked'])
    await cms.destroy()
  })

  it('gives each wait for the same event an event of its own', async () => {
    const cms = await open(config)
    await cms.workflows.start('two-approvals', {}, { id: 'approvals-1' })
    await cms.jobs.idle()
    await cms.workflows.sendEvent('approved', { doc: 'a', by: 'ann' })
    await cms.jobs.idle()
    // One event, two waits: the second still waits.
    expect(await cms.workflows.get('approvals-1')).toMatchObject({
      status: 'waiting',
      waitingFor: 'approved',
    })
    await cms.workflows.sendEvent('approved', { doc: 'a', by: 'bob' })
    await cms.jobs.idle()
    expect(await cms.workflows.get('approvals-1')).toMatchObject({
      status: 'completed',
      output: [
        { doc: 'a', by: 'ann' },
        { doc: 'a', by: 'bob' },
      ],
    })

    // Sent before the run got to its waits (while it slept), the same payload twice: each wait
    // takes one, oldest first, and the third is left over.
    await cms.workflows.start('two-approvals-later', {}, { id: 'approvals-2' })
    await cms.jobs.idle()
    await cms.workflows.sendEvent('approved', { doc: 'b', n: 1 })
    await cms.workflows.sendEvent('approved', { doc: 'a', n: 1 })
    await cms.workflows.sendEvent('approved', { doc: 'a', n: 1 })
    await cms.workflows.sendEvent('approved', { doc: 'a', n: 2 })
    await cms.runJobs(later(2))
    expect(await cms.workflows.get('approvals-2')).toMatchObject({
      status: 'completed',
      output: [
        { doc: 'a', n: 1 },
        { doc: 'a', n: 1 },
      ],
    })
    await cms.destroy()
  })

  it('goes on when the event comes while the run is stopping to wait', async () => {
    const cms = await open(config)
    sendWhileStopping = true
    await cms.workflows.start('late-event', {}, { id: 'late-1' })
    await cms.jobs.idle()
    expect(sendWhileStopping).toBe(false)
    expect(await cms.workflows.get('late-1')).toMatchObject({
      status: 'completed',
      output: { n: 1 },
    })
    await cms.destroy()
  })

  it('retries a failing step later, and catches one that fails for good', async () => {
    did.length = 0
    chargeFails = 1
    const cms = await open(config)
    await cms.workflows.start('order-checkout', { orderId: 3 }, { id: 'order-3' })
    await cms.jobs.idle()
    const retrying = await cms.workflows.get('order-3')
    expect(retrying).toMatchObject({ status: 'pending' })
    expect(retrying?.steps[0]).toMatchObject({
      status: 'retrying',
      attempts: 1,
      error: 'gateway timeout',
    })
    await cms.runJobs(later(2))
    expect((await cms.workflows.get('order-3'))?.status).toBe('waiting')
    expect(did).toEqual(['charge:3', 'charge:3'])

    await cms.workflows.start('refund', {}, { id: 'refund-1' })
    await cms.jobs.idle()
    expect(await cms.workflows.get('refund-1')).toMatchObject({
      status: 'completed',
      output: { undone: 'refund' },
    })
    expect(did.at(-1)).toBe('undo')
    await cms.destroy()
  })

  it('goes on after its process stopped, without running finished steps again', async () => {
    did.length = 0
    const cms = await open(config)
    await cms.workflows.start('order-checkout', { orderId: 4 }, { id: 'order-4' })
    await cms.jobs.idle()
    // A process took it, then stopped: the run is left "running" with a lease.
    const { docs } = await cms.db.find({
      collection: 'workflow-runs',
      where: { runId: { equals: 'order-4' } },
      sort: [],
      limit: 1,
      page: 1,
    })
    const row = docs[0] as Record<string, unknown> & { id: number }
    await cms.db.update({
      collection: 'workflow-runs',
      id: row.id,
      data: { ...row, status: 'running', leaseUntil: later(5).toISOString() },
    })
    await cms.workflows.sendEvent('payment.confirmed', { chargeId: 'ch_4' })
    await cms.jobs.idle()
    expect((await cms.workflows.get('order-4'))?.status).toBe('running')
    // After the lease, the event's task (retried) or the next run picks it up.
    await cms.workflows.advance('order-4', later(6))
    expect((await cms.workflows.get('order-4'))?.status).toBe('completed')
    expect(did).toEqual(['charge:4', 'stock:4', 'email:4'])
    await cms.destroy()
  })

  it('needs attention when the steps changed, and retries with the code as it is', async () => {
    did.length = 0
    renamed = false
    const cms = await open(config)
    await cms.workflows.start('order-checkout', { orderId: 5 }, { id: 'order-5' })
    await cms.jobs.idle()
    // Partly done, then the code changes under it.
    await cms.workflows.sendEvent('payment.confirmed', { chargeId: 'ch_5' })
    await cms.jobs.idle()
    expect((await cms.workflows.get('order-5'))?.status).toBe('completed')

    await cms.workflows.start('order-checkout', { orderId: 6 }, { id: 'order-6' })
    await cms.jobs.idle()
    const row = (
      await cms.db.find({
        collection: 'workflow-runs',
        where: { runId: { equals: 'order-6' } },
        sort: [],
        limit: 1,
        page: 1,
      })
    ).docs[0] as Record<string, unknown> & { id: number }
    // Pretend it got past the wait and recorded "stock" with the old code.
    const recorded = (
      await cms.db.find({
        collection: 'workflow-steps',
        where: { runId: { equals: 'order-6' } },
        sort: ['seq'],
        limit: 0,
        page: 1,
      })
    ).docs
    const wait = recorded[1] as Record<string, unknown> & { id: number }
    await cms.db.update({
      collection: 'workflow-steps',
      id: wait.id,
      data: { ...wait, status: 'done', output: '{"chargeId":"ch_6"}' },
    })
    await cms.db.create({
      collection: 'workflow-steps',
      data: {
        runId: 'order-6',
        seq: 2,
        name: 'stock',
        kind: 'run',
        status: 'retrying',
        output: null,
        attempts: 1,
        createdAt: row.createdAt,
        updatedAt: row.createdAt,
      },
    })
    renamed = true
    await cms.workflows.advance('order-6', later(1))
    const stuck = await cms.workflows.get('order-6')
    expect(stuck?.status).toBe('needs_attention')
    expect(stuck?.error).toMatch(
      /Step 3 is "stock" in this run but "reserve-stock" in the code now/,
    )
    expect(await cms.workflows.retry('order-6')).toBe(true)
    await cms.jobs.idle()
    expect((await cms.workflows.get('order-6'))?.steps.map((s) => s.name)).toEqual([
      'charge',
      'payment.confirmed',
      'reserve-stock',
      'email',
    ])
    renamed = false
    await cms.destroy()
  })

  it('keeps the version a run started with, and cancels runs', async () => {
    did.length = 0
    const first = await open(config)
    await first.workflows.start('versioned', {}, { id: 'v' })
    await first.workflows.start('reminder', { to: 'b@x.test' }, { id: 'r2' })
    await first.jobs.idle()
    expect(await first.workflows.cancel('r2')).toBe(true)
    expect(await first.workflows.cancel('r2')).toBe(false)
    await first.destroy()

    // Version 2 is deployed; version 1 is kept for the run that started with it.
    const second = await open(
      defineConfig({
        ...config,
        workflows: [
          ...config.workflows,
          defineWorkflow({
            name: 'versioned',
            version: 2,
            run: async ({ step }) => {
              await step.run('v2', () => did.push('v2'))
            },
          }),
        ],
      }),
      first.cwd,
    )
    await second.runJobs(later(2))
    expect((await second.workflows.get('v'))?.status).toBe('completed')
    expect((await second.workflows.start('versioned', {}, { id: 'v-new' })).version).toBe(2)
    await second.jobs.idle()
    expect(did).toEqual(['v1', 'v2'])
    expect((await second.workflows.get('r2'))?.status).toBe('cancelled')
    await second.runJobs(later(120))
    expect(did).not.toContain('remind:not')
    await second.destroy()
  })

  it('shows runs and their steps in Settings → Jobs, where admins cancel and retry them', async () => {
    did.length = 0
    const cms = await open(config)
    await cms.create('users', {
      email: 'admin@x.test',
      password: 'a-long-test-pass',
      role: 'admin',
    } as never)
    const { token } = await cms.auth.login({ email: 'admin@x.test', password: 'a-long-test-pass' })
    const call = async (method: string, path: string) =>
      createRestHandler(cms)(
        new Request(`http://cms.test/api/cms/admin/jobs${path}`, {
          method,
          headers: { authorization: `Bearer ${token}` },
        }),
      )
    await cms.workflows.start('order-checkout', { orderId: 7 }, { id: 'order-7' })
    await cms.workflows.start('refund', {}, { id: 'refund-7' })
    await cms.jobs.idle()
    const jobs = (await (await call('GET', '')).json()) as AdminJobs
    expect(jobs.builtIn).toContain('workflows')
    // The queue's own tasks for workflows stay out of the Tasks tab.
    expect(jobs.tasks?.entries ?? []).toEqual([])
    expect(jobs.workflows).toMatchObject({ active: 1, failed: 0, attention: 0 })
    const order = jobs.workflows?.runs.find((r) => r.id === 'order-7')
    expect(order).toMatchObject({ status: 'waiting', waitingFor: 'payment.confirmed' })
    expect(order?.steps.map((s) => [s.name, s.kind, s.status])).toEqual([
      ['charge', 'run', 'done'],
      ['payment.confirmed', 'event', 'waiting'],
    ])
    expect((await call('POST', '/workflows/order-7/cancel')).status).toBe(200)
    expect((await cms.workflows.get('order-7'))?.status).toBe('cancelled')
    expect((await call('POST', '/workflows/order-7/cancel')).status).toBe(409)
    expect((await call('POST', '/workflows/refund-7/retry')).status).toBe(409)
    await cms.destroy()
  })

  it('says what is wrong with workflows when the config loads', async () => {
    const run = () => {}
    const cases: [unknown, RegExp][] = [
      [[{ name: 'Bad', run }], /name.*lowercase/],
      [[{ name: 'a' }], /workflows\.a\.run.*must be a function/],
      [[{ name: 'a', run, version: 0 }], /version/],
      [
        [
          { name: 'a', run },
          { name: 'a', run, version: 1 },
        ],
        /version 1 of "a" is there twice/,
      ],
    ]
    for (const [workflows, message] of cases) {
      const attempt = resolveConfig(
        defineConfig({ secret: SECRET, db: db(), workflows: workflows as never }),
      )
      await expect(attempt).rejects.toThrow(ConfigError)
      await expect(attempt).rejects.toThrow(message)
    }
  })
})
