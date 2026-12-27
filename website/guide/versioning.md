# Versions and deprecations

::: info What you'll learn
What a version number promises, which parts of Easy CMS the promise covers, how old names are
retired, and how long releases get security fixes.

**Before this page:** [Upgrading](./upgrading).
:::

Easy CMS follows [semantic versioning](https://semver.org). Every `@easy-cms/*` package,
`easy-cms` and `create-easy-cms` are released together with the same version number, so upgrade
them together.

## What a version number promises

- **Before 1.0 (0.x):** a minor release (0.60 → 0.61) could change APIs, config or REST answers;
  the changelog and the [upgrade guide](./upgrading) say what and how to update. Patch releases
  (0.60.0 → 0.60.1) only fix bugs.
- **From 1.0:** breaking changes only in a major release (1.x → 2.0), with an upgrade guide.
  Minor releases add features; patch releases fix bugs.

## What the promise covers

| Covered | Not covered |
| --- | --- |
| `@easy-cms/core` and `@easy-cms/core/plugin`: their exports and types | `@easy-cms/core/internal` and `@easy-cms/drizzle`, which the packages share |
| Config options you set, and the documented shape of `cms.config` | Defaults filled into `cms.config`, which may grow |
| The [Local API](/reference/local-api) | `cms.db`: the adapter beneath access rules and hooks |
| REST routes and their answers, error `code`s | `<api>/admin/ui/*`, which only the admin uses |
| CLI commands and their options | The admin's look and wording |
| Your data: upgrades migrate it forward | Members marked `@internal`, left out of the published types |
| Adapters and their options | [Experimental packages](#experimental) |

Each change is tested against databases made by older releases (from 0.10) and the latest one,
on SQLite and Postgres: they are migrated with `easy-cms migrate` and their documents, versions
and files read back.

A change that fixes a security problem may break something the promise covers when there is no
other way; the changelog says so.

## Experimental packages {#experimental}

[`@easy-cms/plugin-ecommerce`](./ecommerce), [`@easy-cms/plugin-analytics`](./analytics),
[`@easy-cms/plugin-graphql`](./graphql), [`@easy-cms/plugin-mcp`](./mcp) and
[`@easy-cms/plugin-social`](./social) share the version number but not the promise: their options,
endpoints and data may change in a minor release, after 1.0 too. Their pages and READMEs say so
at the top.

A package leaves this list, in a minor release, once all of these hold:

1. **Tested against the real thing:** a real service or client (Stripe, a GraphQL client and
   codegen, an MCP client such as Claude Desktop), with the result written down in an issue.
2. **Settled:** no breaking change in 3 minor releases in a row, over at least 4 weeks. Both count
   from the end of a review of its options, endpoints and data, and start again after a breaking
   change.
3. **Covered:** each option the docs list has a test in CI that fails when the option does nothing.

The changelog and the [upgrade guide](./upgrading) say when a package leaves; from then on the
promise above covers it.

Two of these plugins make names from your config. Once they leave the list, the promise covers
those names too:

| Plugin | Covered | Not covered |
| --- | --- | --- |
| MCP | Names of tools and their arguments | Descriptions and other text written for the assistant |
| GraphQL | Names of types, fields, queries, mutations and arguments; error codes | Error messages |

New tools, types, fields and optional arguments aren't breaking changes.

The work still open is in the
[Stable plugins milestone](https://github.com/maritonx/easy-cms/milestone/19), except for the social
plugin, which stays on the list for now.

## Deprecations {#deprecations}

When a name changes in a minor release, the old one keeps working until the next major and
logs a warning **once per process**, with a code:

```
(node:4242) [EASY_CMS_DEP001] DeprecationWarning: POST <api>/users/login is now <api>/auth/login; the old path works through 1.x.
```

They are Node.js deprecation warnings, so Node's flags apply:

- `node --no-deprecation` hides them.
- `node --throw-deprecation` turns them into errors: useful in CI to find what still uses old
  names.
- `node --trace-deprecation` shows where each came from.

Set these with `NODE_OPTIONS`, e.g. `NODE_OPTIONS=--throw-deprecation npm test`.

Config options are the exception before 1.0: a renamed option stops startup with its new name
instead (``admin.siteUrl: is now `siteURL` ``), since a config is quick to fix and an ignored option
would quietly do nothing.

### Current deprecations

| Code | Old | New | Removed |
| --- | --- | --- | --- |
| `EASY_CMS_DEP001` | `<api>/users/<action>` (`login`, `me`, `init`, …) | `<api>/auth/<action>` | 2.0 |
| `EASY_CMS_DEP002` | `POST <api>/globals/<slug>` | `PATCH` | 2.0 |
| `EASY_CMS_DEP003` | `?fallback-locale=` | `?fallbackLocale=` | 2.0 |
| `EASY_CMS_DEP004` | `easy-cms create-admin` | `easy-cms admin:create` | 2.0 |
| `EASY_CMS_DEP005` | `easy-cms run-scheduled` | `easy-cms jobs:run` | 2.0 |
| `EASY_CMS_DEP006` | a field named `constructor` or `prototype` | another name | 2.0 |
| `EASY_CMS_DEP007` | after hooks, webhooks or `httpCache.purge` without `outbox` in the config | `outbox: true` or `outbox: false` | 2.0 turns the [outbox](./hooks#outbox) on |
| `EASY_CMS_DEP008` | Node.js older than 24.11 | Node.js 24.11 or newer | 2.0 |
| `EASY_CMS_DEP009` | a webhook with `secret` that still gets `x-easy-cms-signature` | `x-easy-cms-signature-v2`, then [`legacySignature: false`](./webhooks#the-old-signature) | 2.0 |
| `EASY_CMS_DEP010` | publishing with a localized `required` field empty in the default locale, without `requiredLocales` in the config | [`requiredLocales`](./localization#required): `'default'` or `'written'` | 2.0 makes `'default'` the default |
| `EASY_CMS_DEP011` | an update that takes a document out of the query `access.update` gave its user, without `checkAfterUpdate` on the collection | [`access.checkAfterUpdate`](./access-control#check-after-update): `true`, `false`, or a function for a rule about the status | 2.0 makes `true` the default, and answers `403` |

`EASY_CMS_DEP007` to `EASY_CMS_DEP009` are said when the server starts, `EASY_CMS_DEP010` and
`EASY_CMS_DEP011` once for each collection or global, when it happens. `EASY_CMS_DEP011` can't see
every case: a rule with `like`, or about list rows or a related document, is only answered by the
database, so look through the collections whose `access.update` returns a query before you upgrade.
`EASY_CMS_DEP007` also counts the after hooks of
plugins, so you may see it without a hook of your own. On an older Node.js,
`--throw-deprecation` stops at `EASY_CMS_DEP008`: use it on Node.js 24.11 or newer.

### In your plugins

`warnDeprecated(code, message)` from `@easy-cms/core` (or `@easy-cms/core/plugin`) does the same
for your own names. Use codes of your own:

```ts
import { warnDeprecated } from '@easy-cms/core/plugin'

export function acmePlugin(options: { apiKey?: string; key?: string }) {
  if (options.key !== undefined)
    warnDeprecated('ACME_DEP001', '`acmePlugin({ key })` is now `apiKey`; `key` goes in 2.0.')
  const apiKey = options.apiKey ?? options.key
  // …
}
```

## Security fixes

Security fixes go to the latest minor release. From 1.0, the previous major gets them too for
six months after the next major is out. Report a vulnerability as the
[security policy](https://github.com/maritonx/easy-cms/blob/main/SECURITY.md) says.

## Next steps

- [Upgrading](./upgrading): what changed in each release.
- [Backups & upgrades](./backups): back up before you deploy a new version.
