---
"@easy-cms/core": minor
"@easy-cms/drizzle": minor
"@easy-cms/db-sqlite": minor
"@easy-cms/db-postgres": minor
"@easy-cms/plugin-multi-tenant": minor
"@easy-cms/admin": minor
---

`access.checkAfterUpdate` on a collection: what a document must match after an update. `access.update` returning a query says which documents a user may change, not what they may change them to, so someone could move their own branch's order to another branch. With `true` the document must still match that query, `false` allows anything, and a function returns the query to match then. The database checks it after the hooks, in the transaction of the write: a change that doesn't match is rolled back and answers `403` with the new code `OUTSIDE_ACCESS`. Drafts of a published document are checked when they are published or scheduled.

`EASY_CMS_DEP011`, once for each collection: without the option, an update took a document out of the query. 2.0 refuses that. Set `checkAfterUpdate` to end the warning.

The admin says why such a change was refused and keeps what was typed. The multi-tenant plugin keeps your `checkAfterUpdate` within the tenant. A custom database adapter needs `checksAfterUpdate` to be used with the option.
