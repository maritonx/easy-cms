---
"@easy-cms/core": patch
---

Every error Easy CMS logs now says why it failed, not just the failed query.

- A database driver's reason is often only in the error's `cause`, behind Drizzle's "Failed query: …". 1.64.1 added it to REST's log line. Now the background work does the same: rate limits, the outbox, tasks, jobs, backups, email, webhooks, realtime, search, actions and health checks. An example is `rateLimit: counts not saved: Failed query: … → sorry, too many clients already`.
- JSON logs (`logs: { format: 'json' }`) write the error's causes under `error.cause`.
- When a message is too long (a job's stored error keeps 500 characters), the query is shortened and the reason stays. Causes are joined with ` → `, as in REST's log line, which used ` — ` for jobs before.
