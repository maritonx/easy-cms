# Escape hatches

::: info What you'll learn
Every place where your own TypeScript takes over from Easy CMS: routes, hooks, events, jobs,
commands, tables and admin screens, deep pages on large collections, and which of them go around
access rules.

**Before this page:** [Configuration](./configuration), [Access control](./access-control).
:::

Easy CMS gives you collections, an API and an admin from one config. When that is not enough,
you write the part yourself, in the same project, and it still runs with the same users, roles
and data. Each way out is listed here.

The rule behind them: the usual paths respect your [access rules](./access-control) everywhere.
A way around them exists, but you can see it in the code (`overrideAccess`, below), never by
accident.

## On the server

| You want | Use | |
|---|---|---|
| A route of your own: a report, a payment webhook, an import | `endpoints`, with `access` | [Endpoints](./plugins#endpoints) |
| Several writes that all happen or none do | `cms.transaction()` | [Transactions](./local-api#transactions) |
| Joins, totals and queries the Local API can't express | `` cms.sql`…` `` | [Raw SQL](./local-api#raw-sql) |
| Code that runs when a document is saved, deleted or read | Collection hooks | [Hooks](./hooks) |
| After-hooks and webhooks that happen only if the save did | `outbox: true` | [Outbox](./hooks#outbox) |
| To work out the user or a context (a tenant, a site) per request | `onRequest` | [Multi-tenant](./multi-tenant) |
| To change every API response (headers, logging) | `onResponse` | [Configuration reference](/reference/config#top-level) |
| To report failures (e.g. to Sentry) or send your own error body | `onError` | [Configuration reference](/reference/config#top-level) |
| A button in the admin that runs your server code | `actions` | [Actions](./actions) |
| Work on a schedule, retried when it fails | `jobs` | [Jobs](./jobs) |
| Events of your own (`order.paid`), to webhooks and listeners | `events`, `cms.emit()`, `cms.on()` | [Your own events](./webhooks#your-own-events) |
| Your site's pages to follow changes as they are saved | `realtime: true`, `subscribe()` | [Realtime](./realtime) |
| `easy-cms <command>` commands of your own | `cliCommands` | [CLI](./cli#commands-from-plugins) |
| SQL of your own in the migrations: tables, views, indexes | `migrate:create --empty` | [CLI](./cli#empty-migrations) |
| To move data while the schema changes | `migrate:create --data` | [CLI](./cli#data-migrations) |
| Sample or starting content | `easy-cms seed` | [CLI](./cli#seed) |
| A field type with its own input | `defineFieldType()` | [Custom field types](./field-types) |
| Several of these, shipped together | A plugin: `(config) => config` | [Writing a plugin](./plugins#writing-a-plugin) |

All of them get `cms`, the [Local API](./local-api), so your code reads and writes content the
same way the admin and REST do.

## Your own tables

Easy CMS creates and changes only tables with its prefix (`ecms_`), so your app's own tables can
live in the same database. See [Sharing a database with your app](./databases#sharing-a-database-with-your-app).

- **Data Easy CMS should look after** (access rules, hooks, the admin, REST): make it a
  collection. `admin: { group: false }` keeps it out of the menu.
- **Tables only your code uses:** create them in a migration of your own
  (`easy-cms migrate:create <name> --empty`), so they are made with the rest wherever you deploy,
  and query them with `` cms.sql`…` `` (or your own client). Easy CMS adds no access rules or hooks to tables that are
  not collections.

## Performance

Most slow lists on a large collection have a way out that needs no code of your own:

| Slow because | Use | |
|---|---|---|
| Archives, feeds and exports go deep by page number | `cursor` instead of `page`: each page as fast as the first | [Find results](./local-api#find-results) |
| Every list counts all its matches, for totals nobody shows | `count: false` (REST `?count=false`) | [Find results](./local-api#find-results) |
| API clients ask for page 5,000 | `maxPage` | [Configuration reference](/reference/config#top-level) |
| A filter on a value inside blocks | A stored computed field with `index: true` | [Queries inside blocks](./fields#queries-inside-blocks-on-large-collections) |

What each kind of request costs at 1,000,000 posts is in [Databases](./databases#performance).

### Deep pages by number: ids first {#deep-pages}

Where you need page numbers deep in a large collection anyway, such as a report or a list in an
app of your own, the database reads and steps over every document before the page. Pick the
page's ids from an index first, in SQL, and then read those documents with `find`. In the default
order (`-createdAt`), `find` already does this (1.66); the steps below are for another order, such
as by date of publishing:

1. In a migration of your own (`easy-cms migrate:create deep-pages --empty`), add an index in the
   list's order, with `id` last, for the documents the list shows:

   ```sql
   CREATE INDEX ecms_posts_published_at_id_idx
     ON ecms_posts (published_at DESC, id DESC)
     WHERE status = 'published';
   ```

2. Read a page:

   ```ts
   const limit = 20
   const rows = await cms.sql<{ id: number }>`
     SELECT id FROM ecms_posts
     WHERE status = 'published'
     ORDER BY published_at DESC, id DESC
     LIMIT ${limit} OFFSET ${(page - 1) * limit}`
   const { docs } = await cms.find('posts', {
     where: { id: { in: rows.map((row) => row.id) } },
     sort: '-publishedAt',
     limit,
   })
   ```

Stepping over the documents before the page then happens in the index, which holds only the date
and the id, and only the documents of the page are read whole, with their relationships, locales
and hooks as `find` gives them. The same SQL runs on SQLite and Postgres. Without the index it can
be no faster than `find({ page })`. For the number of pages, `await cms.count('posts')`.

- **The SQL says what `find` would.** `ORDER BY` is the list's sort followed by `id DESC`, which
  `find` uses for documents that tie, and `WHERE` has every condition of the list: `status =
  'published'` in a collection with drafts, and the list's own filters.
- **`cms.sql` goes around access rules.** Use this for lists everyone may read, such as published
  posts, or for your code as the system. For someone whose read rule is a where query, the SQL
  would pick ids they may not read, `find` with their user would leave those out, and the page
  would come back short. Write their conditions into the SQL, or use `cursor`.

## In the admin

The admin is a prebuilt app. You extend it with **Web Components**, so any framework works
(Vue, React, Svelte or none): `easy-cms build:admin` compiles your component to one ES module.

| You want | Use | |
|---|---|---|
| Your own input instead of a field's, or a panel below it | `admin.component`, `admin.after` | [Admin components](./plugins#admin-components) |
| Panels in the edit page's side column | `admin.sidebar` | [Admin components](./plugins#admin-components) |
| Something of your own beside Save, or above a list (a filter of your own) | `admin.edit.header`, `admin.list.header` | [Above a list](./plugins#list-header) |
| The list shown your way (cards, a map) instead of the table | `admin.list.layouts` | [A layout of the list](./plugins#list-layouts) |
| An edit form of your own (a wizard) instead of the admin's | `admin.edit.component` | [In place of the form](./plugins#edit-component) |
| A button above a list that runs your code on the collection (**Sync now**) | `listActions` | [Above the list](./actions#list-actions) |
| Pages of your own (a POS, stock, approvals) inside `/admin` | `admin.pages` | [Pages and dashboard panels](./plugins#pages-and-dashboard-panels) |
| Panels on the dashboard | `admin.dashboard` | [Pages and dashboard panels](./plugins#pages-and-dashboard-panels) |
| What an element receives and sends back | `value`, `api()`, `change`… | [What the element receives](./plugins#what-the-element-receives) |
| To write those components in Vue, React or Svelte | `easy-cms build:admin` | [Vue, React or Svelte](./plugins#frameworks) |
| An admin app of your own instead of this one | `admin: { enabled: false }` | [Turning the admin off](./admin#turning-it-off) |

A page of your own can also embed another app of yours in an `<iframe>`.

## Going around access rules

The Local API trusts your code: `cms.find()`, `cms.update()` and the rest skip access rules
unless you pass the user.

```ts
// Your code, as the system: no access rules.
await cms.update('orders', id, { status: 'paid' })

// On behalf of someone: their access rules apply.
await cms.update('orders', id, { status: 'paid' }, { user, overrideAccess: false })
```

In an endpoint or action, pass `{ user, overrideAccess: false }` whenever the request comes from a
person, so they can't do there what the admin and REST would refuse them.

`cms.sql` always goes around them, and around hooks, validation and versions too: use it for
reports and your own tables, and check who is asking before you run it for someone.

## Next steps

- [Plugins](./plugins): package your escape hatches to use in several projects.
- [Hooks](./hooks): the order hooks run in, and what to watch for.
- [Local API](./local-api): every method your code can call.
