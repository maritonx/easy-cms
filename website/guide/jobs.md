# Jobs

::: info What you'll learn
Run your own background work on a schedule (`jobs`), at a time of day in your time zone, or once
with a payload (`tasks`), retried until it succeeds, and see it in **Settings → Jobs**.

**Before this page:** [Scheduled publishing](./drafts#scheduled-publishing).
:::

A job is a function Easy CMS runs with its scheduled jobs: every minute on a long-running server
(Nuxt, `easy-cms serve`, a self-hosted Next.js), or each time a cron calls `<api>/jobs/run` on
serverless hosts (see [who runs the jobs](./drafts#scheduled-publishing)). Plugins add their own;
the shop, for example, checks payments every 5 minutes.

```ts
// easy-cms.config.ts
export default defineConfig({
  // Times of day below are in this zone. Default: the server's (often UTC on serverless).
  timeZone: 'Asia/Bangkok',
  jobs: [
    // Every 10 minutes.
    { name: 'feed:import', every: 600, run: ({ cms }) => importFeed(cms) },
    // Every day at 02:00, Bangkok time. Admins may change when it runs.
    { name: 'sitemap:refresh', at: '02:00', adminSchedule: true, run: refreshSitemap },
    // Weekly: every 7 days at 03:00, counted from the last run.
    { name: 'report:weekly', every: 604_800, at: '03:00', run: sendReport },
  ],
})
```

| Option | | |
|---|---|---|
| `name` | **required** | Unique, lowercase, e.g. `shop:clean-up`. |
| `run` | **required** | `({ cms, now }) => …`. A thrown error is logged and shown on Settings → Jobs. |
| `every` | every run | At most this often, in seconds. With `at`, a number of whole days (default one). |
| `at` | — | A time of day, `HH:MM` in `timeZone`. |
| `adminSchedule` | `false` | Admins may change `every` and `at` from Settings → Jobs. |

**Missed runs.** A job whose time passed while nothing ran (the server was down, a cron was late)
runs once as soon as jobs run again, then goes back to its schedule.

**Several instances.** Each run is claimed in the database before it starts, so a job runs once at
its time however many servers (or the scheduler and the cron at once) run jobs. Write jobs so a
second run would do no harm anyway: a run that stops half-way (a crash, a deploy) is not retried
until its next time.

**The time zone** also applies to [`backups.at`](./backups).

## One-off tasks {#tasks}

A **task** is work to do once, in the background, with what it needs: send a receipt after an
order, resize a video, call another service. Declare it in `tasks`, then enqueue it from a hook,
an endpoint or an action with `cms.jobs.enqueue`:

```ts
import { defineTask, NonRetryableError, type TaskArgs } from '@easy-cms/core'

export default defineConfig({
  // …
  tasks: [
    defineTask({
      name: 'send-receipt',
      // The payload's type: `enqueue` checks what you pass.
      run: async ({ payload, cms, attempt }: TaskArgs<{ orderId: number }>) => {
        const order = await cms.findById('orders', payload.orderId)
        if (!order) throw new NonRetryableError('No such order') // fails at once, no retry
        await sendReceipt(order) // a throw retries it later
      },
    }),
    defineTask({ name: 'sync-crm', concurrency: 2, retries: 3, run: syncToCrm }),
  ],
})

// In a hook, an endpoint, an action…
await cms.jobs.enqueue('send-receipt', { orderId: order.id })
await cms.jobs.enqueue('send-receipt', { orderId }, { delay: '10m', idempotencyKey: `receipt-${orderId}` })
```

| Option | Default | |
|---|---|---|
| `name` | **required** | Unique: lowercase letters, digits and `-` `_` `.` `:`. |
| `run` | **required** | `({ payload, cms, attempt, id }) => …`. Throw to retry later; throw `NonRetryableError` to fail at once. |
| `retries` | `5` | Retries after the first attempt fails; then the task is **failed**. |
| `backoff` | 1m, 5m, 30m, 2h, 12h | Milliseconds before each retry (the last repeats). |
| `concurrency` | no limit | At most this many of it run at once. |

**When it runs.** A task due now starts right after `enqueue` in the same process, and every task
due later (a `delay`, a `runAt`, a retry) runs with the jobs: every minute on a long-running server,
or each time a cron calls `<api>/jobs/run`. Enqueued inside `cms.transaction`, a task exists (and
runs) only once the transaction commits; a rollback leaves none.

**At least once.** Tasks live in the database (the internal `task-queue` table), claimed before they
run so each runs in one process at a time however many servers run jobs. A process that stops
halfway leaves its task to run again after a 5-minute lease: write `run` so a second run does no
harm, or use the other service's idempotency key.

| `enqueue` option | |
|---|---|
| `delay` | Wait first: milliseconds, or `'30s'`, `'10m'`, `'2h'`, `'1d'`. |
| `runAt` | Run at (or after) this `Date` or ISO string. |
| `idempotencyKey` | Enqueuing again with the same key returns the task already there, e.g. `receipt-${orderId}`. |

The payload is JSON, at most 256 KB: store larger data in a file and pass its id. Finished tasks
(done, failed, cancelled) are removed after `taskRetentionDays` (default 30).

From code: `cms.jobs.get(id)`, `cms.jobs.list({ name?, status?, limit? })`, `cms.jobs.cancel(id)`
(a waiting or failed one), `cms.jobs.retry(id)` (a failed or cancelled one) and, before a serverless
function returns, `await cms.jobs.idle()`.

## Settings → Jobs

Admins, and [roles](./roles) given **Jobs**, see every job with its schedule, when it last ran and
how long it took, its result (with the error when it failed) and when it runs next. A second tab
lists [scheduled publishing](./drafts#scheduled-publishing) that is waiting, running or failed.
With the [outbox](./hooks#outbox), an **Outbox** tab counts the entries waiting and lists those
that failed, with their errors; admins of the whole site can **Retry** one that was given up on.
With [tasks](#tasks), a **Tasks** tab counts those waiting, running and failed, and lists the latest
100 with their attempts and errors; admins of the whole site can **Retry** a failed or cancelled
one and **Cancel** one that waits. With [workflows](./workflows), a **Workflows** tab lists runs and
their steps.
**Run due jobs now** runs whatever is due, as the cron would.

The page also says when jobs last ran, and warns when nothing has run them for 10 minutes (on
serverless hosts, usually a missing cron). **Built in** lists what Easy CMS does with every run:
scheduled publishing, webhook and email retries, the outbox, tasks, scheduled backups and the audit log check, each
with a link to its page.

Admins of the whole site can also:

- **Pause** a job, for example while the service it calls is down. It doesn't run until someone
  **resumes** it, and the dashboard shows it under **Needs attention** so it isn't forgotten.
- **Change the schedule** of a job with `adminSchedule`: how often, and at what time of day. The
  card says it was set by an admin and shows the config's schedule beside it; **Use the config's
  schedule** goes back. Jobs without `adminSchedule` keep the schedule their code gives, since it
  may matter (the shop's payment check must run often).

Pausing, resuming and schedule changes are kept in the [audit log](./audit-log). A job whose last
run failed also shows on the dashboard; see [health checks](./health-checks#failed-jobs).

## Next steps

- [Scheduled publishing](./drafts#scheduled-publishing): publish and unpublish at a set time.
- [Health checks](./health-checks): what the dashboard warns admins about.
- [Plugins](./plugins): add jobs from a plugin.
