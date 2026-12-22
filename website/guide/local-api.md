# Local API

::: info What you'll learn
Every function of the typed Local API: finding, creating, updating, deleting, drafts, versions and access options.

**Before this page:** [Configuration](./configuration).
:::

The Local API is how your server code reads and writes content, without HTTP:

```ts
const cms = await useEasyCMS() // Nuxt server routes
const cms = await getEasyCMS(config) // Next.js
```

Outside a framework (scripts, tests):

```ts
import { createEasyCMS } from '@easy-cms/core'
import config from './easy-cms.config'

const cms = await createEasyCMS(config)
// …
await cms.destroy()
```

## Methods

```ts
await cms.find('posts', { where, sort: '-createdAt', limit: 10, page: 1, depth: 1, draft: false })
await cms.findById('posts', 12, { depth: 0 })
await cms.count('posts', { where })
await cms.create('posts', { title: 'Hello' })
await cms.update('posts', 12, { title: 'Hello again' })
await cms.delete('posts', 12)
await cms.findGlobal('site')
await cms.updateGlobal('site', { siteName: 'Easy' })
await cms.upload({ data, name: 'photo.jpg' }, { alt: '' })

// Collections and globals with versions (see Drafts & versions)
await cms.findVersions('posts', 12, { limit: 20, page: 1 })
await cms.findVersion('posts', 12, versionId)
await cms.restoreVersion('posts', 12, versionId)
await cms.unpublish('posts', 12)
await cms.discardDraft('posts', 12)

// Scheduled publishing and webhooks
await cms.schedule('posts', 12, { action: 'publish', at: new Date('2026-10-01T02:00:00Z') })
await cms.runJobs() // what servers do every minute: scheduled jobs and webhook retries
await cms.runScheduled() // only scheduled publishing
await cms.retryScheduled(jobId) // a failed scheduled publish, back in the queue and run
await cms.retryWebhooks() // only webhook deliveries that failed earlier
await cms.upcomingSchedules({ limit: 10 }) // next scheduled publishes across the site
await cms.flushWebhooks() // wait for webhook deliveries (serverless)
```

## Find results

`find` returns `{ docs, totalDocs, limit, page, totalPages, hasNextPage, hasPrevPage }`.
`limit: 0` returns every match. `findById` returns `null` when missing; `update` and `delete`
throw `NotFoundError`.

`totalDocs` counts every matching document, which takes time on large collections (hundreds of
thousands of documents). Where only "next page" matters, such as a blog archive or an infinite
scroll, pass `count: false`: `totalDocs` and `totalPages` are `null`, and `hasNextPage` still
says whether there is more. Totals are reused for [`countCacheSeconds`](/reference/config) (5 by
default), so a list many people open is counted once in that time. The documents are always
current; only the total can be that old, also right after a write. `0` counts every time.

To show "10,000+" instead of an exact total, `count` takes `max` and stops after `max + 1`
matches, without reading the rest: `await cms.count('posts', { where, max: 10_000 })` returns
10,001 when there are more.

Deep pages get slower the further in they are: the database steps over every document before
them. To go through a long list page by page, use a cursor instead of `page`:

```ts
let page = await cms.find('posts', { limit: 20, cursor: '' }) // the first page
while (page.nextCursor) {
  page = await cms.find('posts', { limit: 20, cursor: page.nextCursor })
}
```

Each page takes as long as the first. A cursor goes forward only, has no page numbers or totals
(`page`, `totalDocs` and `totalPages` are `null`), and belongs to its query: keep `where`, `sort`
and `locale` the same, or it is refused. Sorting by a value inside blocks can't use a cursor.

## Options

| Option | Default | |
|---|---|---|
| `where` | — | Filter, below |
| `sort` | `-createdAt` | Field path or list; `-` for descending |
| `limit`, `page` | `10`, `1` | Pagination |
| `count` | `true` | `find` only: `false` skips counting the matches, below |
| `cursor` | — | `find` only: cursor pagination instead of `page`, below |
| `depth` | `1` | Levels of relationships to populate (max 3) |
| `draft` | `false` | Include drafts |
| `locale` | default locale | With [localization](./localization): the locale to read or write, or `'all'` |
| `fallbackLocale` | `true` | Empty localized values fall back to the default locale |
| `overrideAccess` | `true` | `false` applies [access rules](./access-control) for `user` |
| `user` | `null` | The user to check access for |
| `live` | `false` | `update` only: upkeep of the live version, for values a plugin keeps up to date. A pending draft stays pending, and no version is added to the history |

