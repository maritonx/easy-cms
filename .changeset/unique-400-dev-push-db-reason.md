---
"@easy-cms/core": patch
"@easy-cms/drizzle": patch
"@easy-cms/admin": patch
---

A unique value the database catches is a 400, a development start no longer blocks `migrate`, and REST logs say why a query failed.

- Unique fields: when the database's unique index refuses a write (two saves at once, or a value a `beforeChange` hook set after the check), SQLite and Postgres now answer like the check before the write: a `ValidationError` on the field, 400, "must be unique". Before, it was a 500. Unique errors have `rule: 'unique'`, and the admin says it in Thai too.
- Migrations: a development start on a database set up by `easy-cms migrate`, with nothing to push, no longer records a development push, which made `migrate` refuse the database from then on (e.g. `easy-cms admin:create` without `NODE_ENV=production`). When there is something to push, it warns first.
- REST: a failed request's log line, and outside production its answer, includes the database's reason after Drizzle's "Failed query", e.g. "remaining connection slots are reserved".
- Docs: database isolation reads CMS content through the Local API or REST. When the app needs SQL, grant it content tables one by one, never `ALL TABLES` (which covers users, sessions and API keys). L2 explains a reused role's `search_path`.
