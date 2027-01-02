# @easy-cms/db-postgres

## 1.74.2

### Patch Changes

- @easy-cms/core@1.74.2
  - @easy-cms/drizzle@1.74.2

## 1.74.1

### Patch Changes

- Updated dependencies [63a3e36]
  - @easy-cms/core@1.74.1
  - @easy-cms/drizzle@1.74.1

## 1.74.0

### Patch Changes

- Updated dependencies [0d78f3b]
  - @easy-cms/core@1.74.0
  - @easy-cms/drizzle@1.74.0

## 1.73.1

### Patch Changes

- @easy-cms/core@1.73.1
  - @easy-cms/drizzle@1.73.1

## 1.73.0

### Patch Changes

- Updated dependencies [06f9f10]
  - @easy-cms/core@1.73.0
  - @easy-cms/drizzle@1.73.0

## 1.72.0

### Patch Changes

- @easy-cms/core@1.72.0
  - @easy-cms/drizzle@1.72.0

## 1.71.0

### Minor Changes

- bab7ffa: `access.checkAfterUpdate` on a collection: what a document must match after an update. `access.update` returning a query says which documents a user may change, not what they may change them to, so someone could move their own branch's order to another branch. With `true` the document must still match that query, `false` allows anything, and a function returns the query to match then. The database checks it after the hooks, in the transaction of the write: a change that doesn't match is rolled back and answers `403` with the new code `OUTSIDE_ACCESS`. Drafts of a published document are checked when they are published or scheduled.
  
  `EASY_CMS_DEP011`, once for each collection: without the option, an update took a document out of the query. 2.0 refuses that. Set `checkAfterUpdate` to end the warning.
  
  The admin says why such a change was refused and keeps what was typed. The multi-tenant plugin keeps your `checkAfterUpdate` within the tenant. A custom database adapter needs `checksAfterUpdate` to be used with the option.

### Patch Changes

- Updated dependencies [bab7ffa]
- Updated dependencies [07409fa]
- Updated dependencies [3b885c1]
- Updated dependencies [bac129f]
- Updated dependencies [7aef463]
- Updated dependencies [b64e465]
  - @easy-cms/core@1.71.0
  - @easy-cms/drizzle@1.71.0

## 1.70.0

### Patch Changes

- @easy-cms/core@1.70.0
  - @easy-cms/drizzle@1.70.0

## 1.69.1

### Patch Changes

- Updated dependencies [e88a888]
- Updated dependencies [3848bde]
  - @easy-cms/core@1.69.1
  - @easy-cms/drizzle@1.69.1

## 1.69.0

### Minor Changes

