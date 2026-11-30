---
'@easy-cms/core': minor
'@easy-cms/admin': minor
---

Durable workflows (ADR-0077, #514): `workflows: [defineWorkflow({ name, version?, run })]` and `cms.workflows.start(name, input, { id? })` run a function over minutes or days, step by step: `step.run` (kept, retried with backoff, `StepFailedError` to catch and undo), `step.sleep`, `step.waitForEvent` (with `match` and `timeout`; events sent meanwhile count) and `step.now`/`step.random`. Runs are replayed from their recorded steps, advance as tasks of the queue, and need attention instead of guessing when a deploy changed their steps. `cms.workflows.sendEvent/get/list/cancel/retry`; Settings → Jobs gets a Workflows tab with each run's steps, retry and cancel. Tasks get `now` in their arguments.
