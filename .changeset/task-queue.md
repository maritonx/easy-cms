---
'@easy-cms/core': minor
'@easy-cms/admin': minor
---

Task queue (ADR-0077, #513): `tasks: [defineTask({ name, run, retries?, backoff?, concurrency? })]` and `cms.jobs.enqueue(name, payload, { delay?, runAt?, idempotencyKey? })` run one-off work in the background, now or later, retried with backoff until it succeeds (`NonRetryableError` fails at once). Tasks live in the database, claimed with a lease, and run right after they are enqueued (after commit inside `cms.transaction`) or with the jobs. Task names and payloads are typed from the config. `cms.jobs.get/list/cancel/retry/idle`; finished tasks are removed after `taskRetentionDays` (30). Settings → Jobs gets a Tasks tab with retry and cancel. `runJobs()` returns `tasks: { ran, failed }`.