- a5e039c: Safer connections (#170):
  
  - `integrationHosts` lists the private network hosts that addresses typed on the Integrations page may use, e.g. `['localhost']` for Ollama. New projects start with `[]`; without the option they keep working, with a warning in production, and only admins may enter them. `cms.outgoing.fetch` checks addresses in your own integrations.
  - Sign-in with OpenID Connect checks the ID token's signature, and reads groups from a claim that is an object.
  - `smtp()` needs STARTTLS for a server elsewhere on any port, not only 587. **If your server has no TLS, set `requireTLS: false`.**
  - `postgres({ ssl })`, and a warning in production when the database is on another network without encryption or a checked certificate.
  - A warning when requests come through a proxy that isn't trusted. `EASY_CMS_TRUST_PROXY` does what `--trust-proxy` does; `false` turns it off in the Docker image.
  - The shop limits guests' checkouts per IP and orders waiting for a manual payment per customer (`checkout.rateLimit`, `checkout.maxUnpaidOrders`); consent records are limited per IP.
  - The sitemap and `llms.txt` are kept for a minute, and read again after a change.

### Patch Changes

- Updated dependencies [677416a]
- Updated dependencies [b56c861]
- Updated dependencies [a5e039c]
  - @easy-cms/core@1.69.0
  - @easy-cms/drizzle@1.69.0

## 1.68.0

### Patch Changes

- Updated dependencies [f09e747]
- Updated dependencies [179e9b1]
- Updated dependencies [da3c8a6]
- Updated dependencies [0217035]
  - @easy-cms/core@1.68.0
  - @easy-cms/drizzle@1.68.0

## 1.67.0

### Minor Changes

- 3e2150e: `postgres({ schema: 'easy_cms' })` keeps every table in a Postgres schema of its own: queries name it, whatever the role's `search_path`. Migration files don't, so the ones you have stay as they are. `easy-cms migrate:schema` moves an existing install's tables there in one transaction; the Database isolation guide shows how to do it with the site up. In your own `cms.sql`, name the schema: `easy_cms.ecms_posts`.

### Patch Changes

- Updated dependencies [ff6de1a]
- Updated dependencies [e3501de]
- Updated dependencies [3e2150e]
- Updated dependencies [ac292dc]
- Updated dependencies [21410a9]
  - @easy-cms/core@1.67.0
  - @easy-cms/drizzle@1.67.0

## 1.66.0

### Patch Changes

- Updated dependencies [602357b]
  - @easy-cms/drizzle@1.66.0
  - @easy-cms/core@1.66.0

## 1.65.0

### Patch Changes

- Updated dependencies [1d69280]
- Updated dependencies [969e38c]
  - @easy-cms/core@1.65.0
  - @easy-cms/drizzle@1.65.0

## 1.64.4

### Patch Changes

- Updated dependencies [3cb572f]
  - @easy-cms/core@1.64.4
  - @easy-cms/drizzle@1.64.4

## 1.64.3

### Patch Changes

- Updated dependencies [e621695]
  - @easy-cms/core@1.64.3
  - @easy-cms/drizzle@1.64.3

## 1.64.2

### Patch Changes

- Updated dependencies [85975ee]
  - @easy-cms/core@1.64.2
  - @easy-cms/drizzle@1.64.2

## 1.64.1

### Patch Changes

- Updated dependencies [c362add]
  - @easy-cms/core@1.64.1
  - @easy-cms/drizzle@1.64.1

## 1.64.0

### Patch Changes

- @easy-cms/core@1.64.0
  - @easy-cms/drizzle@1.64.0

## 1.63.0

### Patch Changes

- @easy-cms/core@1.63.0
  - @easy-cms/drizzle@1.63.0

## 1.62.0

### Patch Changes

- Updated dependencies [8fdef6c]
  - @easy-cms/core@1.62.0
  - @easy-cms/drizzle@1.62.0

## 1.61.6

### Patch Changes

- 89709f5: The `writeConnections` get their own `application_name`: `applicationName` with `-write` (`easy-cms-write` by default), so `pg_stat_activity` tells them from the read pool. A filter on `application_name = 'easy-cms'` now sees the read pool only.
- Updated dependencies [b208eee]
  - @easy-cms/core@1.61.6
  - @easy-cms/drizzle@1.61.6

## 1.61.5

### Patch Changes

- Updated dependencies [7fb7d80]
  - @easy-cms/core@1.61.5
  - @easy-cms/drizzle@1.61.5

## 1.61.4

### Patch Changes

- @easy-cms/core@1.61.4
  - @easy-cms/drizzle@1.61.4

## 1.61.3

### Patch Changes

- Updated dependencies [1d1ef04]
  - @easy-cms/core@1.61.3
  - @easy-cms/drizzle@1.61.3

## 1.61.2

### Patch Changes

- Updated dependencies [4f69d14]
- Updated dependencies [5fe845f]
  - @easy-cms/core@1.61.2
  - @easy-cms/drizzle@1.61.2

## 1.61.1

### Patch Changes

- Updated dependencies [45b5caa]
  - @easy-cms/core@1.61.1
  - @easy-cms/drizzle@1.61.1

## 1.61.0

### Patch Changes

- Updated dependencies [cf65a38]
- Updated dependencies [400e568]
- Updated dependencies [0f9addc]
- Updated dependencies [acc9009]
  - @easy-cms/core@1.61.0
  - @easy-cms/drizzle@1.61.0

## 1.60.0

### Patch Changes

- Updated dependencies [0ca34ff]
  - @easy-cms/core@1.60.0
  - @easy-cms/drizzle@1.60.0

## 1.59.0

### Patch Changes

- 3378cb8: Each database adapter now depends on the `@easy-cms/drizzle` of its own release. It used to accept any 1.x, so installing an older release fresh (`@easy-cms/core@1.57.3 @easy-cms/db-sqlite@1.57.3`) got the newest `@easy-cms/drizzle`, which needs a newer core, and failed with `isVirtual is not a function`.
- @easy-cms/core@1.59.0
  - @easy-cms/drizzle@1.59.0

## 1.58.0

### Patch Changes

- Updated dependencies [945a569]
- Updated dependencies [518d32a]
- Updated dependencies [f161481]
- Updated dependencies [f55572a]
- Updated dependencies [89ba51f]
- Updated dependencies [7b0073a]
- Updated dependencies [7c806cd]
- Updated dependencies [8bba1f1]
- Updated dependencies [6ce3a0f]
- Updated dependencies [8901930]
- Updated dependencies [7b0073a]
  - @easy-cms/core@1.58.0
  - @easy-cms/drizzle@1.58.0

## 1.57.3

### Patch Changes

- Updated dependencies [06f4723]
  - @easy-cms/core@1.57.3
  - @easy-cms/drizzle@1.57.3

## 1.57.2

### Patch Changes

- Updated dependencies [b78cf4e]
  - @easy-cms/core@1.57.2
  - @easy-cms/drizzle@1.57.2

## 1.57.1

### Patch Changes

- @easy-cms/core@1.57.1
  - @easy-cms/drizzle@1.57.1

## 1.57.0

### Patch Changes

- Updated dependencies [0d6260d]
- Updated dependencies [3835f2f]
  - @easy-cms/core@1.57.0
  - @easy-cms/drizzle@1.57.0

## 1.56.2

### Patch Changes

- @easy-cms/core@1.56.2
  - @easy-cms/drizzle@1.56.2

## 1.56.1

### Patch Changes

- Updated dependencies [f3562ba]
  - @easy-cms/core@1.56.1
  - @easy-cms/drizzle@1.56.1

## 1.56.0

### Patch Changes

- Updated dependencies [c4103eb]
  - @easy-cms/core@1.56.0
  - @easy-cms/drizzle@1.56.0

## 1.55.0

### Patch Changes

- Updated dependencies [8f795b6]
  - @easy-cms/core@1.55.0
  - @easy-cms/drizzle@1.55.0

## 1.54.0

### Patch Changes

- @easy-cms/core@1.54.0
  - @easy-cms/drizzle@1.54.0

## 1.53.0

### Patch Changes

- @easy-cms/core@1.53.0
  - @easy-cms/drizzle@1.53.0

## 1.52.2

### Patch Changes

- Updated dependencies [dcd3c84]
  - @easy-cms/core@1.52.2
  - @easy-cms/drizzle@1.52.2

## 1.52.1

### Patch Changes

- c528c61: Back on postgres.js 3.4.9: with postgres 4, 200 editors' saves took twice as long and reads 35–50% longer in the nightly load test (1M posts on Postgres 17). Version 4 comes back once it is as fast.
- @easy-cms/core@1.52.1
  - @easy-cms/drizzle@1.52.1

## 1.52.0

### Patch Changes

- Updated dependencies [c3ff9ab]
  - @easy-cms/core@1.52.0
  - @easy-cms/drizzle@1.52.0

## 1.51.0

### Patch Changes

- Updated dependencies [4b45bee]
- Updated dependencies [b9c4eda]
  - @easy-cms/core@1.51.0
  - @easy-cms/drizzle@1.51.0

## 1.50.0

### Minor Changes

- 016188f: SQL and data migrations, and `easy-cms seed` (#441). `easy-cms migrate:create <name> --empty` writes an empty SQL migration to write yourself (your app's own tables, views, indexes), run and recorded with the others. `--data` writes the config's changes with a `<name>.ts` data step (`export default async (tx) => {}`, typed `DataMigration`) that runs after the SQL in the same transaction, so a failure rolls both back. `migrate:status` marks migrations with a data step. `easy-cms seed` runs `easy-cms/seed.ts` (or `--file`), whose default export gets the Local API (typed `Seed`); in development it pushes the schema first unless the project has migrations. The Next.js starter template seeds with it.

### Patch Changes

- Updated dependencies [53cd63a]
- Updated dependencies [016188f]
  - @easy-cms/core@1.50.0
  - @easy-cms/drizzle@1.50.0

## 1.49.0

### Patch Changes

- Updated dependencies [5a1ae83]
  - @easy-cms/core@1.49.0
  - @easy-cms/drizzle@1.49.0

## 1.48.0

### Patch Changes

- Updated dependencies [4b8f02c]
  - @easy-cms/core@1.48.0
  - @easy-cms/drizzle@1.48.0

## 1.47.0

### Patch Changes

- Updated dependencies [9e23a9e]
  - @easy-cms/core@1.47.0
  - @easy-cms/drizzle@1.47.0

## 1.46.1

### Patch Changes

- @easy-cms/core@1.46.1
  - @easy-cms/drizzle@1.46.1

## 1.46.0

### Patch Changes

- Updated dependencies [04e00e5]
  - @easy-cms/core@1.46.0
  - @easy-cms/drizzle@1.46.0

## 1.45.0

### Patch Changes

- @easy-cms/core@1.45.0
  - @easy-cms/drizzle@1.45.0

## 1.44.0

### Patch Changes

- Updated dependencies [b765b61]
- Updated dependencies [fb5f6e9]
  - @easy-cms/core@1.44.0
  - @easy-cms/drizzle@1.44.0

## 1.43.1

### Patch Changes

- @easy-cms/core@1.43.1
  - @easy-cms/drizzle@1.43.1

## 1.43.0

### Patch Changes

- Updated dependencies [b1f8284]
  - @easy-cms/core@1.43.0
  - @easy-cms/drizzle@1.43.0

## 1.42.1

### Patch Changes

- Updated dependencies [eede511]
  - @easy-cms/core@1.42.1
  - @easy-cms/drizzle@1.42.1

## 1.42.0

### Patch Changes

- Updated dependencies [020e266]
  - @easy-cms/core@1.42.0
  - @easy-cms/drizzle@1.42.0

## 1.41.0

### Patch Changes

- Updated dependencies [5390273]
- Updated dependencies [45216de]
- Updated dependencies [51c7646]
- Updated dependencies [d50e7b5]
  - @easy-cms/core@1.41.0
  - @easy-cms/drizzle@1.41.0

## 1.40.0

### Patch Changes

- Updated dependencies [1c56981]
  - @easy-cms/core@1.40.0
  - @easy-cms/drizzle@1.40.0

## 1.39.1

### Patch Changes

- Updated dependencies [2f7e8f6]
  - @easy-cms/core@1.39.1
  - @easy-cms/drizzle@1.39.1

## 1.39.0

### Patch Changes

- @easy-cms/core@1.39.0
  - @easy-cms/drizzle@1.39.0

## 1.38.0

### Patch Changes

- @easy-cms/core@1.38.0
  - @easy-cms/drizzle@1.38.0

## 1.37.0

### Patch Changes

- @easy-cms/core@1.37.0
  - @easy-cms/drizzle@1.37.0

## 1.36.0

### Patch Changes

- Updated dependencies [d5bdd31]
  - @easy-cms/core@1.36.0
  - @easy-cms/drizzle@1.36.0

## 1.35.1

### Patch Changes

- @easy-cms/core@1.35.1
  - @easy-cms/drizzle@1.35.1

## 1.35.0

### Patch Changes

- Updated dependencies [1b9b334]
- Updated dependencies [512a515]
  - @easy-cms/core@1.35.0
  - @easy-cms/drizzle@1.35.0

## 1.34.0

### Patch Changes

- Updated dependencies [a0a323f]
  - @easy-cms/core@1.34.0
  - @easy-cms/drizzle@1.34.0

## 1.33.0

### Patch Changes

- Updated dependencies [69417d3]
- Updated dependencies [6098969]
  - @easy-cms/core@1.33.0
  - @easy-cms/drizzle@1.33.0

## 1.32.0

### Patch Changes

- Updated dependencies [b87b819]
- Updated dependencies [4e7b5ac]
  - @easy-cms/core@1.32.0
  - @easy-cms/drizzle@1.32.0

## 1.31.0

### Patch Changes

- Updated dependencies [c1ef8a3]
- Updated dependencies [d526159]
  - @easy-cms/core@1.31.0
  - @easy-cms/drizzle@1.31.0

## 1.30.1

### Patch Changes

- Updated dependencies [4cee21d]
  - @easy-cms/core@1.30.1
  - @easy-cms/drizzle@1.30.1

## 1.30.0

### Patch Changes

- Updated dependencies [4144399]
  - @easy-cms/core@1.30.0
  - @easy-cms/drizzle@1.30.0

## 1.29.0

### Patch Changes

- Updated dependencies [644078b]
  - @easy-cms/core@1.29.0
  - @easy-cms/drizzle@1.29.0

## 1.28.0

### Patch Changes

- Updated dependencies [8a8bf1f]
  - @easy-cms/core@1.28.0
  - @easy-cms/drizzle@1.28.0

## 1.27.0

### Patch Changes

- Updated dependencies [f79a029]
  - @easy-cms/core@1.27.0
  - @easy-cms/drizzle@1.27.0

## 1.26.0

### Patch Changes

- Updated dependencies [dfd3ee1]
- Updated dependencies [47fd251]
  - @easy-cms/core@1.26.0
  - @easy-cms/drizzle@1.26.0

## 1.25.1

### Patch Changes

- @easy-cms/core@1.25.1
  - @easy-cms/drizzle@1.25.1

## 1.25.0

### Patch Changes

- Updated dependencies [72b1b40]
  - @easy-cms/core@1.25.0
  - @easy-cms/drizzle@1.25.0

## 1.24.0

### Patch Changes

- Updated dependencies [4871aef]
  - @easy-cms/core@1.24.0
  - @easy-cms/drizzle@1.24.0

## 1.23.1

### Patch Changes

- @easy-cms/core@1.23.1
  - @easy-cms/drizzle@1.23.1

## 1.23.0

### Patch Changes

- Updated dependencies [bc56e54]
- Updated dependencies [5e7e8ab]
  - @easy-cms/core@1.23.0
  - @easy-cms/drizzle@1.23.0

## 1.22.0

### Patch Changes

- Updated dependencies [c3447d9]
  - @easy-cms/core@1.22.0
  - @easy-cms/drizzle@1.22.0

## 1.21.0

### Patch Changes

- Updated dependencies [8138132]
  - @easy-cms/core@1.21.0
  - @easy-cms/drizzle@1.21.0

## 1.20.1

### Patch Changes

- @easy-cms/core@1.20.1
  - @easy-cms/drizzle@1.20.1

## 1.20.0

### Patch Changes

- Updated dependencies [58aeb46]
  - @easy-cms/core@1.20.0
  - @easy-cms/drizzle@1.20.0

## 1.19.0

### Patch Changes

- Updated dependencies [abeb6ff]
  - @easy-cms/core@1.19.0
  - @easy-cms/drizzle@1.19.0

## 1.18.0

### Patch Changes

- Updated dependencies [f1be781]
  - @easy-cms/core@1.18.0
  - @easy-cms/drizzle@1.18.0

## 1.17.0

### Patch Changes

- Updated dependencies [c52bb47]
  - @easy-cms/core@1.17.0
  - @easy-cms/drizzle@1.17.0

## 1.16.0

### Minor Changes

- 30185cc: Filters on Postgres stay fast for every value (#257):
  
  - **`customPlans`** (on unless `prepare` is false) sends `plan_cache_mode = force_custom_plan`, so each query is planned for its own values. After a few runs Postgres otherwise moves a prepared statement to one plan for every value; at 1M posts a filter by author then took up to 40 s. Behind PgBouncer with prepared statements, which refuses the parameter, set `customPlans: false` and `ALTER ROLE … SET plan_cache_mode = force_custom_plan`.
  - **Statistics on each field indexed with `status`** (`CREATE STATISTICS … (mcv)`), so Postgres knows a value whose documents are all drafts, such as an author who hasn't published yet, has nothing to show, instead of reading a whole index for it (at 1M posts, about 1.6 s → under 1 ms). Postgres projects with drafts collections need a migration (`easy-cms migrate:create`); SQLite's schema doesn't change.
- ac40820: Faster at 1,000,000 documents (#257):
  
  - **Relationship filters count from the index.** In collections with drafts, fields with an automatic index (relationships, uploads, `index: true`) are indexed together with `status`, which public reads filter on, so totals read only the index (at 1M posts, a filter by author: about 1 s → 3 ms). The indexes change: run `easy-cms migrate:create` after upgrading.
  - **`like` needs three characters on a field with `index: 'trigram'`** on Postgres: shorter searches can't use the index and read every row, so they are refused with a `400`. The admin's list and relationship searches wait for the third character, and the command palette still finds documents by id. SQLite is unchanged.
  - **`writeConnections` on `postgres()`:** connections kept for creates, updates and deletes, with every read they make, on top of `max`, so saves don't wait behind slow reads. Off by default.
  - The Blocks guide shows how to query inside blocks on large collections: copy what you filter by to an indexed field with a hook.

### Patch Changes

- Updated dependencies [30185cc]
- Updated dependencies [2ce3b98]
- Updated dependencies [ac40820]
  - @easy-cms/drizzle@1.16.0
  - @easy-cms/core@1.16.0

## 1.15.1

### Patch Changes

- Updated dependencies [232d53f]
- Updated dependencies [d2e2d47]
  - @easy-cms/core@1.15.1
  - @easy-cms/drizzle@1.15.1

## 1.15.0

### Patch Changes

- Updated dependencies [fed09f5]
  - @easy-cms/core@1.15.0
  - @easy-cms/drizzle@1.15.0

## 1.14.0

### Patch Changes

- @easy-cms/core@1.14.0
  - @easy-cms/drizzle@1.14.0

## 1.13.0

### Patch Changes

- @easy-cms/core@1.13.0
  - @easy-cms/drizzle@1.13.0

## 1.12.0

### Patch Changes

- Updated dependencies [6aaad95]
  - @easy-cms/core@1.12.0
  - @easy-cms/drizzle@1.12.0

## 1.11.0

### Patch Changes

- Updated dependencies [0cd7227]
  - @easy-cms/core@1.11.0
  - @easy-cms/drizzle@1.11.0

## 1.10.0

### Minor Changes

- 4007cfe: `index: 'trigram'` on text, textarea and email fields: a GIN `pg_trgm` index that `like` uses on Postgres, so searching any part of a text is fast, in Thai as in English (at 100k posts, p95 25 ms instead of reading every row). Localized fields get one per locale. The first migration with one creates the `pg_trgm` extension; PGlite loads it. A warning at start says when the database's `LC_CTYPE` is `C`, where Thai letters can't be indexed. On SQLite the option does nothing.

### Patch Changes

- Updated dependencies [4007cfe]
  - @easy-cms/core@1.10.0
  - @easy-cms/drizzle@1.10.0

## 1.9.0

### Minor Changes

- 15a201a: Cursor pagination. `find` takes `cursor` (REST `?cursor=`): `''` for the first page, then the page's `nextCursor`. Each page takes as long as the first, however deep, with no page numbers or totals. A cursor belongs to its query (where, sort, locale) and is refused with another; sorting by a value inside blocks can't use one. The new `maxPage` option caps how deep API clients may page with `page` (the signed-in admin keeps its pages); deeper requests get 400, pointing to `cursor`. No limit by default. Database adapters can implement the optional `findAfter`.

### Patch Changes

- Updated dependencies [15a201a]
  - @easy-cms/core@1.9.0
  - @easy-cms/drizzle@1.9.0

## 1.8.0

### Minor Changes

- 26fa06b: Lists count less. `find` takes `count: false` (REST `?count=false`): no `totalDocs` and `totalPages` (`null`), and `hasNextPage` from one row more, for archives and infinite scroll on large collections. Counts of paginated lists are reused for `countCacheSeconds` (default 5; `0` counts every time), so a list many people open is counted once in that time; the documents are always current, only the total can be that old. Database adapters can implement the optional `findPage`; without it, `find` runs and its totals are dropped.

### Patch Changes

- Updated dependencies [26fa06b]
  - @easy-cms/core@1.8.0
  - @easy-cms/drizzle@1.8.0

## 1.7.1

### Patch Changes

- 2bb1d74: drizzle-orm 0.45.4.
- Updated dependencies [2bb1d74]
  - @easy-cms/drizzle@1.7.1
  - @easy-cms/core@1.7.1

## 1.7.0

### Patch Changes

- Updated dependencies [1bd5e2d]
  - @easy-cms/core@1.7.0
  - @easy-cms/drizzle@1.7.0

## 1.6.0

### Patch Changes

- Updated dependencies [35d25ea]
  - @easy-cms/core@1.6.0
  - @easy-cms/drizzle@1.6.0

## 1.5.0

### Minor Changes

- b951b6e: Postgres connection options: `prepare`, `statementTimeoutMs`, `idleTimeoutMs`, `connectTimeoutMs` and `applicationName`. Connections are now named `easy-cms` in `pg_stat_activity` (or `PGAPPNAME`). Options left unset still come from the URL and the `PG*` environment variables. The Databases guide covers pool sizing, serverless and poolers such as PgBouncer.

### Patch Changes

- @easy-cms/core@1.5.0
  - @easy-cms/drizzle@1.5.0

## 1.4.3

### Patch Changes

- @easy-cms/core@1.4.3
  - @easy-cms/drizzle@1.4.3

## 1.4.2

### Patch Changes

- Updated dependencies [e34f015]
  - @easy-cms/core@1.4.2
  - @easy-cms/drizzle@1.4.2

## 1.4.1

### Patch Changes

- Updated dependencies [2d3425d]
  - @easy-cms/core@1.4.1
  - @easy-cms/drizzle@1.4.1

## 1.4.0

### Patch Changes

- Updated dependencies [234a6ae]
  - @easy-cms/core@1.4.0
  - @easy-cms/drizzle@1.4.0

## 1.3.0

### Patch Changes

- Updated dependencies [c16df9c]
  - @easy-cms/core@1.3.0
  - @easy-cms/drizzle@1.3.0

## 1.2.1

### Patch Changes

- Updated dependencies [b7657fe]
  - @easy-cms/core@1.2.1
  - @easy-cms/drizzle@1.2.1

## 1.2.0

### Patch Changes

- @easy-cms/core@1.2.0
  - @easy-cms/drizzle@1.2.0

## 1.1.0

### Patch Changes

- @easy-cms/core@1.1.0
  - @easy-cms/drizzle@1.1.0

## 1.0.1

### Patch Changes

- Updated dependencies [d7ce392]
  - @easy-cms/core@1.0.1
  - @easy-cms/drizzle@1.0.1

## 1.0.0

### Patch Changes

- Updated dependencies [0e7d00a]
  - @easy-cms/core@1.0.0
  - @easy-cms/drizzle@1.0.0

## 1.0.0-rc.0

### Patch Changes

- Updated dependencies [0e7d00a]
  - @easy-cms/core@1.0.0-rc.0
  - @easy-cms/drizzle@1.0.0-rc.0

## 0.68.5

### Patch Changes

- @easy-cms/core@0.68.5
  - @easy-cms/drizzle@0.68.5

## 0.68.4

### Patch Changes

- @easy-cms/core@0.68.4
  - @easy-cms/drizzle@0.68.4

## 0.68.3

### Patch Changes

- @easy-cms/core@0.68.3
  - @easy-cms/drizzle@0.68.3

## 0.68.2

### Patch Changes

- @easy-cms/core@0.68.2
  - @easy-cms/drizzle@0.68.2

## 0.68.1

### Patch Changes

- @easy-cms/core@0.68.1
  - @easy-cms/drizzle@0.68.1

## 0.68.0

### Patch Changes

- @easy-cms/core@0.68.0
  - @easy-cms/drizzle@0.68.0

## 0.67.2

### Patch Changes

- @easy-cms/core@0.67.2
  - @easy-cms/drizzle@0.67.2

## 0.67.1

### Patch Changes

- @easy-cms/core@0.67.1
  - @easy-cms/drizzle@0.67.1

## 0.67.0

### Patch Changes

- Updated dependencies [5742428]
  - @easy-cms/core@0.67.0
  - @easy-cms/drizzle@0.67.0

## 0.66.1

### Patch Changes

- @easy-cms/core@0.66.1
  - @easy-cms/drizzle@0.66.1

## 0.66.0

### Patch Changes

- Updated dependencies [b5390b6]
  - @easy-cms/core@0.66.0
  - @easy-cms/drizzle@0.66.0

## 0.65.0

### Patch Changes

- Updated dependencies [eb1dd41]
  - @easy-cms/core@0.65.0
  - @easy-cms/drizzle@0.65.0

## 0.64.0

### Patch Changes

- Updated dependencies [42b3c86]
  - @easy-cms/core@0.64.0
  - @easy-cms/drizzle@0.64.0

## 0.63.0

### Patch Changes

- Updated dependencies [1ea78b2]
  - @easy-cms/core@0.63.0
  - @easy-cms/drizzle@0.63.0

## 0.62.0

### Patch Changes

- Updated dependencies [3530913]
  - @easy-cms/core@0.62.0
  - @easy-cms/drizzle@0.62.0

## 0.61.0

### Patch Changes

- Updated dependencies [3a8422c]
  - @easy-cms/core@0.61.0
  - @easy-cms/drizzle@0.61.0

## 0.60.0

The same code as 0.49.0, released as 0.60.0 to match the [roadmap](https://github.com/maritonx/easy-cms/blob/main/docs/ROADMAP.md):
the names and shapes for 1.0. See the [upgrade guide](https://easy-cms-website.vercel.app/docs/upgrading).

## 0.49.0

### Patch Changes

- Updated dependencies [ee496b4]
  - @easy-cms/core@0.49.0
  - @easy-cms/drizzle@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [db47c50]
  - @easy-cms/core@0.48.0
  - @easy-cms/drizzle@0.48.0

## 0.47.4

### Patch Changes

- Updated dependencies [76e22e3]
  - @easy-cms/core@0.47.4
  - @easy-cms/drizzle@0.47.4

## 0.47.3

### Patch Changes

- @easy-cms/core@0.47.3
  - @easy-cms/drizzle@0.47.3

## 0.47.2

### Patch Changes

- Updated dependencies [43833ab]
  - @easy-cms/core@0.47.2
  - @easy-cms/drizzle@0.47.2

## 0.47.1

### Patch Changes

- @easy-cms/core@0.47.1
  - @easy-cms/drizzle@0.47.1

## 0.47.0

### Patch Changes

- Updated dependencies [203e359]
  - @easy-cms/core@0.47.0
  - @easy-cms/drizzle@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [6938928]
  - @easy-cms/core@0.46.0
  - @easy-cms/drizzle@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [56a926b]
  - @easy-cms/core@0.45.0
  - @easy-cms/drizzle@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [40bd4bc]
  - @easy-cms/core@0.44.0
  - @easy-cms/drizzle@0.44.0

## 0.43.0

### Patch Changes

- @easy-cms/core@0.43.0
  - @easy-cms/drizzle@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [4afac22]
  - @easy-cms/core@0.42.0
  - @easy-cms/drizzle@0.42.0

## 0.41.0

### Patch Changes

- Updated dependencies [7a43c55]
  - @easy-cms/core@0.41.0
  - @easy-cms/drizzle@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [e24dbd1]
  - @easy-cms/core@0.40.0
  - @easy-cms/drizzle@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [72758f0]
  - @easy-cms/core@0.39.0
  - @easy-cms/drizzle@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [5a71c12]
  - @easy-cms/core@0.38.0
  - @easy-cms/drizzle@0.38.0

## 0.37.2

### Patch Changes

- Updated dependencies [63f0116]
  - @easy-cms/core@0.37.2
  - @easy-cms/drizzle@0.37.2

## 0.37.1

### Patch Changes

- @easy-cms/core@0.37.1
  - @easy-cms/drizzle@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies [cbf800c]
  - @easy-cms/core@0.37.0
  - @easy-cms/drizzle@0.37.0

## 0.36.1

### Patch Changes

- @easy-cms/core@0.36.1
  - @easy-cms/drizzle@0.36.1

## 0.36.0

### Patch Changes

- Updated dependencies [7fbd37e]
  - @easy-cms/core@0.36.0
  - @easy-cms/drizzle@0.36.0

## 0.35.0

### Patch Changes

- Updated dependencies [892f6cf]
  - @easy-cms/core@0.35.0
  - @easy-cms/drizzle@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [f3c65cd]
- Updated dependencies [3e33a26]
  - @easy-cms/core@0.34.0
  - @easy-cms/drizzle@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies [a26533e]
  - @easy-cms/core@0.33.0
  - @easy-cms/drizzle@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [281435f]
  - @easy-cms/core@0.32.0
  - @easy-cms/drizzle@0.32.0

## 0.31.0

### Patch Changes

- Updated dependencies [36fc19b]
  - @easy-cms/core@0.31.0
  - @easy-cms/drizzle@0.31.0

## 0.30.0

### Patch Changes

- Updated dependencies [f9d5512]
  - @easy-cms/core@0.30.0
  - @easy-cms/drizzle@0.30.0

## 0.29.0

### Patch Changes

- Updated dependencies [5e92063]
  - @easy-cms/core@0.29.0
  - @easy-cms/drizzle@0.29.0

## 0.28.0

### Patch Changes

- Updated dependencies [479e17a]
  - @easy-cms/core@0.28.0
  - @easy-cms/drizzle@0.28.0

## 0.27.0

### Patch Changes

- Updated dependencies [ffa2f84]
  - @easy-cms/core@0.27.0
  - @easy-cms/drizzle@0.27.0

## 0.26.0

### Patch Changes

- Updated dependencies [bcf3c0c]
  - @easy-cms/core@0.26.0
  - @easy-cms/drizzle@0.26.0

## 0.25.0

### Patch Changes

- Updated dependencies [434599a]
  - @easy-cms/core@0.25.0
  - @easy-cms/drizzle@0.25.0

## 0.24.0

### Patch Changes

- Updated dependencies [230a347]
  - @easy-cms/core@0.24.0
  - @easy-cms/drizzle@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [0107902]
  - @easy-cms/core@0.23.0
  - @easy-cms/drizzle@0.23.0

## 0.22.2

### Patch Changes

- @easy-cms/core@0.22.2
  - @easy-cms/drizzle@0.22.2

## 0.22.1

### Patch Changes

- d742afc: Package READMEs: what each package does, how to install it with npm, pnpm, Yarn or Bun, a short example and links to its guide.
- Updated dependencies [d742afc]
  - @easy-cms/core@0.22.1
  - @easy-cms/drizzle@0.22.1

## 0.22.0

### Patch Changes

- Updated dependencies [63995c6]
  - @easy-cms/core@0.22.0
  - @easy-cms/drizzle@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies [0e69436]
  - @easy-cms/core@0.21.0
  - @easy-cms/drizzle@0.21.0

## 0.20.1

### Patch Changes

- @easy-cms/core@0.20.1
  - @easy-cms/drizzle@0.20.1

## 0.20.0

### Patch Changes

- Updated dependencies [b7564cb]
  - @easy-cms/core@0.20.0
  - @easy-cms/drizzle@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [34d5e66]
  - @easy-cms/core@0.19.0
  - @easy-cms/drizzle@0.19.0

## 0.18.0

### Patch Changes

- @easy-cms/core@0.18.0
  - @easy-cms/drizzle@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [0507a14]
  - @easy-cms/core@0.17.0
  - @easy-cms/drizzle@0.17.0

## 0.16.1

### Patch Changes

- Updated dependencies [8b14b83]
  - @easy-cms/core@0.16.1
  - @easy-cms/drizzle@0.16.1

## 0.16.0

### Patch Changes

- @easy-cms/core@0.16.0
  - @easy-cms/drizzle@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies [fdb3985]
  - @easy-cms/core@0.15.0
  - @easy-cms/drizzle@0.15.0

## 0.14.0

### Minor Changes

- 6c7eb74: `easy-cms copy --from <config>` copies every document, version, user and global from one database into another, for example from SQLite to Postgres (or back). Ids stay the same, so relationships, history and logins keep working. Both configs must have the same collections and fields, and the target must be empty. Also available as `copyDatabase(source.db, target.db)` from `@easy-cms/core`.

### Patch Changes

- Updated dependencies [6c7eb74]
  - @easy-cms/core@0.14.0
  - @easy-cms/drizzle@0.14.0

## 0.13.1

### Patch Changes

- @easy-cms/core@0.13.1
  - @easy-cms/drizzle@0.13.1

## 0.13.0

### Patch Changes

- Updated dependencies [bf9fa90]
  - @easy-cms/core@0.13.0
  - @easy-cms/drizzle@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [070d710]
- Updated dependencies [070d710]
  - @easy-cms/core@0.12.0
  - @easy-cms/drizzle@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [a035bce]
- Updated dependencies [2a5a18d]
  - @easy-cms/core@0.11.0
  - @easy-cms/drizzle@0.11.0

## 0.10.0

### Minor Changes

- cab02f9: Faster reads on large collections: collections with drafts get an index on `status` (list counts were scanning the whole table; 8× faster at 100,000 documents), and on Postgres, `equals`/`in` inside blocks use JSON containment (about 6× faster). The index changes the schema: run `easy-cms migrate:create` after upgrading.

### Patch Changes

- Updated dependencies [cab02f9]
- Updated dependencies [cab02f9]
  - @easy-cms/core@0.10.0
  - @easy-cms/drizzle@0.10.0

## 0.9.1

### Patch Changes

- Updated dependencies [93202ca]
  - @easy-cms/drizzle@0.9.1
  - @easy-cms/core@0.9.1

## 0.9.0

### Minor Changes

- ce7f66d: `sort` works on fields in lists inside blocks (`layout.items.title`), using the first value found in block and row order.

### Patch Changes

- Updated dependencies [ce7f66d]
- Updated dependencies [ce7f66d]
  - @easy-cms/drizzle@0.9.0
  - @easy-cms/core@0.9.0

## 0.8.0

### Minor Changes

- e032e1c: `where` reaches into lists inside blocks (`layout.items.title`, `layout.tags`, `layout.content.blockType`), and `sort` works on block fields (`-layout.columns`, using the first block that has the field).

### Patch Changes

- Updated dependencies [e032e1c]
- Updated dependencies [e032e1c]
- Updated dependencies [e032e1c]
  - @easy-cms/drizzle@0.8.0
  - @easy-cms/core@0.8.0

## 0.7.0

### Minor Changes

- da85424: `where` can look inside blocks: `layout.blockType`, `layout.heading`, `layout.heading.en`, fields in groups inside blocks, and `layout: { exists }`.

### Patch Changes

- Updated dependencies [da85424]
- Updated dependencies [da85424]
- Updated dependencies [da85424]
  - @easy-cms/core@0.7.0
  - @easy-cms/drizzle@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [a76cf49]
- Updated dependencies [a76cf49]
- Updated dependencies [a76cf49]
- Updated dependencies [a76cf49]
  - @easy-cms/core@0.6.0
  - @easy-cms/drizzle@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [df8b783]
- Updated dependencies [df8b783]
  - @easy-cms/core@0.5.0
  - @easy-cms/drizzle@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [b6f8aa3]
  - @easy-cms/core@0.4.0
  - @easy-cms/drizzle@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [8dd12a8]
  - @easy-cms/core@0.3.0
  - @easy-cms/drizzle@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [d626995]
  - @easy-cms/core@0.2.0
  - @easy-cms/drizzle@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [01f3816]
  - @easy-cms/core@0.1.1
  - @easy-cms/drizzle@0.1.1

## 0.1.0

### Minor Changes

- 312df64: First release of Easy CMS: an embedded, code-first headless CMS for Nuxt and Next.js with an admin UI,
  typed Local API, REST API, SQLite and Postgres adapters, uploads, drafts, hooks and access control.

### Patch Changes

- Updated dependencies [312df64]
  - @easy-cms/core@0.1.0
  - @easy-cms/drizzle@0.1.0
