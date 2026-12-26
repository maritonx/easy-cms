---
'@easy-cms/plugin-seo': minor
---

`indexNow.retry: true` sends again what IndexNow didn't take (unreachable, too many requests, a server error): after 1 and 5 minutes, half an hour, 2 and 12 hours. It is kept as a task, listed in Settings → Jobs → Tasks. In a project without `tasks` or `workflows`, create a migration (`easy-cms migrate:create`) for their table. Without it, a failure is only logged, as before, with the outbox too.
