---
"@easy-cms/core": patch
"@easy-cms/drizzle": patch
"@easy-cms/db-sqlite": patch
---

Fix writes that hung or were lost on Cloudflare Workers. With `rateLimit` (on in new projects) and SQLite over HTTP (Turso), a request could end while its counts were still being saved, and every later write in that copy of the Worker waited for it: saves hung, or an audit log entry was lost. The Worker is now kept until that work is done, and a write that was stopped anyway holds up the next one for 10 seconds at most.

On any host with `waitUntil` (Workers, Vercel, Netlify), the function is now also kept for webhooks, the outbox, tasks, bulk actions and search indexing started by an API request, not only for backups and emails.
