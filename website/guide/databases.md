# Databases

::: info What you'll learn
SQLite, Turso, Postgres, PGlite and SQLite in memory: how to connect, choose and tune each.

**Before this page:** [Getting started](./getting-started).
:::

## SQLite

```bash [pm]
npm install @easy-cms/db-sqlite
```

```ts
import { sqlite } from '@easy-cms/db-sqlite'

db: sqlite({ url: 'file:./cms.db' }) // relative to the project root
db: sqlite({ url: 'libsql://my-db.turso.io', authToken: process.env.TURSO_TOKEN })
```

Uses libSQL. For a database in memory, use [`@easy-cms/db-memory`](#in-memory).

SQLite has one writer at a time. Writes from one process wait their turn in a queue; when
another process writes to the same file (a second server, `easy-cms` commands), a write waits
for it up to `busyTimeoutMs` (default 10000 ms), during which that process pauses. Many busy
processes writing to one file are better served by Postgres.

```ts
db: sqlite({ url: 'file:./cms.db', busyTimeoutMs: 5_000 })
```

## Postgres

```bash [pm]
npm install @easy-cms/db-postgres
```

```ts
import { postgres } from '@easy-cms/db-postgres'

db: postgres({ url: process.env.DATABASE_URL }) // a server, via postgres.js
db: postgres({ pglite: '.pglite' }) // PGlite: Postgres in WebAssembly, needs @electric-sql/pglite
```

PGlite is handy locally and in tests: real Postgres with nothing to install. A common setup:

```ts
db: process.env.DATABASE_URL ? postgres({ url: process.env.DATABASE_URL }) : postgres({ pglite: '.pglite' }),
```

### Versions

The Postgres releases of February 12, 2026 (14.21, 15.16, 16.12, 17.8 and 18.2) fixed
CVE-2026-2006 with a check that was too strict: `substring()` on a long text that Postgres stores
apart from its row (TOAST) can fail with an encoding error although the text is valid. Any text
with multibyte characters can hit it, Thai included (3 bytes a letter in UTF-8), for example an
excerpt cut from a long body in SQL. The releases of February 26 (14.22, 15.17, 16.13, 17.9 and
18.3) fix it, so use one of those or later. Easy CMS's own queries don't call `substring()`; your
SQL on its tables may.

### Connections

| Option | Default | |
|---|---|---|
| `max` | `10` | Connections in the pool, per instance |
| `writeConnections` | `0` | Connections kept for saves, on top of `max` (see below) |
| `ssl` | from the URL | TLS to the server (see below) |
| `prepare` | `true` | Prepared statements. Turn off behind a pooler that can't keep them |
| `customPlans` | `true` | Plans each query for its own values. Not behind PgBouncer (see below) |
| `statementTimeoutMs` | — | Cancels a statement that runs longer. Not behind PgBouncer (see below) |
| `idleTimeoutMs` | — | Closes connections left idle this long |
| `connectTimeoutMs` | `30000` | Gives up opening a connection after this long |
| `applicationName` | `easy-cms` | Shown in `pg_stat_activity` (`easy-cms-write` for `writeConnections`). `PGAPPNAME` also works |

**Encryption.** Over a network you don't control, add `?sslmode=verify-full` to the URL: the
connection is encrypted and the server's certificate checked. `sslmode=require` encrypts without
checking it. When your provider signs with its own CA, pass the certificate:
`ssl: { ca: readFileSync('./provider-ca.pem', 'utf8') }`. In production the server log warns when
the database is on another network and either is missing; `ssl: false` says that is on purpose.

Options in the URL (`?prepare=false`) and the `PG*` environment variables still apply when
the option isn't set. `statementTimeoutMs` has no default because migrations and backups can
take a while: `easy-cms migrate` and `easy-cms backup` read the same config, so leave them room.
In production it is a safety net, not a fix: a slow query then fails instead of holding a
connection for long. Set it on the server's config only (from an environment variable, say), well
above your slowest normal request, and fix the query it catches.

**How many connections.** Every instance opens up to `max`, so the total is instances ×
`max`. Keep it under 10–20% of the server's `max_connections` (`SHOW max_connections`), leaving
room for your app, migrations and admin tools.

**Saves behind slow reads.** When slow reads hold every connection, a save waits for one. With
`writeConnections`, creates, updates and deletes (and every read they make, from looking up who
sent the request on) use connections of their own, so editors can save while the site is busy. Count them in the total. Not with PGlite.

```ts
db: postgres({ url: process.env.DATABASE_URL, max: 10, writeConnections: 2 })
```

**Serverless and poolers.** Each serverless function instance has its own pool, and a burst of
traffic starts many of them: connect through a pooler (PgBouncer, or your host's: Neon,
Supabase, RDS Proxy) and keep `max` small, 1–3.

```ts
db: postgres({ url: process.env.DATABASE_POOLER_URL, max: 2, prepare: false })
```

- **Transaction mode** gives each transaction any server connection. Easy CMS keeps nothing
  between transactions, so it works, tested in CI against PgBouncer.
- **`prepare: false`** unless the pooler keeps prepared statements across server connections:
  PgBouncer does from 1.24 (`max_prepared_statements`, default 200). Otherwise queries fail
  with "prepared statement … does not exist".
- **Settings on the role**, not the connection: PgBouncer refuses startup parameters such as
  `statement_timeout`. Use `ALTER ROLE cms SET statement_timeout = '15s'` instead of
  `statementTimeoutMs`.
- **`customPlans: false`** behind PgBouncer with prepared statements, and
  `ALTER ROLE cms SET plan_cache_mode = force_custom_plan` instead. Postgres otherwise moves a
  prepared statement to one plan for every value after a few runs, and for a filter that plan can
  read every matching row to sort them: seconds instead of milliseconds at 1M rows. With
  `prepare: false` each query is planned for its values anyway.
- **Migrations** run through the pooler too, or over a direct connection if your host offers
  one.

## In memory {#in-memory}

```bash [pm]
npm install @easy-cms/db-memory
```

```ts
import { memory } from '@easy-cms/db-memory'

db: memory() // a new, empty database each time the CMS starts
db: memory({ name: 'preview' }) // kept until dropMemoryDatabase('preview')
```

SQLite compiled to WebAssembly (sql.js), held in memory: the same tables and SQL as
`@easy-cms/db-sqlite`, in Node and in browsers. [Studio](./studio) runs on it,
and it suits tests. Not for production: nothing is written to disk.

- **`name`** keeps the database while the process runs. A CMS started again with the same name,
  after its config changed, finds the documents there and pushes the new schema onto them.
  `dropMemoryDatabase(name)` forgets it.
- **`sqlJs`** loads sql.js. The default build has the WebAssembly inside (about 1 MB of
  JavaScript, no `.wasm` file to serve); pass `() => initSqlJs({ locateFile })` to serve the
  `.wasm` yourself.
- **In a browser,** bundle with the `easy-cms-browser` export condition (in Vite,
  `resolve.conditions`), which picks the builds of `@easy-cms/core` and this package that use no
  Node module.

## Common options

| Option | Default | |
|---|---|---|
| `schema` | — | Postgres schema for every table, e.g. `'easy_cms'` (see [Database isolation](./database-isolation#a-schema-of-its-own-l1)) |
| `tablePrefix` | `ecms_` | Prefix of every table Easy CMS creates |
| `migrationDir` | `easy-cms/migrations` | Where migration files live |

## Sharing a database with your app

Easy CMS creates and changes only tables with its prefix, so it can use your app's database.
Your own tables are never touched, in development or by migrations. To keep it further apart,
in a schema, database or server of its own, see [Database isolation](./database-isolation).

## Differences to know

- Text sorting follows the database's collation: SQLite and PGlite sort case-sensitively, most
  Postgres servers don't.
- Migration files are made for one database; files created for SQLite are refused on Postgres.

## Performance

Measured with `packages/integration/load.ts` on Postgres 17 (Docker, a 10-core laptop):
100,000 posts with two locales, drafts and versions, relationships, `hasMany` tags and blocks;
20 concurrent REST requests, a pool of 10 connections.

| Request | Requests/s | p50 | p95 |
|---|---|---|---|
| By id, relationships populated (`depth=2`) | 2,750 | 8 ms | 10 ms |
| By slug (`where[slug][equals]`) | 2,770 | 8 ms | 10 ms |
| First page of a list | 1,060 | 18 ms | 23 ms |
| Filter by relationship, sort by date | 560 | 34 ms | 55 ms |
| Admin list with drafts | 550 | 35 ms | 49 ms |
| Save a draft (with a version) | 500 | 38 ms | 52 ms |
| Random page among 8,000 | 150 | 129 ms | 189 ms |
| Filter by `hasMany` value, sort by number | 115 | 159 ms | 258 ms |
| `like` search | 100 | 198 ms | 262 ms |
| Inside blocks (`layout.blockType`) | 83 | 237 ms | 304 ms |

What that means for your site:

- **Pages and lookups are fast.** Frontends read by id or slug, and list the first pages.
- **Deep pages cost more** the further in they are: the database skips the rows before them.
  Paginate archives by date (`where[publishedAt][lt]=…`) or by `cursor` rather than to page 5,000:
  see [Performance](./escape-hatches#performance) for every way out.
- **`like` reads every row**, unless the field has `index: 'trigram'` on Postgres (below). For
  a full site search, use a search service (Meilisearch, Algolia, Typesense) fed by
  [webhooks](./webhooks).
- **Queries inside blocks** read the JSON of every document. On Postgres, `equals` and `in` use
  JSON containment and are about six times faster than other operators; keep them for filters,
  not for every page view.
- **Cache public pages** (a CDN, or your framework's cache) and revalidate them from webhooks:
  most traffic then never reaches the CMS.
- More concurrent requests than connections wait for a connection; raise `max` on
  `postgres()` if the database has room.

### At 1,000,000 posts

The nightly Perf workflow runs the same data shape at 1,000,000 posts, on a GitHub runner
(4 cores) with Postgres 17, 20 concurrent requests from one process. The numbers below are the
median of three runs on 1.15 (2026-10-28). Runners differ: the same request can be about 40%
faster or slower from one run to the next, so compare numbers from the same run.

| Request | Requests/s | p50 | p95 |
|---|---|---|---|
| By id or slug | 990 | 23 ms | 27 ms |
| By id, unchanged (`If-None-Match`, `304`) | 1,165 | 19 ms | 25 ms |
| First page of a list | 610 | 32 ms | 36 ms |
| Next page by cursor, deep in the list | 583 | 34 ms | 37 ms |
| Filter by `hasMany` value, sort by number | 456 | 34 ms | 43 ms |
| Thai `like` search, `index: 'trigram'` | 347 | 58 ms | 79 ms |
| Admin list with drafts | 302 | 66 ms | 73 ms |
| Save a draft (with a version) | 231 | 84 ms | 104 ms |
| `like` search for 1 to 3 digits | 37 | 261 ms | 3.4 s |
| Filter by relationship, sort by date | 35 | 170 ms | 1.8 s |
| Random page among 100,000 | 5 | 3.9 s | 6.8 s |
| The same without totals (`count=false`) | 6 | 3.6 s | 7.3 s |
| Inside blocks (`layout.blockType`) | 4 | 6.0 s | 6.0 s |

- **Lookups, first pages and cursors stay fast** at this size. A `304` for an unchanged document
  ([`httpCache`](./deployment#http-caching)) saves the transfer, not the work: Easy CMS still reads it.
- **Deep pages by number are the cost.** Without totals they are just as slow, so the time goes to
  skipping rows, not to counting them. Use `cursor` for archives and feeds, and `maxPage` to keep
  API clients from paging deep. Where you need page numbers anyway,
  [pick the page's ids first](./escape-hatches#deep-pages). In the default order (`-createdAt`),
  `find` does that itself since 1.66: the index on `created_at` holds `id` too (and `status` in a
  collection with drafts), so the rows before the page are skipped in the index and only the
  page's own are read whole. The table above is from before: on the Perf runner, base against
  head in the same run, a random page went from p95 4.7–5.0 s to 1.2–1.3 s, and the same without
  totals from 4.4 s to 1.1 s.
- **Filters on relationships count from the index.** In a collection with drafts, indexed fields
  (relationships, uploads, `index: true`) are indexed together with `status`, which public reads
  filter on, so their totals read only the index. On Postgres they also get statistics on the
  pair, so a value whose documents are all drafts (an author who hasn't published yet) is found
  empty at once instead of after reading a whole index.
- **Trigram indexes need three characters.** A Thai search of a few words uses the index; `like`
  with one or two characters would read every row, so it is refused (`400`).
- **Keep queries inside blocks off public pages** at this size, or copy what you query to a field
  of its own ([Blocks](./fields#queries-inside-blocks-on-large-collections)).
- With 200 editors at once and these slow queries in the mix, reads wait for connections: one
  slow kind of request slows every other. Find it in the access log (`logs`) and move it to a
  cursor, an index or a cache, and give saves [connections of their own](#connections), which
  keeps them quick while reads wait.

#### How these numbers are made

Each night the Perf workflow seeds 1,000,000 posts in Postgres, starts `easy-cms serve`, runs the
200 editors for two minutes, then each kind of request on its own for 10 seconds. The editors
send 90% reads and 10% saves. Lists by page number are what a site and the admin send: the site,
not signed in, pages up to `maxPage: 100`, and in 2% of requests an editor jumps to any page with
"go to". A random page deep in the list is measured on its own, in the table above. To judge a change,
it builds the commit of the last successful night too and measures both on the same runner, in the
order base, head, head, base. A kind of request whose p95 is more than 25% slower than base in both
halves fails the run; in one half, it is a warning. Between runners the same request moves by about
40%; within one run, the same code mostly stays within 10%. Earlier nights are shown next to each
run, not judged, and its summary has the median of the last seven, which is where the table above
comes from.

## Search with like

`like` finds any part of a text, which no ordinary index helps with. On Postgres,
`index: 'trigram'` adds one (GIN with the `pg_trgm` extension) that does, in Thai as in English:

```ts
{ name: 'title', type: 'text', localized: true, index: 'trigram' }
```

At 100,000 posts, a Thai title search went from reading every row (about 250 ms a query) to
p95 25 ms under 20 concurrent requests. Localized fields get an index per locale.

- **The extension.** The first migration with a trigram index runs
  `CREATE EXTENSION IF NOT EXISTS pg_trgm`. Since Postgres 13 the database's owner may create it;
  Neon, Supabase and RDS allow it. Otherwise ask whoever runs the database to run that line once.
- **The database's LC_CTYPE.** Trigrams come from letters and digits as the database sees them:
  with `LC_CTYPE` `C` or `POSIX`, Thai letters aren't letters and the index can't find them
  (results stay right, only slow). Easy CMS warns at start. `C.UTF-8`, `en_US.UTF-8` and
  `th_TH.UTF-8` are fine, as are the defaults of Docker's Postgres image and of PGlite.
- **At least 3 characters.** Shorter searches can't use the index, so `like` on such a field
  refuses them (`400`), and the admin's searches wait for the third character.
- **SQLite** has no such index: the option does nothing there, so a config works on both.

## Next steps

- [Database isolation](./database-isolation): a schema, database or server of its own.
- [Migrations & deployment](./deployment): migrations in production.
- [Backups & upgrades](./backups): back up the database.
