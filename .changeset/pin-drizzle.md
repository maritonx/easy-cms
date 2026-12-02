---
'@easy-cms/db-sqlite': patch
'@easy-cms/db-postgres': patch
'@easy-cms/db-memory': patch
---

Each database adapter now depends on the `@easy-cms/drizzle` of its own release. It used to accept any 1.x, so installing an older release fresh (`@easy-cms/core@1.57.3 @easy-cms/db-sqlite@1.57.3`) got the newest `@easy-cms/drizzle`, which needs a newer core, and failed with `isVirtual is not a function`.
