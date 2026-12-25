---
"@easy-cms/core": minor
"create-easy-cms": patch
---

Two warnings about what 2.0 changes, once when the server starts:

- `EASY_CMS_DEP007`: your project has after hooks (your own or a plugin's), webhooks or `httpCache.purge`, and the config doesn't set `outbox`. 2.0 turns the outbox on by default, so they will run after the response, and may run more than once when one fails. Set `outbox: true` to have that now, or `outbox: false` to keep them as they are; either ends the warning.
- `EASY_CMS_DEP008`: the server runs on Node.js older than 24.11, the oldest version 2.0 supports.

Nothing else changes in 1.x. The Booking and Multi-tenant SaaS templates now set `outbox: false`.