## where

```ts
{
  status: { equals: 'published' },
  views: { gte: 100 },
  title: { like: 'nuxt' }, // case-insensitive contains
  tags: { in: ['vue', 'nuxt'] }, // hasMany: any of
  'seo.title': { exists: true }, // group fields
  'links.url': { like: 'github' }, // fields inside array rows
  or: [{ featured: { equals: true } }, { views: { gt: 1000 } }],
}
```

Operators: `equals`, `not_equals`, `in`, `not_in`, `gt`, `gte`, `lt`, `lte`, `like`, `exists`,
plus `and` / `or`. `not_equals` and `not_in` include empty values. Querying inside a related
document (`author.name`) is not supported.

### Me, now and today {#where-values}

A value can name who asks or a time instead, and Easy CMS puts it in before the query, so one
`where` (a saved view, a dashboard widget, a link) shows each user their own documents on the day
they look:

| Value | |
|---|---|
| `'$me'` | The id of the user who asks (`user`, or who is logged in over REST and GraphQL). With no user, `equals` / `in` on it match nothing and `not_equals` / `not_in` leave it out. |
| `'$now'` | Now. |
| `'$today'`, `'$startOfWeek'`, `'$startOfMonth'` | Midnight that starts today, this week (Monday) or this month, in the config's `timeZone` (else the server's: often UTC on serverless). |

```ts
await cms.find('deals', {
  where: { owner: { equals: '$me' }, closeDate: { gte: '$today', lt: '$startOfMonth' } },
  user,
  overrideAccess: false,
})
```

They work wherever a `where` does: the Local API, REST, GraphQL, realtime, the admin's views and
`read` access that returns a `where`. A value that is exactly one of these names can't be matched as
text; use `like` for that.

## Transactions

`cms.transaction()` runs several writes as one: they all happen, or none do.

```ts
await cms.transaction(async (tx) => {
  const order = await tx.create('orders', { customer: user.id, total: 120 })
  await tx.update('products', productId, { stock: product.stock - 1 })
  tx.emit('order.paid', { order: order.id })
  if (!(await chargeCard(order))) throw new Error('Card declined') // undoes both writes
})
```

- It commits when the function resolves, and rolls back and rethrows when it throws (your
  error, a validation error or a refused access check).
- Every read and write made while it runs joins it, through `tx` or any other code it calls,
  even code that was given `cms`. A `cms.transaction()` inside one joins the outer one.
- Access rules, validation and hooks work as usual. `beforeChange` and the other `before*` hooks
  run inside it; `afterChange`, `afterDelete`, webhooks, `cms.on()` listeners, `cms.emit()`
  events and [realtime](./realtime) events wait for the commit, and are dropped on a rollback.
- Files written to storage (uploads) are not rolled back.
- Keep it short: on SQLite, other writes wait until it ends.

## Raw SQL

`cms.sql` runs SQL that the Local API can't express, such as joins and totals:

```ts
const rows = await cms.sql<{ category: string; total: number }>`
  select category, count(*) as total
  from ecms_posts
  where status = ${'published'}
  group by category`
```

- Each `${}` is a bound parameter, never part of the SQL text, so values can't inject SQL.
  Table and column names can't be parameters: write them in the SQL.
- It returns the rows. Inside `cms.transaction()`, it runs in the transaction.
- **It goes around Easy CMS:** no access rules, hooks, validation, versions, webhooks or
  realtime events. Prefer the Local API for content; use `sql` for reports, totals and your own
  tables.
- Tables are named `<tablePrefix><collection>` (`ecms_` by default, slugs in snake_case), and
  columns are field names in snake_case. With the [`schema`](./database-isolation#a-schema-of-its-own-l1)
  option of `postgres()`, name it too: `easy_cms.ecms_posts`. The SQL is your database's own: a query written for
  SQLite may need changes on Postgres.

## Types

Results and inputs are typed from your config: `cms.find('posts')` gives `docs` with `title:
string`, `cms.create` requires required fields, and unknown collection names are errors. See
[TypeScript](./typescript).

## Errors

Errors carry an HTTP-like `status`: `ValidationError` (400, with `errors: [{ field, message }]`),
`UnauthorizedError` (401), `ForbiddenError` (403), `NotFoundError` (404),
`PayloadTooLargeError` (413), `TooManyRequestsError` (429), `QueryError` (400).

## Next steps

- [TypeScript](./typescript): the types it returns.
- [REST API](./rest-api): the same over HTTP.
