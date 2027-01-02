# @easy-cms/core

## 1.74.2

No changes in this release.

## 1.74.1

### Patch Changes

- 63a3e36: Security fix: a global with `drafts: true` that was never published, or was unpublished, could be read by everyone its `read` access allows, over the REST API, GraphQL and `findGlobal`. Drafts of globals are now hidden like those of collections: reads get the global empty (its default values) unless staff or your own code ask with `draft: true`.
  
  Before you upgrade, publish the globals with `drafts: true` that your site shows: one that was only ever saved as a draft, for example by a seed script without `status: 'published'`, is empty on the site until you do. The log names each global that is hidden. Globals without `drafts` don't change. See the [upgrade guide](https://easycms.dev/docs/upgrading#v1-74-1).

## 1.74.0

### Patch Changes

- 0d78f3b: Fixes for the GraphQL plugin:
  
  - With graphql 17, types made in `easy-cms.config.ts` for `extend` broke the whole API ("multiple types named Int") under `easy-cms serve` and in `easy-cms generate:graphql`: the config file and the plugin got two copies of graphql.
  - A mistake in a request (syntax, an unknown field, a wrong or missing variable) has the code `BAD_USER_INPUT` and says what is wrong. Wrong variables were answered as `INTERNAL_SERVER_ERROR`, hidden in production and logged as an error of the server.
  - `updateUser` takes `currentPassword` and `currentCode`, so people can change their own password or email.
  - A group whose fields are all hidden is left out; it made every request fail.
  - A null in `where`, such as `AND: null`, is refused by name.

## 1.73.1

No changes in this release.

## 1.73.0

### Patch Changes

- 06f9f10: The error for an SVG upload says why `image/*` doesn't cover it: SVG can carry scripts, so it is accepted only when `upload.mimeTypes` lists `image/svg+xml`.

## 1.72.0

No changes in this release.

## 1.71.0

### Minor Changes

- bab7ffa: `access.checkAfterUpdate` on a collection: what a document must match after an update. `access.update` returning a query says which documents a user may change, not what they may change them to, so someone could move their own branch's order to another branch. With `true` the document must still match that query, `false` allows anything, and a function returns the query to match then. The database checks it after the hooks, in the transaction of the write: a change that doesn't match is rolled back and answers `403` with the new code `OUTSIDE_ACCESS`. Drafts of a published document are checked when they are published or scheduled.
  
  `EASY_CMS_DEP011`, once for each collection: without the option, an update took a document out of the query. 2.0 refuses that. Set `checkAfterUpdate` to end the warning.
  
  The admin says why such a change was refused and keeps what was typed. The multi-tenant plugin keeps your `checkAfterUpdate` within the tenant. A custom database adapter needs `checksAfterUpdate` to be used with the option.
- 3b885c1: `localization.requiredLocales`: the locales in which a localized `required` field must have a value before a document is published. `'default'` asks for the default locale, `'all'` for every locale, `'written'` for the locale the save writes (how 1.x works). `requiredLocales` on a collection or global overrides it. Drafts may still be incomplete.
  
  `EASY_CMS_DEP010`, once for each collection and global: without the option, a document was published with a required field empty in the default locale. 2.0 refuses that. Set `requiredLocales: 'default'` to have it now, or `'written'` to keep the 1.x behaviour; either ends the warning.
  
  The admin names the language of an error in another one ("Title (Thai)"), and its link switches to that language.
- bac129f: Scheduling a document that can't be published yet says so at once. The admin lists the required fields still empty under the schedule, each a link to it, and updates the list with every save. In code, `cms.schedule()`, `cms.findSchedule()` and those of globals (and the REST API's `/schedule`) return them as `missing` on a `publish` job. It can still be scheduled, and filled in before the time comes.
- 7aef463: Two warnings about what 2.0 changes, once when the server starts:
  
  - `EASY_CMS_DEP007`: your project has after hooks (your own or a plugin's), webhooks or `httpCache.purge`, and the config doesn't set `outbox`. 2.0 turns the outbox on by default, so they will run after the response, and may run more than once when one fails. Set `outbox: true` to have that now, or `outbox: false` to keep them as they are; either ends the warning.
  - `EASY_CMS_DEP008`: the server runs on Node.js older than 24.11, the oldest version 2.0 supports.
  
  Nothing else changes in 1.x. The Booking and Multi-tenant SaaS templates now set `outbox: false`.
- b64e465: `EASY_CMS_DEP009`, once when the server starts: a webhook with a `secret` still gets the deprecated `x-easy-cms-signature` header, which 2.0 stops sending. Check `x-easy-cms-signature-v2` in the receiver (`verifyWebhook()`), then set the new `legacySignature: false` on the webhook: the old header is no longer sent, and the warning ends. Without it, 1.x sends both, as before.

### Patch Changes

- 07409fa: Upkeep of a published document (`update(…, { live: true })`, used by the nested docs, multi-tenant and social plugins, and by state machine transitions) no longer fails with "is required" because of a required field that was empty already: one filled only in another locale than the default, or added to the config after the document was published. Emptying a required field is still refused, and so is any other save that leaves one empty.

## 1.70.0

No changes in this release.

## 1.69.1

### Patch Changes

- e88a888: Signing in to one account more than `auth.maxLoginAttempts` times at once (tests, scripts, a shared account) no longer locks it for that network when the passwords are right. An attempt refused before its password is checked isn't counted any more; wrong passwords still are.
- 3848bde: Fix writes that hung or were lost on Cloudflare Workers. With `rateLimit` (on in new projects) and SQLite over HTTP (Turso), a request could end while its counts were still being saved, and every later write in that copy of the Worker waited for it: saves hung, or an audit log entry was lost. The Worker is now kept until that work is done, and a write that was stopped anyway holds up the next one for 10 seconds at most.
  
  On any host with `waitUntil` (Workers, Vercel, Netlify), the function is now also kept for webhooks, the outbox, tasks, bulk actions and search indexing started by an API request, not only for backups and emails.

## 1.69.0

### Minor Changes

- 677416a: Accounts are harder to take over:
  
  - **Sessions of staff end after 24 hours without use** (`auth.idleTimeout`, `false` to turn it off). Account lists where you are signed in, to end one session or all others.
  - **A setup code is always asked for the first admin in production**: without `EASY_CMS_SETUP_CODE` the server makes one and writes it to its log. `auth.setupCode: false` asks for none. Sites with an admin aren't affected.
  - **`auth.breachedPasswords`** refuses new passwords known from data breaches. Only 5 characters of the password's hash leave the server.
  - **Linking or unlinking a provider, setting a first password and ending sessions** need a sign-in of the last 10 minutes, or `POST /auth/confirm`; the API answers `403` with `CONFIRM_REQUIRED`. Changing your own password or email needs the authenticator app's code too (`currentCode`), counts as a login attempt when it is wrong, and the owner gets an email.
  - `auth.totp.requiredRoles` counts roles in a tenant, and providers can say whether they ask for a second factor (`mfa`). The dashboard names admins who sign in with a password alone.
  - New projects ask admins for an authenticator app in production, refuse breached passwords and keep an audit log.
  - Deactivating a user ends their sessions for good, and unlinking a provider ends those started with it.
  
  **Create a migration** (`easy-cms migrate:create session-activity`): it adds three columns to `sessions`.
- a5e039c: Safer connections (#170):
  
  - `integrationHosts` lists the private network hosts that addresses typed on the Integrations page may use, e.g. `['localhost']` for Ollama. New projects start with `[]`; without the option they keep working, with a warning in production, and only admins may enter them. `cms.outgoing.fetch` checks addresses in your own integrations.
  - Sign-in with OpenID Connect checks the ID token's signature, and reads groups from a claim that is an object.
  - `smtp()` needs STARTTLS for a server elsewhere on any port, not only 587. **If your server has no TLS, set `requireTLS: false`.**
  - `postgres({ ssl })`, and a warning in production when the database is on another network without encryption or a checked certificate.
  - A warning when requests come through a proxy that isn't trusted. `EASY_CMS_TRUST_PROXY` does what `--trust-proxy` does; `false` turns it off in the Docker image.
  - The shop limits guests' checkouts per IP and orders waiting for a manual payment per customer (`checkout.rateLimit`, `checkout.maxUnpaidOrders`); consent records are limited per IP.
  - The sitemap and `llms.txt` are kept for a minute, and read again after a change.

## 1.68.0

### Minor Changes

- da3c8a6: Security hardening from a review against OWASP ASVS 5.0: update when you can. What you may notice:
  
  - An API key needs **update** on a collection to run its state transitions and actions, also those with an `access` of their own.
  - A transition with its own `access` works only on documents its user may read. Its answer leaves out fields they may not read, and `transitionHistory` tells visitors and site members no names or form values.
  - `create` access of media fields applies to uploads too.
  - Failed sign-ins are also counted per network and per account, and an IPv6 /64 counts as one client.
  - A connection in Integrations asks for its secrets again when its address changes. Integrations mark such fields with `destination: true` (the default for `type: 'url'`).
  - A GraphQL list counts for at least 10 documents towards `limits.documents`.
  - Password links stop working when the account's email changes, and logs leave out the values of failed queries.

### Patch Changes

- f09e747: Fixed: `ui` and `join` fields were missing from the admin, and a state machine's actions didn't say which transition they make, when the server's bundle had more than one copy of `@easy-cms/core`, e.g. a Next.js app in the same monorepo as the package.
- 179e9b1: Fixed: the REST API answered 500 instead of the error's own status (401, 400, 404, 429) when the server's bundle had more than one copy of `@easy-cms/core`, e.g. a Next.js app in the same monorepo as the package. Pages and route handlers each got a copy but share one CMS, so an error from one wasn't recognized by the other. `instanceof` with Easy CMS's error classes (`EasyCMSError`, `ValidationError`, `NonRetryableError`, …) now works across copies, in your code too.
- 0217035: The links that confirm an email or set a password work once, also when two requests use one at the same time. Before, both were signed in, and of two new passwords both were answered as saved while only one was. If your site confirms emails on its own page (`auth.members.pages.verifyEmail`), send the token when the visitor presses a button, not when the page opens: mail scanners open links too.

## 1.67.0

### Minor Changes

- ff6de1a: Codes from an authenticator app (TOTP) when signing in with a password. Anyone can turn it on in Account, with ten recovery codes, and `auth.totp.requiredRoles`, or Settings → Single sign-on, says which roles must: they set one up at their next login, before they get in. An admin can reset another user's app, and `easy-cms reset-totp <email>` does it on the server. `POST /auth/login` and the other routes that sign in then answer `401` with `totp`, to finish at `POST /auth/totp`. Single sign-on, site members and API keys aren't affected. **Create a migration** (`easy-cms migrate:create authenticator-apps`): it adds the `user-totp` table. After rotating the secret, run `easy-cms secrets:rotate` before removing the old one: it encrypts the apps again too.
- 3e2150e: `postgres({ schema: 'easy_cms' })` keeps every table in a Postgres schema of its own: queries name it, whatever the role's `search_path`. Migration files don't, so the ones you have stay as they are. `easy-cms migrate:schema` moves an existing install's tables there in one transaction; the Database isolation guide shows how to do it with the site up. In your own `cms.sql`, name the schema: `easy_cms.ecms_posts`.
- ac292dc: Roles from identity-provider groups. `auth.providerRoles`, or Settings → Single sign-on, says which group at Microsoft Entra ID or another OpenID Connect provider gives which role, and people get it again each time they sign in. In none of the groups they get the default role, or can't sign in and lose their sessions; when the provider doesn't send the groups, they can't sign in and nothing else changes. A role that comes from groups can't be changed by hand. Not yet tested with a real Entra ID organization. Also: `auth.locked` no longer logs a warning as an unknown option.

### Patch Changes

- 21410a9: Security fixes: update as soon as you can. A security advisory with the details follows this release. What you may notice: only staff can read form submissions, not site members (`auth.members`); GraphQL queries of more than 10,000 tokens are refused; bulk operations still running during the update stop and have to be started again; and the first time single sign-on matches a site member by email, the password the account had is removed.

## 1.66.0

No changes in this release.

## 1.65.0

### Minor Changes

- 969e38c: A `join` field lists, on a document's page, the documents of another collection whose relationship points at it: a deal's activities, an order's lines (ADR-0082).
  
  ```ts
  { name: 'activities', type: 'join', collection: 'activities', on: 'deal' }
  ```
  
  - **Reads:** `findById` and `GET <api>/<collection>/<id>` at depth ≥ 1 give `{ docs, hasNextPage, totalDocs }`.
    - The documents are newest first (`sort`, default `-createdAt`) and up to `limit` (default 10).
    - They are read as the caller, with the other collection's `read` access, so `totalDocs` counts only what the caller may see.
    - `find` and lists don't fill it.
  - **Writes and queries:** it stores nothing. Values sent for it are dropped, and filtering or sorting by it is refused.
  - **Config check:** only a collection's top-level fields can be joins. `on` must be a top-level, unlocalized relationship of `collection` that points at this collection only.
  - **Admin:** it shows as a list in the form, with **Create** (`on` filled in) and **See all**.
  - **Lists:** the list page now reads `?where[<field>][<op>]=` from the URL as filters, as the REST API does.

### Patch Changes

- 1d69280: A state machine whose field is `status` now changes state. On a collection without drafts, each transition kept the old status: the update that writes the state dropped `status`, which only means something with drafts. `admin.calendar.color` may now name a state machine's field, as `admin.board.groupBy` already could.

## 1.64.4

### Patch Changes

- 3cb572f: The test email sent when choosing an email provider in the admin now says why it failed, not just `fetch failed`. When the provider can't be reached, the error reads `The test email to … wasn't sent, so nothing changed: fetch failed → connect ECONNREFUSED 127.0.0.1:4399`, like the key check since 1.64.3.

## 1.64.3

### Patch Changes

- e621695: A failed webhook delivery now records why it failed, not just `fetch failed`.
  
  - When the receiver is down, the delivery row and the "will retry later" warning say `fetch failed → connect ECONNREFUSED 127.0.0.1:3001`. 1.64.2 gave every logged error its cause, but this stored error was missed.
  - The same goes for other errors that are stored or shown: outbox rows, tasks, workflow steps and runs, transition effects, bulk operations, backups, AI calls, integration and email connection tests. Long text is shortened the same way, so the reason at the end stays.
  - Easy CMS's own error codes (`VALIDATION_ERROR`, …) are no longer appended to an error's text.

## 1.64.2

### Patch Changes

- 85975ee: Every error Easy CMS logs now says why it failed, not just the failed query.
  
  - A database driver's reason is often only in the error's `cause`, behind Drizzle's "Failed query: …". 1.64.1 added it to REST's log line. Now the background work does the same: rate limits, the outbox, tasks, jobs, backups, email, webhooks, realtime, search, actions and health checks. An example is `rateLimit: counts not saved: Failed query: … → sorry, too many clients already`.
  - JSON logs (`logs: { format: 'json' }`) write the error's causes under `error.cause`.
  - When a message is too long (a job's stored error keeps 500 characters), the query is shortened and the reason stays. Causes are joined with ` → `, as in REST's log line, which used ` — ` for jobs before.

## 1.64.1

### Patch Changes

- c362add: A unique value the database catches is a 400, a development start no longer blocks `migrate`, and REST logs say why a query failed.
  
  - Unique fields: when the database's unique index refuses a write (two saves at once, or a value a `beforeChange` hook set after the check), SQLite and Postgres now answer like the check before the write: a `ValidationError` on the field, 400, "must be unique". Before, it was a 500. Unique errors have `rule: 'unique'`, and the admin says it in Thai too.
  - Migrations: a development start on a database set up by `easy-cms migrate`, with nothing to push, no longer records a development push, which made `migrate` refuse the database from then on (e.g. `easy-cms admin:create` without `NODE_ENV=production`). When there is something to push, it warns first.
  - REST: a failed request's log line, and outside production its answer, includes the database's reason after Drizzle's "Failed query", e.g. "remaining connection slots are reserved".
  - Docs: database isolation reads CMS content through the Local API or REST. When the app needs SQL, grant it content tables one by one, never `ALL TABLES` (which covers users, sessions and API keys). L2 explains a reused role's `search_path`.

## 1.64.0

No changes in this release.

## 1.63.0

No changes in this release.

## 1.62.0

### Patch Changes

- 8fdef6c: Search in every language, an honest telemetry status, and Thai spacing.
  
  - Admin: ⌘K search finds a localized title in any language, as the list's search does since 1.61.5,
    and shows it in the language being edited first.
  - Search: each locale's index entry holds that locale's own values only, not fallbacks, so an
    English search no longer finds a post that has only Thai text. Indexes of a search engine heal on
    each document's next save; run `easy-cms search:reindex` to fix them all at once.
  - Admin: the dashboard says when telemetry is on but no OpenTelemetry SDK takes its traces or
    metrics, instead of "OpenTelemetry".
  - Admin: in Thai, a space around a label is kept only next to a label that isn't Thai: "เพิ่ม Post"
    but "เพิ่มดีล" (1.61.5 spaced Thai labels too).
  - Docs: localization's limits (#586, #587, #588); spans without a request in observability; a
    hook's `data` on an update is the whole merged document, not only the changed fields.

## 1.61.6

### Patch Changes

- b208eee: With `writeConnections`, a REST request that may write (anything but `GET` and `HEAD`) now looks up its session or API key, and runs `onRequest`, on the connections for writes too. Before, that lookup waited for a read connection, so saves still queued behind slow reads. Session and API key lookups also no longer count their matches, which was one more query on most requests.

## 1.61.5

### Patch Changes

- 7fb7d80: Site members, translations and telemetry fixes.
  
  - Members: the admin has a `/verify-email` page, so the default confirmation link works without
    `auth.members.pages`. The admin login says "Confirm your email first" instead of "Invalid email or
    password", and signs a member out again instead of leaving them signed in. A member who resets
    their password through the admin sees that it changed instead of being sent into the admin. Too
    many sign-ups answer with their own message.
  - Translations: the list's Translations column counts the default language as missing when it is
    empty and another language has a value. The list search matches a localized field in any
    language, as the rows show the first language that has one. Thai labels no longer run into the
    Thai text around them.
  - Telemetry: `http.route` and span names are route templates only: a custom endpoint's `path`
    (`/u/:name`), a built-in route (`/api/cms/:collection/:id`), else `other`. Values from the path
    no longer reach spans or metrics. The outbox run after a save is a trace of its own
    (`easy-cms outbox.run`), linked to the save's span. `examples/otel` passes `metricReaders`.

## 1.61.4

No changes in this release.

## 1.61.3

### Patch Changes

- 1d1ef04: Scheduled backups run on a long-running server again when nothing else in the config is scheduled. `createEasyCMS` started the scheduler only for scheduled publishing, webhooks, email, `jobs`, the outbox and realtime, so a site whose only scheduled work was `backups: { frequency: 'daily' }` never made its backups until `easy-cms jobs:run` or `<api>/jobs/run` ran. The scheduler now starts whenever the database can make backups (SQLite, or another database with `backups.sqlite`): an admin can set the schedule in Settings → Backups without a `backups` in the config, and the same runs finish backups a stopped process left, mark interrupted ones failed and send failed copies to destinations again.
  
  A restored backup no longer shows itself as running. The copy was made while the backup's own record said "running", so after a restore the Backups page showed it running and "Back up now" answered 409 "A backup is already running" until a jobs run marked it failed 30 minutes later. The copy now holds that record as done, with its file name and places (its size isn't known until the copy is compressed). `Database.backup()` takes an optional `{ replace }`, the record to write differently in the copy; the SQLite adapter writes it into the file it copied to, and a copy made through `backups.sqlite` (Postgres, Turso) gets it before it is written out.

## 1.61.2

### Patch Changes

- 4f69d14: The audit log check now finds an entry copied over another, and the id counter set back. Before, entries were signed without their id, which the database assigns after signing. Copying every column but the id from one entry onto another erased the second entry, and the check found nothing. Each entry is now signed with its id as well, in a second write after the insert. Entries written by older versions still check out, and the first check signs them with their ids. Until then, a copy of one is found by its duplicate signature. Deleting the newest entries and setting the counter back (`sqlite_sequence`, Postgres `setval`) let new entries take their ids, so no id was missing. Each server now remembers the ids it wrote and checked lately. When one comes back, it logs an error and records `audit.rewound`, which every check counts as missing. A check also counts the newest entries deleted right away, not one check later. A server remembers ids only while it runs, so compare the last id in the server's log for what happened while none ran. In the admin, the check's result and the dashboard no longer say "1 entries were changed".
- 5fe845f: Running an `easy-cms` command (`admin:create`, `seed`, `migrate`) while `nuxt dev` runs no longer loses the dev server's writes. With the SQLite file in the project root (`file:./cms.db`), the command deleted `cms.db-wal` and `cms.db-shm` when it exited, the dev server went on writing to the deleted files, and soon its routes failed with "Failed query". The cause was in `nuxi dev`: whenever a file in the project root changes, it reads the file to see whether its contents changed. Closing that file drops every SQLite lock the dev server's process holds on it, so the command took itself for the last connection and cleaned up the WAL. In development the module now makes those reads of the database files fail, and `nuxi dev` compares their modification times instead. The SQLite adapter lists the files it keeps locked (`lockedFiles`, a new optional member of `DatabaseAdapter`).

## 1.61.1

### Patch Changes

- 45b5caa: Workflows: an event goes to one `step.waitForEvent` of a run. A run that waited twice for the same event (and `match`) was let through both waits by a single `sendEvent`; now the second wait takes another event, the oldest first, and an event sent after the run started but before it got to its wait still counts.
  
  Workflows: a run no longer misses an event sent while it was stopping to wait. An event that arrived after the run looked for it, but before the run was saved as waiting, woke no one, and a wait without a timeout could hang until another event of that name came; the run now looks again after it stops and goes on.

## 1.61.0

### Minor Changes

- cf65a38: Validation errors name the built-in check that failed: each error from the REST API (and `ValidationError.errors`) has `rule` (`required`, `email`, `number`, `date`, `option`, `minLength`, `maxLength`, `min`, `max`, `minItems`, `maxItems`) and, for limits, `params` (`min` or `max`). The admin says these in its own language, so a Thai editor reads "ต้องเป็นอีเมลที่ถูกต้อง" instead of the server's English; a field's own `validate` message shows as written.
  
  The admin: messages show at the top centre, so an error no longer covers Save; the list actions' More menu takes the focus, moves with the arrow keys, closes with Escape back on More, stays on the screen and has finger-sized items on a phone; saving a view is an outlined button beside New; the row height and columns buttons wrap together; and on a phone the filters are one row that scrolls sideways under the search, so the rows show sooner.
- 400e568: A form of your own in place of the edit page's (#390): `admin.edit.component` on a collection or a global draws the title, the fields and the tabs, when creating, editing, in the drawer and for globals. Fields in the side column, side panels and Save stay the admin's. The component gets the form as `doc` and the save's `errors` by path, and sets fields with `set-field`; the error summary still lists every error and links to inputs with `id="field-<path>"`. Setting it with `admin.layout` is a config error.
- 0f9addc: List actions and components in the admin's headers (#508).
  
  - `listActions` on a collection: buttons beside **New** that run your code once with the list's filter (`run({ where, input, user, cms })`), e.g. **Sync now**.
    - `fields`, `confirm`, `primary`, `when` and `access` work as for actions. After two buttons the rest go in **More**, and on small screens all of them do.
    - By default, whoever may update the collection may press them. With `auth.rbac`, `default: 'admins'` list actions are rights of their own in Settings → Roles.
    - Also `POST <api>/<collection>/list-actions/<name>` and `cms.runListAction()`. Each run is in the audit log.
  - `admin.list.header`: components above a list's table. They get the list's `query` and send `query` events.
    - A `where` they send replaces the list's filter and shows in it, so users see it, can remove it and can save it in a saved view.
  - `admin.edit.header` on collections and globals: components beside Save and Publish, with the usual element properties and `set-field`.
  - New hooks `data-ecms="list-header"` and `data-ecms="edit-header"` join the CSS contract.
  - In Studio, components from your own admin modules say they show once the project is exported, instead of "not available".
- acc9009: Ways of showing a list of your own (#387): `admin.list.layouts` adds buttons beside List, Calendar and Board, and a component from `admin.modules` draws the documents in place of the table (`?show=<name>`). It gets `docs`, `total`, `page`, `totalPages`, `query`, `selection` and `loading`, and sends `query`, `select`, `open` and `navigate`. `admin.list.table: false` leaves the table out, and saved views remember the layout (`show` in `admin.views`).

## 1.60.0

### Minor Changes

- 0ca34ff: Admin theme (#389):
  - **Font:** `admin.brand.font: { family, stylesheet?, origins? }`. It comes before the admin's own fonts, so Thai is still drawn. The admin's CSP opens `style-src` and `font-src` only for the stylesheet's origin and `origins`; `https://fonts.gstatic.com` is added for a Google Fonts stylesheet.
  - **Favicon:** `admin.brand.favicon`, a path or an `https://` URL. Without one, the admin's icon is drawn in `brand.color` from the first paint.
  - **`admin.css`:** stylesheets loaded after the admin's own, on the login page too. Like `admin.modules`, they are files or package exports, served at `<api>/admin/ui/css/<n>.css` with an ETag, and given as code in Studio. Plugins' come first and the config's own last. Nuxt and Next.js builds trace them.
  - **The contract:** the admin's CSS variables (`--brand`, `--surface`, `--radius`, `--font`, `--font-base`…) and new `data-ecms` hooks (`app`, `topbar`, `sidebar`, `nav`, `main` with `data-ecms-view`, `page-header`, `edit-sidebar`, `auth`) change only with a changelog note. The brand's color and font are now set in a stylesheet before `admin.css` (not inline), so `admin.css` can change them.
  
  See the new Admin theme guide.

## 1.59.0

No changes in this release.

## 1.58.0

### Minor Changes

- 945a569: A collection with a state machine shows it as a small diagram in the edit page's side panel (ADR-0076): the document's state, the transitions the user may make from it, and those not ready yet (dashed, with the guard's or `requires`' reason), drawn top to bottom with the same layout as Studio's diagram. `layoutStateGraph(graph, { direction: 'down' })` lays a machine out for a narrow panel; `stateGraph` and its types are exported from `@easy-cms/core`, and the admin schema carries each collection's `stateGraph`.
- 518d32a: The admin's words fit any system (ADR-0078, #525): the dashboard's tiles are headed by their menu groups instead of "Content", a list's create button says "New {singular}" ("New Deal") instead of "Create new", and the dashboard's subtitle no longer mentions content. `admin.messages` replaces any admin text by language (keys outside semver; unknown ones are skipped with a console warning). With `admin.brand.name`, the page's `<title>` is the brand's from the first paint, the Jobs page and System panel no longer say "Easy CMS" except beside the version, and the brand and texts also come with the admin schema (Studio shows them). The media library takes `admin.group` from a `media` collection in the config, and `admin.group: false` passes validation as documented. Tests or scripts that look for "Create new" need the new label.
- f161481: Board mode (Kanban, #512): `admin.board: { groupBy, fields? }` gives a collection's list a **Board** beside List and Calendar, a column per option of a select field, or per state of its state machine (ADR-0076). Drag a card, or use its **Move to…** button from the keyboard: a select is updated; a state card moves only along a transition the user may make, with its form, confirmation and guard reason. Filters, search and order apply, saved views remember the board (`views: [{ …, board: true }]`), and with `realtime: true` others' moves show live. The admin schema's actions carry their transition's `from` and `to`.
- f55572a: Computed fields (ADR-0075, #510): `computed: { mode, deps, compute }` on a field works its value out from the fields beside it. `stored` values are worked out on every save and written to a column (filter, sort and index them); `virtual` ones are worked out when read and can't be filtered or sorted by. Values sent for them are dropped. The admin shows them read-only and updates them while editors type, from `POST …/compute` (`cms.compute`, `cms.computeGlobal`). `easy-cms recompute <collection>` (`cms.recompute`) works stored values out again after a formula changes, and `migrate:create` reminds you when a migration adds one. GraphQL inputs and MCP tools leave computed fields out.
- 89ba51f: Dashboards made in the config (ADR-0078, #527). `admin.dashboard` takes stat widgets (`{ type: 'stat', label, collection, where?, sum?, avg? }`: a count, or a sum or average computed by the database) and list widgets (`{ type: 'list', label, collection, where?, sort?, limit?, fields? }`), within each user's read access, with `$me`/`$today` in `where`; a click opens the list filtered alike. The built-in panels go by name (`attention`, `collections`, `drafts`, `recent`, `scheduled`, `system`): name any and the list is the whole page, in order; widgets alone come after the page as before, so existing configs look the same. Every entry takes `roles`. `admin.home` (a path, or a function of the user) opens the admin elsewhere after login; the menu's Home still opens the dashboard. New `cms.aggregate(collection, { sum | avg, where })` and an optional `aggregate` method for database adapters (the Drizzle adapters have it). The admin schema's `dashboard` is now `{ items, layout }`.
- 7c806cd: `@easy-cms/core/state-diagram` (#515): a collection's `stateMachine` as plain data (`stateGraph`: states, transitions, whether each has `access` or `guard`, and warnings for states nothing leads to or nothing leaves) and where to draw it (`layoutStateGraph`: columns from the initial state, curves forward, arcs back). No Node.js imports. Studio draws its State machine panel with it, and the admin will use the same layout.
- 8bba1f1: State machines (ADR-0076, #511): `stateMachine: { initial, states, transitions }` on a collection adds a state field and one action per transition. `cms.transition()` (also `POST …/<id>/transitions/<name>`, GraphQL `transition<Type>` and an MCP tool) checks the state it starts from, `access`, `requires` and `guard`, runs `before`, and writes with compare and set, so of two concurrent transitions one wins (409). States can `lock` fields; the state changes only through transitions. Each transition is recorded (`cms.transitionHistory`, shown in the edit page's side panel), and its `effect` runs after commit, retried by `runJobs` until it succeeds. Actions get `disabled`: a button greyed out with a reason.
- 6ce3a0f: Task queue (ADR-0077, #513): `tasks: [defineTask({ name, run, retries?, backoff?, concurrency? })]` and `cms.jobs.enqueue(name, payload, { delay?, runAt?, idempotencyKey? })` run one-off work in the background, now or later, retried with backoff until it succeeds (`NonRetryableError` fails at once). Tasks live in the database, claimed with a lease, and run right after they are enqueued (after commit inside `cms.transaction`) or with the jobs. Task names and payloads are typed from the config. `cms.jobs.get/list/cancel/retry/idle`; finished tasks are removed after `taskRetentionDays` (30). Settings → Jobs gets a Tasks tab with retry and cancel. `runJobs()` returns `tasks: { ran, failed }`.
- 8901930: `$me`, `$now`, `$today`, `$startOfWeek` and `$startOfMonth` in a `where` (ADR-0078, #526): the server puts in the user who asks and the start of the day, week (Monday) or month in `timeZone`, wherever a `where` goes (Local API, REST, GraphQL, realtime, `read` access that returns a `where`, the admin's views). One saved view, such as "Mine, closing from today", shows each user their own documents. Without a user, `equals`/`in` on `$me` match nothing. GraphQL's `DateTime` takes the time names in filters (writing one to a document still fails as an invalid date). In the admin, such conditions read in words on their chips ("Owner is me", "Close date from today") and the filter panel keeps them as they are.
- 7b0073a: Durable workflows (ADR-0077, #514): `workflows: [defineWorkflow({ name, version?, run })]` and `cms.workflows.start(name, input, { id? })` run a function over minutes or days, step by step: `step.run` (kept, retried with backoff, `StepFailedError` to catch and undo), `step.sleep`, `step.waitForEvent` (with `match` and `timeout`; events sent meanwhile count) and `step.now`/`step.random`. Runs are replayed from their recorded steps, advance as tasks of the queue, and need attention instead of guessing when a deploy changed their steps. `cms.workflows.sendEvent/get/list/cancel/retry`; Settings → Jobs gets a Workflows tab with each run's steps, retry and cancel. Tasks get `now` in their arguments.

### Patch Changes

- 7b0073a: Settings → Jobs is easier to work with: a **Needs attention** bar links to each tab with failures and the page opens on the first one; tab numbers count only failures; tabs scroll and tables turn into labelled cards on small screens; the page loads again every 15 seconds while in view, with **Refresh** and when it was updated; failed tasks are grouped by error, with **Retry all failed** for tasks and workflow runs (`POST <api>/admin/jobs/tasks|workflows/retry-failed`); a task's payload and a run's input and output can be shown; failed runs open with their error; cancelling a task or a run is asked first; a page that couldn't load offers to try again. The Scheduled publishing tab no longer shows when nothing uses `schedule`.

## 1.57.3

### Patch Changes

- 06f4723: `plugin-nested-docs`, `plugin-form-builder` and `plugin-social` import no Node module, so they run in browsers too: Studio (ADR-0074) runs them for real instead of leaving them out. Random values come from Web Crypto; HMAC and reading a file from `@easy-cms/core/internal`, whose `hmac` now also does SHA-1 (X's OAuth 1.0a signature) and is exported there. With an older core they fall back to Node's modules, as before.

## 1.57.2

### Patch Changes

- b78cf4e: `provideAdminModules({ [specifier]: code })` in `@easy-cms/core/internal` gives admin modules (`admin.modules`) as code rather than files, for where there are none to read: Studio (ADR-0074) uses it so the SEO panel, the tenant Members page and the color field show in its admin, instead of each being logged as not found.

## 1.57.1

No changes in this release.

## 1.57.0

### Minor Changes

- 0d6260d: A browser build of core, for Studio (ADR-0074): bundlers that set the `easy-cms-browser` export condition get `dist/browser/`, with no Node module. Hashes, MACs, HKDF, AES-GCM and scrypt come from @noble (the same results as `node:crypto`), request context follows one request at a time, and what needs a disk (config files, disk storage, uploads from a link) says so when used. Node, Bun, Deno and Workers keep the build they have: the condition has a name no runtime sets.
  
  `@easy-cms/drizzle` imports no Node module: it takes them from core, or from Node itself beside an older core.

## 1.56.2

No changes in this release.

## 1.56.1

### Patch Changes

- f3562ba: Fixes from GitHub code scanning:
  
  - Telegram notifications escape `"` too, so a link stays inside its `href`.
  - Uploaded file names with a long run of separators, and paths with many `/` in `routes.api` or `admin.path`, are trimmed by loop instead of regular expressions that could be slow on such input.

## 1.56.0

### Minor Changes

- c4103eb: AI usage tells more, still without prompts: each request records `attempts` (2 when a 429 or 5xx was tried again, which providers may bill), `imageBytes` (the images sent, after picking the smallest copy at least 1024 pixels wide) and `promptHash` (of the feature, the document and the text). Settings → Integrations → AI shows **Retries** and **Asked again** per feature. The daily limit still counts requests.
  
  Schema: three columns in the `ai-usage` table, for sites with `ai` (the AI plugin). Create a migration with `easy-cms migrate:create` after upgrading.

## 1.55.0

### Minor Changes

- 8f795b6: GA4 purchases from the server (ADR-0073, phase two). Connect Google Analytics 4 in Settings → Integrations, in the new Analytics category (Measurement ID and API secret, with a Test button), and the server sends `purchase` when a shop's order is paid and `refund` when it is refunded, through GA4's Measurement Protocol: once per order, in the currency's main unit, retried by the `analytics:ga4` job.
  
  - At checkout, the shop's client sends the Google Analytics client and session IDs from the `_ga` cookies, only with the customer's consent to analytics. They are kept on the order (`analytics`, read by staff only); without consent nothing is kept or sent.
  - With GA4 connected, the page no longer pushes its own `purchase`, so it isn't counted twice.
  - Schema: a new hidden `analytics-hits` collection (plugin-analytics) and an `analytics` field on orders (plugin-ecommerce). Create a migration with `easy-cms migrate:create` after upgrading.

## 1.54.0

No changes in this release.

## 1.53.0

No changes in this release.

## 1.52.2

### Patch Changes

- dcd3c84: Cloudflare Turnstile says what is wrong instead of only "Verification failed":
  
  - `formBuilderPlugin` and `auth.members.signUp` refuse a `turnstile.secretKey` that is the site key or has spaces around it, at start.
  - When Cloudflare refuses the secret key, or can't be reached, the server logs it once.
  - `<easy-form>` keeps Send off until Turnstile has answered, and again after each try and when the token expires, so it no longer sends an empty, used or expired token.
  
  `auth.members.signUp` is checked again at start (its role, `verifyEmail` and `turnstile`): since 0.60 these checks read the old `signup` name.

## 1.52.1

No changes in this release.

## 1.52.0

### Minor Changes

- c3ff9ab: `easy-cms build:admin` builds admin components written in Vue (`.vue`), React (`.tsx`, `.jsx`) or Svelte (`.svelte`) into the admin's module (#443): one ES module without imports, in `admin/dist/components.js` for `admin.modules`, with a custom element per component named after its file and the component's styles in its shadow root. Components get the admin's properties as props, plus `change`, `setField` and `navigate` (typed `AdminComponentProps` from `@easy-cms/core`). The new `@easy-cms/admin-build` package holds the build (Vite); install it with the framework's Vite plugin. `--watch` builds again as files change. A missing `admin/dist/…` module now says to run `easy-cms build:admin`. The Nuxt, Next.js and standalone examples each have one (Vue, React, Svelte).

## 1.51.0

### Minor Changes

- 4b45bee: `admin: { enabled: false }` turns the admin UI off in every adapter (#442), for a team with an admin app of its own. Next.js's admin route answers 404 (and logs that the file can go), the Nuxt module leaves the admin out of the build, `easy-cms serve` answers 404 at the admin and at `/`, and the Workers build leaves the admin app out. The API, auth and sessions work as before; the routes only the admin UI uses (`<api>/admin/ui/*`) answer 404. Password, invitation and verification emails link to `auth.members.pages` for everyone (warned at start when they aren't set), and provider sign-in ends on the site (the `redirect` given, when a path of the site, else `admin.siteURL` or `/`). `admin: false` is refused with this way to write it.

## 1.50.0

### Minor Changes

- 53cd63a: Endpoints take `access`: who may call them, answered with `401` or `403` before the handler runs. The config takes `onResponse`, run on each API response to add headers, log or replace it, and `onError`, run when an API request fails to report the error or send a different response; both may be lists, so plugins add theirs (#440, ADR-0072).
- 016188f: SQL and data migrations, and `easy-cms seed` (#441). `easy-cms migrate:create <name> --empty` writes an empty SQL migration to write yourself (your app's own tables, views, indexes), run and recorded with the others. `--data` writes the config's changes with a `<name>.ts` data step (`export default async (tx) => {}`, typed `DataMigration`) that runs after the SQL in the same transaction, so a failure rolls both back. `migrate:status` marks migrations with a data step. `easy-cms seed` runs `easy-cms/seed.ts` (or `--file`), whose default export gets the Local API (typed `Seed`); in development it pushes the schema first unless the project has migrations. The Next.js starter template seeds with it.

## 1.49.0

### Minor Changes

- 5a1ae83: `cms.transaction(async (tx) => …)` runs several writes as one: every read and write inside joins the transaction, it commits when the function resolves and rolls back when it throws. Access rules, validation and hooks apply as usual; `before*` hooks run inside, while `after*` hooks, webhooks, `cms.on()` listeners, `cms.emit()` events and realtime events wait for the commit and are dropped on a rollback (#439, ADR-0072).
  
  `` cms.sql`select … ${value}` `` runs raw SQL with each value as a bound parameter, in the transaction when inside one. It goes around access rules, hooks, validation and versions.

## 1.48.0

### Minor Changes

- 4b8f02c: Live updates in the admin for collections with `realtime: true` (ADR-0071). Lists change rows on screen in place, grey out rows deleted elsewhere, and count new or moved documents as "N changes — Show" instead of moving rows under the cursor; a "Live" dot shows the stream's state. The edit page and the drawer load another save by themselves when nothing is unsaved, and otherwise say "This document was saved elsewhere" with "Load new version (discard mine)" or "Keep mine", asking before a save overwrites it; a deleted or no longer readable document turns saving off and keeps what was typed. Each browser tab uses one stream for all of it. `createClient().subscribe()` takes `{ lastEventId }` to start after an event, and its handle tells `lastEventId`, to change subscriptions without missing events; the admin schema says which collections are `realtime`.

## 1.47.0

### Minor Changes

- 9e23a9e: Realtime: apps subscribe to changes in collections with `realtime: true` (ADR-0070). `GET <api>/realtime?s=posts` is a Server-Sent Events stream of `create`, `update`, `delete`, `publish` and `unpublish`, each with the document as the subscriber reads it over REST (access, field access, drafts), and `Last-Event-ID` resumes. `createClient()` gets `subscribe()` and `live()`, `@easy-cms/next/live` and `@easy-cms/nuxt` get `useLive()`, and the Local API gets `cms.subscribe()`. Saves on any instance reach every instance's subscribers within `realtime.pollMs`. Needs a migration for the `realtime-events` table. `easy-cms serve` no longer logs "Premature close" when a client leaves a stream.

## 1.46.1

No changes in this release.

## 1.46.0

### Minor Changes

- 04e00e5: Who may sign in, set in the admin (#409, ADR-0068). In Settings → Single sign-on, admins choose who uses a password (everyone, only admins, or break-glass accounts chosen from admins with a password) and which email domains sign themselves up with a provider, and as what role, over `auth.password` and `auth.providerSignUp`, which stay the default. Changes apply at once on every server within 30 seconds, end the password sessions of accounts that lose their password, and are in the audit log (`sign-in.rules`); the admin is told how many accounts and sessions a change affects before saving.
  
  Saving is refused when afterwards no admin, or the admin saving, could sign in; the last admin on the break-glass list can't be deleted, deactivated or demoted. Sign-up refuses domains anyone can get an address at (gmail.com, outlook.com…), `admin`, and roles that can change other accounts; the same in `auth.providerSignUp` is warned about at start and on that page. `auth.locked` keeps the config's rules, and `easy-cms reset-sign-in` forgets the admin's. No migration.

## 1.45.0

No changes in this release.

## 1.44.0

### Minor Changes

- b765b61: Passwords are hashed with scrypt N=2^15, r=8, p=3 (32 MB) instead of N=2^17, r=8, p=1 (128 MB): as strong by OWASP's measure, and small enough for a Cloudflare Worker. Older hashes still verify and are replaced at the next sign-in. Core imports Node's modules only in one place now, the first step to running on Bun, Deno and Cloudflare Workers (ADR-0067).

### Patch Changes

- fb5f6e9: Steps toward Cloudflare Workers (ADR-0067):
  
  - In production, a database whose last migration matches the config starts even without the migration files on disk. Workers have no disk, and some container images leave the files out. A config that changed since that migration is still refused.
  - `jiti`, used to read `easy-cms.config.ts`, is loaded only when a config file is read. Loading it at startup stopped a Worker.
  - On Cloudflare Workers the client's IP comes from `CF-Connecting-IP`, for rate limits and the audit log.

## 1.43.1

No changes in this release.

## 1.43.0

### Minor Changes

- b1f8284: Sign-in providers turned on in the admin (ADR-0066). `signInPlugin()` from `@easy-cms/auth-oauth` adds Google, Microsoft, GitHub and OpenID Connect to Settings → Integrations → Sign-in: an admin enters the app's keys, copies the redirect URL, tests a sign-in at the provider (nobody is signed in by it), then uses it for sign-in. The config's `auth.providers` stay the default; an admin can turn them off, and a connection with the same id takes a provider's place. `auth.locked: true` keeps sign-in as the code sets it. A change after which no admin could sign in is refused, and `easy-cms reset-sign-in` goes back to the config's providers. Turning a provider off signs out the people who used it: sessions record how they started (`password` or a provider's id). Integrations with the same `app.shared` keep one set of app keys, so Google Drive backups and signing in with Google use one Google Cloud app. `cms.signIn` lists the providers signing people in now.
  
  Needs a migration: a `method` column on `sessions` (see Upgrading → 1.43).

## 1.42.1

### Patch Changes

- eede511: Backups work on serverless hosts (Vercel, Netlify): a backup goes on after the admin's request has its answer, and was cut off when the function stopped (on Turso: "Failed query: select … from ecms_login_attempts"). The API handler now asks the host to keep the function running for work after the response, with Next.js's `after`, Nitro's `waitUntil`, or Vercel's and Netlify's own (`ApiHandlerOptions.waitUntil` to pass one), and a backup that never started is made by the next jobs run after two minutes instead of thirty. `cms.settle()` waits for such work, emails being sent included.

## 1.42.0

### Minor Changes

- 020e266: Email providers chosen in the admin (#404). `@easy-cms/plugin-email` adds Resend, Postmark and Brevo to Settings → Integrations → Email, and `smtpProvider` from `@easy-cms/email-smtp` any SMTP server: an admin connects one and sends with it after a test email to themselves, while the config's `email` stays the default. Their webhooks mark each email in the log as delivered, bounced or reported as spam, and addresses that bounced for good or reported spam go on a suppression list (Settings → Email) that gets no more email, except emails people ask for after a spam report. `defineEmailProvider()` writes your own. `EmailAdapter.send()` may return the provider's `{ id }`; `email.bounced` and `email.complained` are new system events, sent by `@easy-cms/plugin-notify` to chats that tick them. Needs a migration: a new `email-suppressions` table and three columns on `email-log`.

## 1.41.0

### Minor Changes

- 5390273: Backups set up in the admin, and sent to destinations (#395). Settings → Backups now changes when backups run, how many to keep and where they go (what the config sets wins): this server, and destinations that plugins add through Integrations (`backups` on an integration: `put`, `get`, `delete`), each with its own number to keep. A destination that fails is tried again after 1, 5 and 30 minutes, then `backup.failed`; downloads come from any place that has the file; the page warns while backups leave the server unencrypted. OAuth integrations take their app's keys (client id and secret) in the admin, with the redirect URI to copy; environment variables still win, and the Facebook Page channel uses it. Turso and other remote libSQL databases are backed up by copying them into a local SQLite file.
  
  Needs a migration: a new `admin-settings` table and a `copies` column on `database-backups` (see Upgrading → 1.41).
- 45216de: `backups.frequency`, `at` and `keep` in the config are defaults an admin can change in Settings → Backups, where **Use the code's** sets one back; `backups.locked: true` keeps them as the config sets them. Settings → Jobs lists the backups job when the admin schedules backups, too.
- 51c7646: A log of emails sent, in Settings → Email: when, to whom (blind copies only counted), the subject, its kind and how it went (sent, waiting with its tries, or not sent with why), searchable and filtered by state and kind, for admins of the whole site. It never keeps an email's content, whose links sign people in. Kept 30 days (`emailLog: { keepDays }`, or `emailLog: false` for none). `EmailMessage.tag` names an email's kind and isn't sent; Easy CMS's own emails and the shop's, forms' and teams' are tagged.
  
  Needs a migration: a new `email-log` table for apps with `email` (see Upgrading → 1.41).

### Patch Changes

- d50e7b5: `@easy-cms/plugin-backups`: backup destinations connected in Settings → Integrations → Backups (#395). **Google Drive** through a Google Cloud app of your own (keys entered in the admin or `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`), the `drive.file` scope, a folder of its own and resumable uploads; a token Google took back fails at once and says so. **S3-compatible storage** (Cloudflare R2, Backblaze B2, AWS S3, Wasabi) through `@easy-cms/storage-s3`, checked by writing and deleting a small file. Core passes the OAuth app's keys to an integration's `test` and `backups` (`app`), and lists the plugin among the official ones.

## 1.40.0

### Minor Changes

- 1c56981: Actions (#386): buttons that run your code on a document, declared on a collection (`actions`). They show on the edit page (an Actions menu, or a button of their own with `primary`), in a list row's menu and in the bar of selected documents, and in ⌘K. Easy CMS checks who may press them (whoever may update the document, `access`, and with `auth.rbac` a right of its own in Settings → Roles unless `default: 'editors'`), `when` they apply, and their form (`fields`), asks first with `confirm`, runs them in bulk through background operations, records each run in the audit log, and says what they did (`message`, `open`, or `ActionError`). Also `POST <api>/<collection>/<id>/actions/<name>`, `POST <api>/<collection>/actions/<name>` and `cms.runAction()`.

## 1.39.1

### Patch Changes

- 2f7e8f6: No more "collections.social-posts.admin.permissions is not an option Easy CMS knows" warning: `admin.permissions` on a collection (the publish right, which `@easy-cms/plugin-social` sets) is a known option. The known option lists of a collection's and global's `admin` are now checked against their types, so they can't fall behind again.

## 1.39.0

No changes in this release.

## 1.38.0

No changes in this release.

## 1.37.0

No changes in this release.

## 1.36.0

### Minor Changes

- d5bdd31: Social posts (#312). The new `@easy-cms/plugin-social` (experimental) adds Social posts to Content: a text, a link, an image and the channels it goes to, each with its own text if needed. Channels are connections on the Integrations page; the first is a signed webhook to a Make, n8n or Zapier scenario. **Share on social media** on a document writes a post from it; the Posting panel posts now or at a time, each channel on its own with retries after 1, 5 and 30 minutes and Retry, says up front what would stop it (an image channels can't fetch, an unpublished source), and links to each post. Posting needs `publish` on the collection, a right of its own in Settings → Roles. Projects with the plugin get a new `social-posts` table: run `easy-cms migrate:create`.
  
  Core: `admin.permissions: ['publish']` lets roles be given `publish` on a collection without drafts. The notify plugin tells about `social.failed`.

## 1.35.1

No changes in this release.

## 1.35.0

### Minor Changes

- 512a515: AI translation (#358). With `@easy-cms/plugin-ai` and `localization`, a localized text, textarea or rich text field edited in another locale has **Translate from <default>**: the translation goes into the field for review, with Undo. Rich text is translated by its text pieces only, so marks, links, lists and blocks stay in place (blocks' text fields are translated too); an answer that loses the shape is refused. A document still missing translations in a locale offers to translate them all at once, one request per field, with Undo. Core registers the `translate` AI feature and serves `POST <api>/admin/ai/translate` for users who may change the document.

### Patch Changes

- 1b9b334: AI SEO (#358). With `@easy-cms/plugin-ai`, the SEO plugin's search result preview has **Write title and description with AI**: one request writes both from the document's title and text, within the plugin's good lengths and in the language being edited, into the meta fields for review with Undo; replacing values asks first. The plugin registers the `seo` AI feature, `aiSource` changes the text sent, and only users who may change the document can use it. Core's `cms.ai.languageOf(locale)` names the language to write in.

## 1.34.0

### Minor Changes

- a0a323f: AI alt text (#358). With `@easy-cms/plugin-ai`, an image's Alternative text in the media library has a **Write with AI** button: the model looks at the image and writes one sentence (at most 125 characters) in the language being edited, into the field for review, with Undo beside it. Upload fields mark images without alt text, opening the file to add it. Core registers the `alt-text` AI feature (on by default; admins can turn it off) and serves `GET <api>/admin/ai/status` and `POST <api>/admin/ai/alt-text`, for users who may change the file.

## 1.33.0

### Minor Changes

- 69417d3: Real logos on the Integrations page. An integration's `icon` can be its logo: SVG `paths` (e.g. from simple-icons) with a brand `color`, which the admin swaps for the text color where it wouldn't show (a black logo in dark mode); only path data and `#rrggbb` colors are accepted. Telegram, Anthropic, Gemini and OpenAI now show theirs (simple-icons and Iconify's `logos`, both CC0, bundled at build time).
- 6098969: AI providers (#357). The new `@easy-cms/plugin-ai` adds Anthropic (Claude), OpenAI (GPT), Google Gemini and OpenAI-compatible servers (Ollama, OpenRouter) to the AI category of Settings → Integrations: accept the provider's policy, paste the key (or set `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`), find a model, and Test. Projects with the plugin get a new internal `ai-usage` table: run `easy-cms migrate:create`.
  
  Core:
  
  - `cms.ai.generate({ feature, system?, prompt, images?, json?, maxTokens? }, { user })` asks the feature's connection (or the main one), with images from the media library and JSON answers; busy providers are retried once, and a refused key marks the connection (`integration.failed`).
  - `aiFeatures` in the config: the AI features box on the Integrations page turns each off or picks its connection, and sets the main connection.
  - A daily limit per user (default 100, `limits` in the plugin, changed by admins), and per role in Settings → Roles (0: no AI). Usage this month shows on each connection's card and by user and feature; prompts are never stored.
  - Integrations can ask for `consent` before the first connection; who accepted is audit-logged. `test` gets the connection's `name`.
  
  Admin: the Integrations page is now one compact list by category, with a search, a status on each row (connected, needs attention, off, not connected, set in code) and the plugins you can install at the end; each integration opens in a drawer with its accounts (`?open=<id>`), and AI settings are a row of their own.

## 1.32.0

### Minor Changes

- b87b819: Settings → Integrations (#311): plugins declare outside providers in `integrations` (`kind: 'fields'` to paste values, or `'oauth'` with a Connect button and a choice of accounts), and admins connect accounts to them, several per provider, test them, choose the default, turn a provider off, and disconnect. Secrets are encrypted at rest (AES-256-GCM, a key derived from `secret`), shown as `••••1234`, read again after a secret rotation, and `easy-cms secrets:rotate` encrypts them all with the new secret; an environment variable named in `env` wins. Plugins read connections with `cms.integrations.get()` and report with `markUsed` / `markError`; broken ones show in the dashboard's "needs attention". The page also shows what the code configures (email, storage, search, sign-in, payments) and official plugins to install. Admins and roles given Integrations see it; changes are audit-logged. Projects with integrations get a new internal `connections` table: run `easy-cms migrate:create`.
- 4e7b5ac: Notifications for admins (#356). The new `@easy-cms/plugin-notify` sends a Telegram message when a form is sent, an order comes in, or something fails, with a link to the admin. Admins connect the chat in Settings → Integrations: paste the bot token, press **Find Chat ID**, choose the language and the events. Failed messages are retried after 1, 5 and 30 minutes; a connection sends at most 60 an hour.
  
  Core:
  
  - `cms.on(event, handler)` and the `listeners` config run code after events on the server: content changes, `cms.emit()` events and the new failure events.
  - Failure events `scheduled.failed`, `delivery.failed` (a webhook or email given up on), `backup.failed` and `integration.failed` go to webhooks that list them and to listeners.
  - Integrations: `lookup` on a field adds a **Find** button with choices from the provider, `multiselect` fields are checkboxes, and `cms.integrations.all(id)` returns every connection.
  
  The form builder sends `form.submitted` (the form and who sent it) for webhooks and notifications.

## 1.31.0

### Minor Changes

- c1ef8a3: Export a list to CSV (#89): "Export CSV" in the admin's list downloads every document matching its filters and search (or the ones selected), with the columns shown or every field the user may read. `GET <api>/:collection/export.csv` does the same for scripts (`where`, `sort`, `ids`, `columns`, `headers=names`, `lang`, `locale`): UTF-8 with a BOM for Excel, at most 100,000 rows, read by cursor and streamed. Relationships are titles, rich text plain text, dates ISO 8601 in `timeZone`; formulas are defused. Each export is recorded in the audit log; `admin.export: false` turns it off.
- d526159: Saved views of the admin's lists (#87): a list's filters, search, sort, columns, rows per page and row height are saved as a view, a tab above the list, for yourself or shared with everyone who may read the collection. Views can be updated, renamed, deleted and chosen as the one a list opens with; links open them (`?view=<id>`). `admin.views` in a collection's config adds views for everyone. Views are kept in a new internal `saved-views` table: after upgrading, run `easy-cms migrate:create` and deploy the migration.

## 1.30.1

### Patch Changes

- 4cee21d: The admin's menu numbers hold up on large collections (#283): they are counted when the admin opens, after you create or delete, and every minute, instead of on every page change; the server keeps them 30 seconds per user (`/admin/ui/counts?fresh` counts again), stops counting at 10,000 and the menu reads "10k+". ⌘K offers "See all in <collection>" after a collection's results, opening its list searched for the same words.

## 1.30.0

### Minor Changes

- 4144399: Blocks between paragraphs of rich text: `richText.blocks` (a card, a callout, a video) are stored as `{ type: 'block', attrs: { blockType, id, fields } }`. Their fields are validated with errors at `body.<id>.<field>`, field access applies, and relationships in them populate to `depth`. In the editor, "Insert block" or `/` on an empty line adds one; it shows as a card edited in a side panel, whose text `admin.summary` can set (a server function or a custom element). `renderRichText` and `renderMarkdown` take `blocks` renderers, typed with `RichTextBlocks<typeof config, 'posts', 'body'>`; `generate:types` writes `PostBodyBlock` (#328).

## 1.29.0

### Minor Changes

- 644078b: Relationships to several collections: `{ name: 'link', type: 'relationship', to: ['posts', 'pages'] }` stores `{ relationTo, value }` (a list with `hasMany`), populates each value from its own collection with its access, and types it as a union told apart by `relationTo`. Filter with `'link.pages': { in: [3] }`, `link.relationTo` or `link.value`. In the admin, the picker switches collections beside the search, chips and columns show "Page · About", and the filter panel offers each collection. `filterOptions` gets `relationTo`. A relationship that gets more collections keeps its links: the migration assigns them to the first collection in `to` (#327).

## 1.28.0

### Minor Changes

- 8a8bf1f: `@easy-cms/core/client`: read content over REST from edge runtimes (Vercel Edge, Cloudflare Workers, Deno) and browsers, typed from your config: `createClient<typeof config>({ url }).find('posts', { where })`, plus `findById`, `findGlobal` (with a preview token) and `search`. It is one file with no imports. `getEasyCMS()` from `@easy-cms/next` now says what to do when called on the edge runtime (#336).

## 1.27.0

### Minor Changes

- f79a029: Scheduled publishing that fails says why and can be retried (#333). A job's error now keeps its
  causes, e.g. `Failed query: … — fetch failed ECONNRESET`, where it used to stop at the driver's
  "Failed query". When the database doesn't answer (a dropped connection, a timeout, a busy
  database), the job is tried twice more, seconds apart, before it counts as failed; validation and
  access errors aren't retried. Settings → Jobs → Scheduled has **Retry** on a failed job for admins
  of the whole site (`POST <api>/admin/jobs/scheduled/:id`, `cms.retryScheduled(id)`).

## 1.26.0

### Minor Changes

- dfd3ee1: Rich text links to documents, kept by id (#326). The editor's link button links to a web address
  or to a document of a collection with a `preview` URL; the link mark stores
  `doc: { relationTo, value }` and no URL. Reads at `depth` 1 or more fill in `href` with the
  document's URL as it is now, so links follow a document whose slug or path changes, and a deleted
  or unreadable document leaves plain text. Saving checks the document exists and its collection
  has a `preview`.
- 47fd251: A `ui` field (#325): a component in the edit form that stores nothing, such as a calculator, a
  preview or a button. `{ name: 'readingTime', type: 'ui', admin: { component: 'acme-reading-time' } }`
  has no column and is left out of the API, validation, MCP and the generated types; it is placed
  like any field (in `admin.layout`, groups, array rows, blocks and the side panel, with
  `admin.condition`) and its component gets the edit page's state. Without a `label` the component
  shows alone. Value options on it are refused, and a group or array needs a stored field beside it.
  The standalone example shows a post's reading time with one.

## 1.25.1

No changes in this release.

## 1.25.0

### Minor Changes

- 72b1b40: Bulk actions run on the server (#280). `POST <api>/:collection/bulk` with `{ action, ids }` (at
  most 100) publishes, unpublishes, deletes or moves (media, with `folder`) each document now, with
  the user's access, going on past those it may not change; it answers `{ done, skipped, failed }`.
  With `{ action, where }` it does the same to every match, at most 10,000, as a background
  operation in steps of 100: the process that started it, `GET <api>/:collection/bulk/:id` (which
  answers how far it got) and the jobs all move it on, so it finishes on serverless hosts too.
  `POST <api>/:collection/bulk/:id/cancel` stops it after the current step. Each document goes
  through the same path as a single edit: access, hooks, versions, webhooks and the audit log.
  `cms.runJobs()` also answers `bulk: { steps }`.
  
  Operations are kept in the new internal `bulk-operations` table: run `easy-cms migrate:create`
  after upgrading and deploy the migration.

## 1.24.0

### Minor Changes

- 4871aef: List pages that hold up at 1M documents (#279). Lists show their rows first and the total after
  them; past 10,000 matches it reads **10,000+**. **Rows per page** (20, 50 or 100) is remembered in
  the browser, the page links show the first, nearby and last pages, and **Go to page** takes a
  number. **Next** and **Previous** go by cursor, so they stay fast deep in a large list.
  `cms.count()` takes `max`, stopping after `max + 1` matches, and `GET /admin/ui/total/:collection`
  gives the admin a list's total.

## 1.23.1

No changes in this release.

## 1.23.0

### Minor Changes

- bc56e54: A **Calendar** page in the admin menu, right after Content (#272): every collection with
  `admin.calendar`, each in its own colour, and what is scheduled to publish or unpublish, across the
  site. Sources can be hidden (remembered per browser). It shows when a collection has
  `admin.calendar` or `schedule`; with `auth.rbac`, roles are given it as `calendar`.
  `GET /admin/ui/scheduled` and `cms.upcomingSchedules()` take `from` and `to`.
- 5e7e8ab: Statuses say what is pending (#303). Wherever the admin shows a status (the edit page, lists, the
  calendar's day card, the dashboard), a draft waiting to go live reads **Scheduled · date**, and a
  published document can add **Unpublished changes**, **Publishes · date** or **Unpublishes · date**.
  On the edit page the date opens the schedule dialog; a list's status menu has **Scheduled**.
  `GET /admin/ui/scheduled` and `cms.upcomingSchedules()` take `collection` and `docs`.

## 1.22.0

### Minor Changes

- c3447d9: A Calendar mode for collection lists (#272). `admin.calendar: { start, end?, color? }` names a
  collection's date fields (and a select or relationship field to colour by); its list then gets a
  **List | Calendar** switch with month, week, day and agenda views in the admin's time zone, using
  the list's filters and search. Click a document to open it, or a day or time slot to create one
  starting then. The calendar (FullCalendar) loads only when it is opened. Dragging, "Move to…" and
  the site-wide Content calendar follow.

## 1.21.0

### Minor Changes

- 8138132: Filter a list by several conditions (#88). **Filter** opens a panel of conditions that all must
  match: text that contains a word, numbers in a range, whole days in `timeZone` (before, after, on,
  between, with Today / Last 7 / Last 30 days), select options and related documents (any of), and
  empty fields. The conditions show as chips above the list and live in the URL as the REST API reads
  a `where`, so a link shows the same list; older `?status=` and `?f_<field>=` links still work. A
  field's `admin.filter: false` leaves it out of the panel. A list no longer shows an older, slower
  response over a newer one.

## 1.20.1

No changes in this release.

## 1.20.0

### Minor Changes

- 58aeb46: Single sign-on for everyone (#163): `auth.password: { breakGlass: ['emergency@example.com'] }` turns password sign-in off for every account, admins included, except the listed break-glass accounts. Other passwords are refused at sign-in and by the API, and can't be set; the admin hides the field and folds the login page's password form away. When `auth.password` changes, the next start ends the sessions of accounts that may no longer use a password and records `auth.password.policy` in the audit log; each break-glass sign-in is recorded as `login.breakGlass` and shown on the dashboard for a day. The server log warns when none of the listed accounts can sign in with a password.

## 1.19.0

### Minor Changes

- abeb6ff: `rateLimit` limits requests to the API per client and minute (#168): 300 from each IP of visitors who are not signed in, 1,200 per signed-in user and per API key by default (`{ window, anonymous, users, apiKeys }`; `false` lifts one). Over the limit the API answers `429` with `Retry-After`. Counts are kept in memory and added to the new `rate-limits` table every few seconds, so instances share them without a write per request; no IP is stored, only an HMAC of it. Health checks and `jobs/run` aren't counted. Off by default, and needs a migration when turned on; new projects have it on. The Security guide explains it.

## 1.18.0

### Minor Changes

- f1be781: Rotate `EASY_CMS_SECRET` without logging everyone out (#167). `previousSecrets` lists secrets used before `secret`: sessions, CSRF tokens, password and invitation links, preview tokens, links to private files, single sign-on, form tokens and audit log entries signed with them still verify, while everything new is signed with `secret`. `easy-cms audit:resign` signs the audit log entries made with an old secret with the current one, and reports entries no secret verifies. New projects read `EASY_CMS_PREVIOUS_SECRETS` (comma-separated). The Security guide has the steps.

## 1.17.0

### Minor Changes

- c52bb47: Webhooks with a `secret` are signed against replays (#166): each attempt sends `x-easy-cms-timestamp` (its own time, Unix seconds) and `x-easy-cms-signature-v2: v1=<hex HMAC-SHA256 of "<delivery>.<timestamp>.<body>">`. `verifyWebhook(body, headers, secret)` checks it in constant time, refuses timestamps more than 5 minutes from now, accepts several secrets while one is replaced, and returns the payload. `x-easy-cms-signature` (the body alone) is still sent until 2.0, but is deprecated: a captured request replays with it. Retries keep the body and `x-easy-cms-delivery`; their timestamp and signature are new.

## 1.16.0

### Minor Changes

- ac40820: Faster at 1,000,000 documents (#257):
  
  - **Relationship filters count from the index.** In collections with drafts, fields with an automatic index (relationships, uploads, `index: true`) are indexed together with `status`, which public reads filter on, so totals read only the index (at 1M posts, a filter by author: about 1 s → 3 ms). The indexes change: run `easy-cms migrate:create` after upgrading.
  - **`like` needs three characters on a field with `index: 'trigram'`** on Postgres: shorter searches can't use the index and read every row, so they are refused with a `400`. The admin's list and relationship searches wait for the third character, and the command palette still finds documents by id. SQLite is unchanged.
  - **`writeConnections` on `postgres()`:** connections kept for creates, updates and deletes, with every read they make, on top of `max`, so saves don't wait behind slow reads. Off by default.
  - The Blocks guide shows how to query inside blocks on large collections: copy what you filter by to an indexed field with a hook.

### Patch Changes

- 2ce3b98: A job without `every` no longer runs twice when two instances run jobs at the same moment and one reads its row after the other has claimed it.

## 1.15.1

### Patch Changes

- 232d53f: Hardening from code scanning. A field can't be named `__proto__`; one named `constructor` or `prototype` warns (`EASY_CMS_DEP006`) and is refused from 2.0. Upload from URL refuses 6to4 (`2002::/16`) and Teredo (`2001::/32`) addresses, which tunnel to an IPv4 address. Outside production, a REST error that isn't an `Error` answers `Internal Server Error` instead of its text. The admin's edit form keeps a typed password out of its saved state.
- d2e2d47: Security: a crafted email address (in `email` fields, member sign-up, guest checkout and Settings → Email) or SVG upload could block the server for seconds to minutes. Email addresses and SVG files are now checked in linear time; what counts as valid is unchanged. See [GHSA-6g7m-68hw-qg85](https://github.com/maritonx/easy-cms/security/advisories/GHSA-6g7m-68hw-qg85).

## 1.15.0

### Minor Changes

- fed09f5: OpenTelemetry: `telemetry: true` (or `{ traces, metrics }`) sends spans and metrics through `@opentelemetry/api`, an optional peer dependency, wherever the app's own SDK sends them. Each API request gets a span (inside the framework's when it traces requests), with spans for Local API calls and database calls (`db find posts`), and `easy-cms jobs.run` spans for background work, its jobs and outbox entries. Metrics: `http.server.request.duration`, `db.client.operation.duration`, `easy_cms.jobs.runs`, `easy_cms.jobs.duration`, `easy_cms.queue.size` and `easy_cms.scheduled.late`. Spans carry names of collections, routes and operations, never query values or documents. JSON log lines carry the active span's `traceId` and `spanId`. The dashboard's System card says when telemetry is on. Off by default; without it, `@opentelemetry/api` isn't loaded.

## 1.14.0

No changes in this release.

## 1.13.0

### Minor Changes

- 162796e: Search adapters: `search: memorySearch()` in the config and `search: { fields }` on a collection index published documents as they change, for relevance-ranked search with `cms.search()`, `GET <api>/search` and the admin's command palette. Thai text without spaces is found by its words. `easy-cms search:reindex` builds the index again; adapters for search engines implement `SearchAdapter`.

## 1.12.0

### Minor Changes

- 6aaad95: `outbox: true` runs `afterChange` and `afterDelete` hooks, webhooks and `httpCache.purge` from an outbox written in the same transaction as the save. A worker runs them after the save commits and retries what fails. Failed entries show in Settings → Jobs → Outbox, where an admin can retry them. Hooks then run after the response, so they must be safe to run more than once. The default is unchanged. Needs a migration for the `outbox` table.

## 1.11.0

### Minor Changes

- 0cd7227: HTTP caching of public reads for a CDN. With `httpCache: { sMaxAge, staleWhileRevalidate, purge }` (off by default), lists, documents and globals read without a login, a session or a key, and without drafts, get `Cache-Control: public, max-age=0, s-maxage, stale-while-revalidate`, a weak `ETag` (`304` for a matching `If-None-Match`), and cache tags as `Cache-Tag` and `Surrogate-Key` (`ecms`, `ecms:posts`, `ecms:posts:42`, `ecms:global:site`). Everything else stays `no-store`. Collections and globals can set their own times or `httpCache: false`. `purge` receives the tags of what readers saw change (published saves, publishing, unpublishing, deleting; not drafts). `cacheTags` is exported from `@easy-cms/core` and `@easy-cms/next`, for tagging fetches and `revalidateTag`.

## 1.10.0

### Minor Changes

- 4007cfe: `index: 'trigram'` on text, textarea and email fields: a GIN `pg_trgm` index that `like` uses on Postgres, so searching any part of a text is fast, in Thai as in English (at 100k posts, p95 25 ms instead of reading every row). Localized fields get one per locale. The first migration with one creates the `pg_trgm` extension; PGlite loads it. A warning at start says when the database's `LC_CTYPE` is `C`, where Thai letters can't be indexed. On SQLite the option does nothing.

## 1.9.0

### Minor Changes

- 15a201a: Cursor pagination. `find` takes `cursor` (REST `?cursor=`): `''` for the first page, then the page's `nextCursor`. Each page takes as long as the first, however deep, with no page numbers or totals. A cursor belongs to its query (where, sort, locale) and is refused with another; sorting by a value inside blocks can't use one. The new `maxPage` option caps how deep API clients may page with `page` (the signed-in admin keeps its pages); deeper requests get 400, pointing to `cursor`. No limit by default. Database adapters can implement the optional `findAfter`.

## 1.8.0

### Minor Changes

- 26fa06b: Lists count less. `find` takes `count: false` (REST `?count=false`): no `totalDocs` and `totalPages` (`null`), and `hasNextPage` from one row more, for archives and infinite scroll on large collections. Counts of paginated lists are reused for `countCacheSeconds` (default 5; `0` counts every time), so a list many people open is counted once in that time; the documents are always current, only the total can be that old. Database adapters can implement the optional `findPage`; without it, `find` runs and its totals are dropped.

## 1.7.1

No changes in this release.

## 1.7.0

### Minor Changes

- 1bd5e2d: Health checks in every setup: `<api>/healthz` answers `ok` while the process runs, and `<api>/readyz` answers `200` when the CMS started, its database answers and no migration is pending, `503` naming the failed check otherwise. Next.js and Nuxt get them through the API route, and they answer even when the CMS can't start. The standalone server also answers `/readyz` at the root. `healthz` and `readyz` are now reserved collection slugs and endpoint paths.

## 1.6.0

### Minor Changes

- 35d25ea: JSON logs and request ids. `logs: { format: 'json' }` (or `EASY_CMS_LOG_FORMAT=json`) writes one JSON object per line: `time`, `level`, `message`, the `requestId`, and `error` with its stack. Every API response has an `X-Request-Id` header, keeping a plain one from the load balancer, and with JSON logs every request gets a line with method, path, status and duration (`logs.requests: false` turns that off). Each run of the background jobs logs with its own `runId`. `easy-cms serve` follows the setting. The `Logger` methods take optional details, and `jsonLogger()` is exported; the readable default prints an error's stack under its line.

## 1.5.0

No changes in this release.

## 1.4.3

No changes in this release.

## 1.4.2

### Patch Changes

- e34f015: Reads with `locale: 'all'` are typed as they return: `find`, `findById` and `findGlobal` type localized fields as `{ [locale]: value }` maps of the config's locales (localized relationships as ids). `CollectionDocument` and `GlobalDocument` take a third parameter, `true`, for that shape.

## 1.4.1

### Patch Changes

- 2d3425d: Settings → Jobs is complete without `jobs` in the config: the Jobs tab always shows, with how to add jobs when there are none; a Built in section lists what Easy CMS does with every run (scheduled publishing, webhook and email retries, scheduled backups, the audit log check) with links to their pages; and the page says when jobs last ran, or warns when nothing has run them for 10 minutes (a missing cron on serverless hosts).

## 1.4.0

### Minor Changes

- 234a6ae: Settings → Jobs: admins (and roles given it) see the config's and plugins' `jobs` with their schedule, last run, result and next run, and the scheduled-publish queue, and can run due jobs now. Admins can pause and resume a job, and change the schedule of jobs with `adminSchedule: true`; the dashboard warns about failed and paused jobs, and changes go to the audit log. Jobs can run at a time of day (`at: '02:00'`, with `every` in whole days), in the new `timeZone` config option (also used by `backups.at`; default the server's).

## 1.3.0

### Minor Changes

- c16df9c: `jobs` (in the config or from a plugin, such as the shop's upkeep) run once per due time however many instances run jobs: each run is claimed in a new internal `job-runs` table instead of one shared record. Apps with `jobs` need a migration: run `easy-cms migrate:create`, commit it, and `easy-cms migrate` where you deploy. When each job last ran is carried over.

## 1.2.1

### Patch Changes

- b7657fe: Background work runs once when several instances share a database, or when the in-process scheduler and the cron endpoint (`GET <api>/jobs/run`) run at the same moment. Scheduled publishes, webhook and email retries, the admin's Retry and backups are now claimed first (compare and set), so they no longer publish, send or back up twice; a scheduled job claimed by an instance that stopped goes back to the queue after 10 minutes. No migration is needed. `jobs` in the config are covered separately.

## 1.2.0

No changes in this release.

## 1.1.0

No changes in this release.

## 1.0.1

### Patch Changes

- d7ce392: Settings → Email no longer says a test email was sent when the adapter only prints it to the server log. With `consoleEmail()` (or any adapter whose `describe()` says `delivery: log`), the test answers `{ ok: true, logged: true }`, and the admin shows "Not sent" with how to set up a real adapter, plus a warning above the settings. A live site that missed its `SMTP_HOST` used to look as if mail went out.

## 1.0.0

### Major Changes

- 0e7d00a: Easy CMS 1.0: the first version meant for production use. From 1.0, breaking changes come only in a major release, with an upgrade guide; renamed APIs keep working until the next major, with a deprecation warning. `@easy-cms/plugin-ecommerce`, `@easy-cms/plugin-graphql` and `@easy-cms/plugin-mcp` stay experimental. Upgrading from 0.x: https://easy-cms-website.vercel.app/docs/upgrading#to-1-0

## 1.0.0-rc.0

### Major Changes

- 0e7d00a: Easy CMS 1.0: the first version meant for production use. From 1.0, breaking changes come only in a major release, with an upgrade guide; renamed APIs keep working until the next major, with a deprecation warning. `@easy-cms/plugin-ecommerce`, `@easy-cms/plugin-graphql` and `@easy-cms/plugin-mcp` stay experimental. Upgrading from 0.x: https://easy-cms-website.vercel.app/docs/upgrading#to-1-0

## 0.68.5

No changes in this release.

## 0.68.4

No changes in this release.

## 0.68.3

No changes in this release.

## 0.68.2

No changes in this release.

## 0.68.1

No changes in this release.

## 0.68.0

No changes in this release.

## 0.67.2

No changes in this release.

## 0.67.1

No changes in this release.

## 0.67.0

### Minor Changes

- 5742428: Direct uploads of large files work from the admin in a real browser (#68). Tested with real Vercel Blob stores, public and private.
  
  - The admin's Content-Security-Policy allowed requests to its own origin only, so the browser blocked sending files to the storage. Storage adapters now name where browsers send files (`uploadOrigins`: the bucket for S3, `https://vercel.com` for Blob), and the admin allows them in `connect-src` (`securityHeaders(connectSrc)`; `adminHandlerFor` and Nuxt fill it in from the config).
  - Vercel Blob: the upload no longer sends `x-add-random-suffix`, which the Blob API's CORS doesn't allow from browsers (the client token already disables the suffix).

## 0.66.1

No changes in this release.

## 0.66.0

### Minor Changes

- b5390b6: Multi-tenant hygiene (#102):
  
  - Staff of a tenant see others' memberships in that tenant only; people still see all their own.
  - Checking the audit log's integrity is for admins of the whole system (not of one tenant); the admin hides the button for others.
  - A plugin's collections listed only partly per tenant (forms without their submissions, some of the shop's) log a warning on the first request.
  - `unique` on a field inside a group, array or block logs a config warning: it is enforced on top-level fields only.

## 0.65.0

### Minor Changes

- eb1dd41: Operations (#101):
  
  - GraphQL introspection is off in production by default (`introspection: true` to keep it); `easy-cms generate:graphql` still writes the schema.
  - `backups.encryptionKey` encrypts backup files (AES-256-GCM, `.db.gz.enc`); admin downloads are decrypted and `easy-cms backup:decrypt <file>` decrypts one by hand. A backup storage with public URLs logs a warning; `create-easy-cms` adds `backups/` to `.gitignore`.
  - SMTP on port 587 requires STARTTLS (`requireTLS`, shown in the admin's Email settings).
  - Without the audit log, failed sign-ins are written to the server log; each audit check logs its last id there too.
  - Forms without a client IP share one rate limit of ten times `max`, instead of none.

## 0.64.0

### Minor Changes

- 42b3c86: Browser and transport (#99):
  
  - Over HTTPS (and in production) the session, CSRF and SSO cookies are named `__Host-…`; the old names are still read, so nobody is signed out. Logging out clears both and sends `Clear-Site-Data: "cache"`, and the admin forgets drafts and recent documents it kept in the browser.
  - The REST API and the admin send HSTS (`max-age=31536000`) in production.
  - Uploaded text files are stored and served with `charset=utf-8`.
  - The CSRF origin check uses `X-Forwarded-Host` only with trust-proxy (`trustProxy`, `--trust-proxy`) or on Vercel and Netlify; `createRestHandler` takes `trustProxy`.
  - The SEO plugin's sitemap and robots.txt build their own addresses from `serverURL`, not the request's host.
  - The admin's switcher cookie is `Secure` over HTTPS.

## 0.63.0

### Minor Changes

- 1ea78b2: Access checks (#98):
  
  - Updating or deleting a document the user may not read answers `404`, as for an id that doesn't exist; one they may read but not change still answers `403`.
  - Preview links from the admin read with the access of whoever made them (`createPreviewToken(target, { user })`); they stop working when that user is deactivated.
  - `<api>/admin/ui/media-usage` counts only documents the user may read (`cms.mediaUsage(ids, access)`).
  - Shop: `POST <api>/shop/confirm` is only for whoever paid: the customer, or the guest with the cart's secret (the client sends it); others get `404`.

## 0.62.0

### Minor Changes

- 3530913: Account hardening (#97):
  
  - Passwords that are among the ~2,000 most common (from SecLists, 8 characters or more) are refused. Existing passwords keep working.
  - Account lists your API keys with Revoke and Revoke all; after a password reset the admin shows your keys first and offers to revoke them.
  - In production the server warns while no admin exists and no setup code is set; creating the first admin is in the audit log (`setup`).
  - `cronSecret` must be at least 32 characters (a shorter `CRON_SECRET` is a warning), and `<api>/jobs/run` with the session cookie takes `POST` only.

## 0.61.0

### Minor Changes

- 3a8422c: Deprecation warnings: `warnDeprecated(code, message)` (from `@easy-cms/core` and `@easy-cms/core/plugin`) logs a Node.js `DeprecationWarning` once per code and process. Old names that still work warn with codes `EASY_CMS_DEP001`–`005`: `<api>/users/<action>`, `POST` to a global, `?fallback-locale=`, `easy-cms create-admin` and `easy-cms run-scheduled`. A new docs page, "Versions and deprecations", says what the version number promises and lists them.
  
  The admin saves globals with `PATCH` and sends `?fallbackLocale=`, and a failed sign-in no longer counts as an expired session.

## 0.60.0

The same code as 0.49.0, released as 0.60.0 to match the [roadmap](https://github.com/maritonx/easy-cms/blob/main/docs/ROADMAP.md):
the names and shapes for 1.0. See the [upgrade guide](https://easy-cms-website.vercel.app/docs/upgrading).

## 0.49.0

### Minor Changes

- ee496b4: Names and shapes for 1.0. This release renames config options, Local API methods, CLI commands,
  REST routes and plugin options; the config check names the new option when an old one is used.
  See the upgrade guide: https://easy-cms-website.vercel.app/docs/upgrading
  
  - Public API separated from what packages share (`@easy-cms/core/internal`, outside semver) and
    `@easy-cms/core/plugin` for plugin authors
  - Error codes on every `EasyCMSError` and REST error; `Retry-After` on 429
  - Config renames (`siteURL`, `admin.order`, `admin.icon`, `cliCommands`, `keepDays`,
    `backups.frequency`, …) and warnings for unknown options
  - Local API: `isStaff`, `findSchedule`, `upcomingSchedules`, `runJobs()` result, `increment()`
    throws for a missing document
  - REST: `/auth/<action>` (with `/users/<action>` aliases), `/admin/ui/*`, `PATCH` for globals
  - Plugins and adapters declare `apiVersion`; `onRequest` lists; `flags` for plugin commands;
    CLI `admin:create` and `jobs:run`; plugin option renames

## 0.48.0

### Minor Changes

- db47c50: Security changes that may need a step when you upgrade:
  
  - **SVG is no longer included in `image/*`** (it can carry scripts). To keep allowing it, list it: `upload.mimeTypes: ['image/*', 'image/svg+xml']`. After a direct upload, the type the storage serves the file with must be the one checked (S3 reports it).
  - **Users changing their own password or email send their current password** (`currentPassword`); the account page asks for it. Admins changing other users don't. Accounts without a password can't change their own email.
  - **Single sign-on no longer signs existing staff in by email** until they link the provider from their account page, unless the provider has `linkByEmail: true` (for providers whose emails your organization controls). Site members are still matched by email. `microsoft()` no longer uses the user principal name as an email.
  - **`trustProxy` takes the last `X-Forwarded-For` address** (the one your proxy added), not the first, which the client can write. On Vercel and Netlify the client IP is found without it; Nuxt uses the connection's address otherwise. A warning is logged in production when logins have no client IP.
  - **In production, a `secret` that looks like an example or a repeated pattern is refused.** The Next.js starter no longer falls back to a fixed secret in production: without `EASY_CMS_SECRET` (and without a database URL) it uses a random one per process and says so.
  - **Multi-tenant: the people of a tenant, its admins included, no longer change shared collections and globals** (those not listed in `collections`/`globals`). List the ones they may change in `editShared`. The deliveries page is for system admins only.

## 0.47.4

### Patch Changes

- 76e22e3: Security fixes:
  
  - Site members never read drafts, through any API (the Local API now applies the rule REST already had).
  - A sign-up for an account still waiting for its email takes the new password and sends a new link; signing in with a provider confirms such an account and drops the password set before. Email confirmation links work once.
  - Only system admins unlink someone else's single sign-on account.
  - Request bodies sent without a length are refused once past the limit, instead of being read whole first. Endpoints get `req.text()` for raw bodies (at most 1 MB).
  - Upload from URL also refuses IPv4 addresses inside IPv6 (NAT64, `::a.b.c.d`) that are private.
  - Shop: changing an order's status (paid, sent, cancelled, refunded) needs update access to the order.
  - Multi-tenant: a tenant's admins can't add site members or people with access to all tenants to it; adding someone who already has an account answers as for someone new and emails them.

## 0.47.3

No changes in this release.

## 0.47.2

### Patch Changes

- 43833ab: Packing a package with npm or Yarn 1 now stops with a message when its `package.json` still has `workspace:` ranges, which those tools would publish as they are; pnpm, Yarn 2+ and Bun rewrite them and pass.

## 0.47.1

No changes in this release.

## 0.47.0

### Minor Changes

- 203e359: The admin grows with your plugins. The menu has groups that fold, two levels deep (`admin.nav`, and `admin.group` on collections, globals and pages): Content, the media library, each plugin's group (Shop › Catalog, Sales, Customers; Forms) and Settings › Site, Users & access, System. Each person can fold groups, pin items and collapse the menu to icons. Badges show what needs attention (`admin.badge`, e.g. orders to send), and a **+** creates a document from the menu.
  
  ⌘K opens search and commands: go anywhere, create, find documents by title in every collection, reopen recent ones, and run commands, plugins' too (`admin.commands`). Shortcuts: ⌘S saves, ⌘⇧P publishes, `[` collapses the menu, `?` lists them.
  
  Edit pages take tabs, sections that fold and rows (`admin.layout`, by field name), help below fields (`admin.description`), widths (`admin.width`) and fields shown only when they apply (`admin.condition`, which the server reads too: a hidden field isn't required). A failed save lists what to fix and opens the right tab; unsaved changes are kept in the browser and offered back. The SEO plugin puts its fields in an SEO tab (`tab: false` keeps them below). Lists remember their filters and scroll, and say what a collection is for while empty (`admin.empty`).
  
  Configs keep working as they are; nothing changes in the database.

## 0.46.0

### Minor Changes

- 6938928: A shop: `@easy-cms/plugin-ecommerce`. Products with variants and prices in several currencies, carts that guests keep too, checkout with Stripe (card, PromptPay) or bank transfer, orders made exactly once however often a payment is confirmed, stock taken safely and put back on cancel or refund, customer accounts, order emails, `order.*` events, a dashboard panel, and a client for pages with React hooks and Vue composables. With the multi-tenant plugin, each tenant is a shop of its own.
  
  New in the core, for other uses too: site members (`auth.members`) who sign in on the site and never get into the admin, with sign-up, email confirmation and the site's own pages for email links (`isLoggedIn` no longer counts them; `isSignedIn` does); `update()` with `where` (compare and set) and `cms.increment()`; `jobs` that run with the scheduled jobs; `events` and `cms.emit()` for webhooks; menu headings of your own (`admin.group` with a label); list cells get their row's `doc`; plugin collections are typed in configs without `collections`. The form builder's spam checks moved to the core (`formToken`, `checkFormToken`, `rateKeys`, `honeypotName`, `verifyTurnstile`).
  
  Signing up adds an `emailVerified` field to users: create a migration (`easy-cms migrate:create`) before deploying.

## 0.45.0

### Minor Changes

- 56a926b: Multi-tenant, more complete. Uploads accept only the tenant's files, and media folders opened by an upload field's `folder` key are each tenant's own. Nested pages, redirects and forms work per tenant: paths, redirects and form slugs only differ within a tenant, `findByPath()`, `getTree()` and `resolveRedirect()` take a `context`, and documents a plugin writes take the tenant of what they point to. Admins of a tenant see its audit log. Deleting a tenant shows what goes with it and asks for its name. New documents start in the chosen tenant, and lists show a Tenant column while all tenants are shown.
  
  New in the core, for other uses too: `filterOptions` on upload fields; `uniqueWithin` with several fields; `cms.uniqueScope()`; `audit.scope`; `admin.confirmDelete` on collections; `admin.defaultValue`, `admin.column` and `admin.allowCreate` on fields; relationship columns in lists.
  
  Projects with `audit` get a `scope` column: create a migration (`easy-cms migrate:create`) before deploying.

## 0.44.0

### Minor Changes

- 40bd4bc: New plugin: `@easy-cms/plugin-multi-tenant`, several sites or clients in one CMS. A `tenants` collection, a `tenant` on the documents of the collections you name, members with a role in each tenant (Settings → Members), globals with a value per tenant, a tenant switcher in the admin, frontends that name their tenant by header, `?tenant=` or domain, API keys that keep their tenant, and `easy-cms tenants:assign`. New guide: Multi-tenant.
  
  The core gains what it is built on, for other uses too: `onRequest` in the config gives each request a `context` (and may change its user), which access rules, hooks, `filterOptions` and the Local API (`context`, `cms.forRequest(request)`) receive; `scoped` users and `isSystemAdmin()`; globals with a value per `scope`; `uniqueWithin` on any unique field, with a unique index per scope; and `admin.switcher`.
  
  The SEO plugin's sitemap and llms.txt read in the request's context (e.g. the tenant of the domain); `sitemap()`, `sitemapXml()`, `llmsTxt()` and `llmsFullTxt()` take a `context`.
  
  Projects with the nested-docs plugin get a unique index on `(parent, slug)`: create a migration (`easy-cms migrate:create`) before deploying.

## 0.43.0

No changes in this release.

## 0.42.0

### Minor Changes

- 4afac22: A kit for running Easy CMS inside any framework that handles Web `Request`s: `sharedEasyCMS(config)` (one instance per server, compared by structure, kept across hot reloads), `createApiHandler(config, { trustProxy })` (the REST API on it), `cms.auth.userFromHeaders(headers)`, and `adminHandlerFor(resolvedConfig)` in `@easy-cms/admin`. The Next.js and Nuxt packages and the standalone server now use it; Nuxt compares configs by structure like Next.js. New guide: Other frameworks.

## 0.41.0

### Minor Changes

- 7a43c55: Large files straight to the storage: with S3 (R2, MinIO) or Vercel Blob, the admin sends files over 4 MB from the browser to the storage (`POST <api>/media/uploads` for a signed ticket and a presigned URL or client token, then `/media/uploads/complete`), past hosts' request limits (about 4.5 MB on Vercel); the server still checks each file's size and type from its contents, and deletes what fails. Storage adapters can add `uploadURL()` and `getStart()`. `cms.createUpload()` and `cms.completeUpload()` do the same from code. Making a media folder private or public (moving or deleting it) now refuses to move more than 200 files at once.

## 0.40.0

### Minor Changes

- e24dbd1: Private folders: admins tick Private on a media folder, and its files (and subfolders') are kept apart (`upload.privateStorage`, or the storage itself when it has no public URLs), served only at `<api>/media/private/<name>` to users who may see them or with `cms.signedMediaURL(doc, { expiresIn })` (at most 7 days), and hidden from requests that are not signed in. Files move between storages, renamed, when they or their folders change; the admin asks first, with how many documents use them. Upload fields take a folder by key (`folder: 'banners'`, made when first needed), with `folderOnly` to allow no other. API keys can be limited to some media folders.

## 0.39.0

### Minor Changes

- 72758f0: Media: upload several files at once (three at a time, each with its progress; cancel or retry a file; files over `maxFileSize` refused before sending; the new files stay selected) — the Media page only uploaded the first of several dropped files before. New file types detected from their contents: Word, Excel, PowerPoint, OpenDocument, zip, MP3, WAV, Ogg, M4A, WebM, MOV and CSV, with `mimeTypes` groups `documents`, `office` and `archives`. Files show an icon in their type's color; the Media page has a grid view; a file's page previews it by type (players for audio and video, the browser's PDF viewer, the start of text and CSV files). PDFs are served without the sandbox CSP so browsers can show them.

## 0.38.0

### Minor Changes

- 5a71c12: Media folders (`upload.folders: true`): nested folders in the media library (`media-folders`, each file in one `folder`), a folder tree, path and subfolders on the Media page, drag files onto folders or "Move to…", uploads into the open folder, and folders in upload fields' pickers. Deleting a folder moves what it holds up to its parent. With `auth.rbac`, admins choose which roles may view, edit or manage each folder (inherited by subfolders; it only narrows the role's Media permissions; recorded in the audit log). Files stay public: folders sort the team's work.

## 0.37.2

### Patch Changes

- 63f0116: The CSRF check also accepts an Origin matching the request's public host (`x-forwarded-host` or `host`), so admin writes work behind proxies whose request URL names an internal host, like Netlify's (the first-admin setup said "CSRF check failed: untrusted origin").

## 0.37.1

No changes in this release.

## 0.37.0

### Minor Changes

- cbf800c: One-click deploy to Vercel and Netlify, and a setup code for the first admin.
  
  - **Deploy buttons** (README, docs): a Next.js blog with its admin, from `templates/next-starter`, with a Neon Postgres database and file storage made by the platform, and sample posts. The only thing to fill in is a setup code.
  - **`auth.setupCode`** (default: the `EASY_CMS_SETUP_CODE` environment variable): creating the first admin needs this code, so nobody else can claim a freshly deployed site. Wrong codes are rate-limited. `GET <api>/users/init` says whether it is asked (`setupCode`), and the admin's setup page asks for it.
  - **New package `@easy-cms/storage-vercel-blob`:** `vercelBlobStorage()` keeps uploads in Vercel Blob (`BLOB_READ_WRITE_TOKEN`), public on the CDN, or private behind the API (`access: 'private'`, e.g. for backups).
  - **New package `@easy-cms/storage-netlify-blobs`:** `netlifyBlobsStorage()` keeps uploads in Netlify Blobs, served through the API.

## 0.36.1

No changes in this release.

## 0.36.0

### Minor Changes

- 7fbd37e: Audit log: who changed what and when, sign-ins, and admin actions.
  
  - Turn it on with **`audit: true`** (or `{ keep: 365, values: true, failedLogins: 20 }`). It adds the internal `audit-logs` table: create a migration (`easy-cms migrate:create audit`).
  - **Recorded:** creating, changing, publishing, unpublishing, restoring and deleting documents and globals (with each changed field's value before and after; hidden fields never, the password only as changed), scheduling; logins, failed logins, lock-outs, logouts, password links and single sign-on; roles, backups, test emails and deliveries. Each entry has who (their email then), how (signed in, API key, code, scheduled job), the IP address and the browser.
  - **Settings → Audit log** (admins, and roles given it): filters, each change's fields, CSV export and an integrity check. A document's page shows its **Activity**.
  - **Tamper evidence:** entries can't be changed or deleted through Easy CMS (only older than `keep` days, oldest first), and each is signed with the secret; the check finds edited and missing entries, daily with scheduled jobs.
  - The dashboard warns about many failed logins within an hour, entries that couldn't be written, and a failed check.
  - `cms.audit.record({ action, target, doc })` writes your own entries. New endpoints: `GET <api>/admin/audit`, `/admin/audit.csv`, `POST /admin/audit/verify`.

## 0.35.0

### Minor Changes

- 892f6cf: Single sign-on for the admin: Google, Microsoft (Entra ID), GitHub or any OpenID Connect provider.
  
  - **New package `@easy-cms/auth-oauth`:** `google()`, `microsoft()`, `github()` and `oidc({ issuer, clientId, clientSecret })`, with the Authorization Code flow, PKCE, `state` and `nonce` (oauth4webapi). Client IDs and secrets come from environment variables.
  - **`auth.providers`** adds "Sign in with …" to the login page. People are matched to users by the provider's id for them, or the first time by their verified email. **`auth.allowSignUp: { domains, role }`** gives people from your domains an account on their first sign-in; nobody else gets in without one.
  - **`auth.password: false`**: only admins sign in with a password (a way in if the provider is down). Invitations then tell people to sign in with the provider.
  - **Account** lists the outside accounts you sign in with: link another, unlink one (never the last way in). Admins see a user's on their page. **Settings → Single sign-on** shows each provider's callback URL to give it.
  - New endpoints under `<api>/auth/` and `GET <api>/admin/sso`; the `auth` slug and endpoint root are reserved.
  - With providers, the internal `user-identities` table is added: create a migration (`easy-cms migrate:create sso`).

## 0.34.0

### Minor Changes

- 3e33a26: Roles (`auth.rbac`): own documents only, field permissions, and who gets a deleted user's documents.
  
  - **Own documents only:** next to a ticked Read, Update, Delete or Publish, Settings → Roles can limit it to the role's own documents, e.g. writers read every post but change, publish and delete only theirs.
  - **Who owns a document:** with roles on, every collection but Users gets **`createdBy`**, set when a document is created (requests can't set it; trusted Local API calls can, for imports). Or name an owner field with **`admin.ownerField`**, e.g. `'author'`: filled with the creator when empty, and read-only for roles limited to their own documents. Lists get a **Mine** filter. Documents from before get `createdBy` from their first version's author, where there is history.
  - **Field permissions:** per role, each top-level field can be **Can edit**, **Read only** or **Hidden**; others follow the row. Required fields stay editable for roles that create documents.
  - **Hidden fields can't be used to filter or sort** (403), for role rules and for `access.read` in the code, which before only hid the value. The admin schema leaves out fields the user can't read.
  - **Deleting a user** in the admin asks who gets the documents they own. REST: `DELETE <api>/users/:id?transferTo=<id>` (or `none`); Local API: `cms.delete('users', id, { transferTo })`. New admin endpoint: `GET <api>/admin/owned/:userId`.
  - Projects with `auth.rbac` get a `created_by` column in every collection: create a migration (`easy-cms migrate:create owners`).

### Patch Changes

- f3c65cd: Backups: older backups are removed before a new one is marked done, so the list never shows more than `keep` finished backups (it briefly showed one more).

## 0.33.0

### Minor Changes

- a26533e: Roles from the admin (RBAC): admins add roles and tick what each may do, without code.
  
  - Turn it on with **`auth: { rbac: true }`**. Admins get **Settings → Roles**: add, rename, copy and delete roles, and tick **Read, Create, Update, Delete and Publish** per collection and global, plus admin pages (the system status, Deliveries, and plugin pages and dashboard panels). Each role keeps a history of who changed it.
  - Permissions are checked on the server **on top of access rules**: both must allow. Admins may always do everything; requests that aren't logged in are left to access rules; everyone keeps their own account; API keys can do no more than their owner's role.
  - The roles in `auth.roles` always exist and can't be deleted. When roles are first turned on they get everything they could do before, so nothing changes until an admin unticks something. Collections added later are given to no role until ticked (marked **New**).
  - The admin hides what a role can't do: menus, buttons, Publish (the main button saves a draft instead), and relationship and upload fields pointing to collections the role can't read (shown as they are, kept on save). The API key permissions table only offers what you may do yourself.
  - `/admin/schema` now has `permissions.publish` and `views`; dashboard panels take an optional `label`, and with `rbac` each needs its own tag. New admin-only endpoints under `<api>/admin/roles`.
  - Adds the internal `user-roles` table when `rbac` is on: create a migration (`easy-cms migrate:create roles`). The `user-roles` slug is now reserved.

## 0.32.0

### Minor Changes

- 281435f: Database backups from the admin.
  
  - **Settings → Backups** (admins): **Back up now**, the list of backups with who made and last downloaded each, **Download** and **Delete**.
  - **`backups: { every, at, keep, dir, storage, sqlite }`** in the config: back up every `day` or `week` at `at` (server time), keep the newest `keep` (7). Without `every`, back up by hand.
  - Each backup is one compressed SQLite file (`<site>-YYYY-MM-DD-HHmm.db.gz`) of the whole database. SQLite copies itself; Postgres is copied into a SQLite file with `backups.sqlite` (`sqlite` from `@easy-cms/db-sqlite`).
  - Stored privately: `backups/` by default (never the uploads folder, never served) or `backups.storage`, e.g. a private S3 bucket. Downloads go through the server, for admins only.
  - Scheduled backups run with scheduled jobs (every minute on a server, or from the `jobs/run` cron); one at a time. The dashboard's "Needs attention" warns when the last scheduled backup failed or none finished in two periods.
  - `easy-cms backup <file>` uses the same engine: it now backs up Postgres too, and compresses a `.gz` name.
  - Adds the internal `database-backups` table: create a migration (`easy-cms migrate:create backups`).

## 0.31.0

### Minor Changes

- 36fc19b: Settings → Email in the admin: see the email settings in use, check the connection, send a test email.
  
  - Admins see the email adapter and its settings with where each comes from (`SMTP_HOST`, `smtp({ from })`…). Passwords only show as set or not.
  - **Check the connection** logs in to the SMTP server without sending; **Send test email** sends one now, not through the queue, to you or another address (5 in 10 minutes). Both show the server's answer with a hint for the usual mistakes (user or password, port and TLS, an unreachable server, a refused sender).
  - `EmailAdapter` gets two optional methods for this: `describe()` (never secrets) and `verify()`. `smtp()` and `consoleEmail()` have them.
  - New admin-only endpoints: `GET <api>/admin/email`, `POST <api>/admin/email/verify`, `POST <api>/admin/email/test`.

## 0.30.0

### Minor Changes

- f9d5512: Failed webhooks and emails in the admin.
  
  - **Settings → Deliveries** (admins): webhook deliveries and emails that failed or wait for another attempt. Webhooks show what changed, the address, the last error and the body sent; emails show who to and the subject, not the content.
  - **Retry** sends once now (removed when it goes through, kept with the new error when not), one at a time or all failed at once; **Delete** one or all failed.
  - Failed deliveries are deleted after 30 days, when scheduled jobs run.
  - The dashboard's "Needs attention" links failed webhooks and emails to this page.
  - New admin-only endpoints: `GET <api>/admin/deliveries`, `POST …/:kind/:id/retry`, `POST …/:kind/retry`, `DELETE …/:kind/:id`, `DELETE …/:kind`.

## 0.29.0

### Minor Changes

- 5e92063: The dashboard tells admins what needs attention, and what the system is.
  
  - **Needs attention** (admins only, shown only when something is wrong): webhook deliveries that failed in the last 7 days, emails waiting over an hour or failed, scheduled publishing over 10 minutes late (nothing calls `jobs/run`), no `email`, and no `serverURL` in production. Each links to the new Health checks guide.
  - **System** (admins only): the Easy CMS version, database, file storage, email adapter, plugins with their versions, and field types.
  - Both come from the new `GET <api>/admin/status`, for admins only. Easy CMS doesn't check for new versions.
  - **`definePlugin(plugin, { name, version })`** names a plugin for the dashboard; the official plugins name themselves. `EmailAdapter` gets an optional `name` (`smtp`, `console`). Core exports `VERSION`.
  - In development, the admin's HTML is read on each request, so a rebuilt admin shows up without a restart.

## 0.28.0

### Minor Changes

- 479e17a: Uploads from links.
  
  - **`upload.fromURL: { allowedHosts, allowPrivate? }`** lets users upload a file by its link: the server downloads it, then checks it like any upload (type from the contents, `maxFileSize`, the right to create media). Off by default.
  - **`cms.uploadFromURL(url, fields?, options?)`** in code, and `POST <api>/media` with JSON `{ url, ...fields }` over REST.
  - **Admin:** a "From a link" field in the media library, the media picker and galleries. Links (or files) can also be pasted into the upload area, and images dragged from other pages dropped on it.
  - **Safe by default:** only `http(s)`; hosts must be in `allowedHosts` (also after redirects, three at most); private network addresses (`localhost`, `10.x`, `192.168.x`, `169.254.x`, IPv6 ones too) are refused after DNS resolution, unless `allowPrivate: true`; 15 seconds and `maxFileSize` at most.
  - **Fix:** a media document's page cut off large images; the whole image now shows, as big as fits (up to 70% of the screen's height), and a click opens the original.
  - **Dashboard, regrouped:** number tiles show content only, in menu order, each opening its list with a + to create; drafts to review come first, then recent edits; plugin panels (`width: 'half'`) sit in the side column beside them, `full` ones below.

## 0.27.0

### Minor Changes

- ffa2f84: Plugin pages and dashboard panels.
  
  - **`admin.pages`**: pages of their own at `<admin>/p/<path>`, with a Web Component as the body. The admin draws the header. `group` puts them under Content or Settings in the menu, or leaves them out (`false`).
  - **`admin.dashboard`**: panels on the dashboard after the built-in ones, `half` or `full` width.
  - **`access: ({ user }) => boolean`** on both is checked on the server; what a user may not see is left out of their admin.
  - Admin components now also get `user`, and on pages `route` (`subpath`, `query`). They can send a `navigate` event to open an admin path, e.g. to keep a tab or date range in the address.
  - New menu icons: `chart-column` and `chart-line`.
  - **Form builder:** a "Form overview" page with submissions per day and per form over 7 or 30 days, and a dashboard panel for the last 7 days. Both read the new `GET <api>/form/stats.json`, which counts days in the editor's time zone.

## 0.26.0

### Minor Changes

- bcf3c0c: Custom field types.
  
  - **`fieldTypes` and `defineFieldType()`** let packages add a field `type`: stored, queried and translated like a built-in base type (`text`, `number`, `json`…), with its own `validate`, `checkOptions`, input and list cell. Names that clash with built-in types or each other are config errors.
  - **Types:** packages extend `interface CustomFieldTypes` (module augmentation), so `type: 'color'` is accepted with its options and documents get the right value type. `generate:types` uses the type's `typescript`.
  - **`admin.cell`** on any field shows its value in the list's column with a Web Component; columns with a cell are shown by default.
  - **New package `@easy-cms/fields`** with `color`: `#rrggbb` (or `#rrggbbaa` with `alpha: true`), a picker with `presets`, and swatches in lists.

## 0.25.0

### Minor Changes

- 434599a: Typed plugin fields.
  
  - **`definePlugin<T>(plugin)`** tells the inferred document types what a plugin adds: fields on collections and globals, and whole collections. `CollectionDocument`, `cms.find()` and the rest then know them, with no command to run.
  - **The official plugins declare theirs:** `post.meta` (SEO), `page.parent`, `page.path` and `page.breadcrumbs` (nested pages, with the names you give), the `redirects` collection with its `to_<collection>` fields, and the `forms` and `form-submissions` collections.
  - `findByPath()` returns the page typed from your config; `getTree()` and `rebuildNestedDocs()` take your typed `cms`.
  - New types in core: `PluginTypes`, `TypedPlugin`, `DocumentOf` and `SlugOf` for helpers that take an `EasyCMS<C>`.

## 0.24.0

### Minor Changes

- 230a347: Forgotten passwords and invitations by email.
  
  - **Forgot your password?** on the login page emails a link that sets a new password: it works once, within an hour (`auth.resetPasswordExpiration`). The answer is the same whether or not the email has an account, and requests per email and IP are limited. Setting the password signs the account out everywhere, logs in on this browser and emails a "your password was changed" notice.
  - **Invitations:** admins create users without a password and they get an email to choose one (the link works for 7 days, `auth.inviteExpiration`). "Email a link to set the password" on a user's page sends an invitation or a reset link.
  - Emails are in English or Thai, or your own text with `auth.emails`. Links need `email` in the config, and `serverURL` in production (a request's Host could be forged); without them the admin doesn't offer them.
  - REST: `POST /users/forgot-password`, `GET` and `POST /users/reset-password`, `POST /users/:id/password-link`. Local API: `cms.auth.requestPasswordReset()`, `cms.auth.sendPasswordLink()`, `cms.auth.resetPassword()`.
  - `cms.create('users', …)` no longer requires a `password`: a user without one can't log in until they set it from an invitation.

## 0.23.0

### Minor Changes

- 0107902: Image galleries: upload fields with several files.
  
  - **`upload` with `hasMany: true`** keeps several files in the order editors arrange them, e.g. a gallery on a post. In the admin editors drop several files at once, pick several from the media library, drag them into order (or use the arrow buttons) and remove them. Reads return the media documents in order; it can be `localized`, and queries like `where: { gallery: { in: [id] } }` work. Needs a migration for the new field.
  - **`mimeTypes`** on upload fields, e.g. `['image/*']`: the media picker offers only those files, and saving refuses others ("must be an image").
  - **`minRows` / `maxRows`** on upload and relationship fields with `hasMany`.
  - An empty list now counts as fewer than `minRows` (arrays and blocks too); drafts may still be incomplete.

## 0.22.2

No changes in this release.

## 0.22.1

### Patch Changes

- d742afc: Package READMEs: what each package does, how to install it with npm, pnpm, Yarn or Bun, a short example and links to its guide.

## 0.22.0

### Minor Changes

- 63995c6: npm, pnpm, Yarn and Bun.
  
  - `create-easy-cms --pm npm|pnpm|yarn|bun` picks the package manager; without it, the project's `packageManager` field, then its lockfile, then the one you ran it with (`pnpm create easy-cms`, `bun create easy-cms`…).
  - The next steps it prints use that package manager: `pnpm exec easy-cms migrate`, `yarn easy-cms migrate`, `bunx easy-cms migrate`, `bun run dev`.
  - With Yarn 2 or later it writes `.yarnrc.yml` with `nodeLinker: node-modules` (Plug'n'Play isn't supported).
  - When the package manager isn't installed it says how to get it, and prints the install commands.
  - Messages from core and the Nuxt module no longer assume npx.
  - The docs show every command for npm, pnpm, Yarn and Bun, and keep the one you pick.

## 0.21.0

### Minor Changes

- 0e69436: Nested pages.
  
  - **New package `@easy-cms/plugin-nested-docs`:** pages inside pages (About → Team). Each document in the listed collections gets a `parent`, its full `path` (`/about/team`) and its `breadcrumbs`, per language when the slug is localized. When a page gets a new slug or parent, the pages under it are updated too, when it is published; with the redirects plugin their old addresses redirect. A page can't be moved under itself, levels are limited (`maxDepth`), and a page with pages under it can't be deleted (or they move up, with `onDeleteParent: 'orphan'`). `findByPath()`, `getTree()` and `GET /api/cms/tree/:collection` show pages and menus; `npx easy-cms nested:rebuild` works out the paths of pages that existed before. Needs a migration for the new fields.
  - **Relationship `filterOptions`:** which documents a relationship may point to, worked out on the server. The admin's picker offers only those, and saving checks them.
  - **Slug `uniqueWithin`:** slugs unique only among documents with the same value of another field, e.g. `uniqueWithin: 'parent'`.
  - **Tree lists:** `admin: { list: { tree: 'parent' } }` shows a collection's list as a tree; `list.sort` sets the list's default order.
  - **`update(…, { live: true })`:** upkeep of the live version that leaves a pending draft pending and adds no version.
  - **CLI commands from the config:** `commands: [{ name, description, run }]`, e.g. from plugins.
  - **SEO:** `seoMeta({ breadcrumbs })` adds BreadcrumbList JSON-LD.

## 0.20.1

No changes in this release.

## 0.20.0

### Minor Changes

- b7564cb: Forms and email.
  
  - **Email:** `email` in the config sends email for plugins and your hooks: `smtp()` from the new `@easy-cms/email-smtp` (Gmail, SES, Resend, Mailgun or any SMTP server), `consoleEmail()` for development, or your own adapter. `cms.sendEmail()` queues each email in the database and retries it for about a day if sending fails (`runJobs`); `flushEmails()` waits for them on serverless hosts. Needs a migration for the `email-deliveries` table.
  - **New package `@easy-cms/plugin-form-builder`:** editors build forms in the admin from field blocks (text, long text, email, number, phone, choice, checkbox, date, message), with a confirmation message or redirect and notification emails (`{{name}}`, `{{*}}`, and confirmations to the sender). Submissions are validated on the server, stored without IP addresses and exported as CSV. A honeypot, a minimum time, a rate limit per visitor and optional Cloudflare Turnstile keep bots out. `<easy-form form="contact">` renders a form on any page (the CMS also serves it at `/api/cms/form/element.js`); `getForm()` and `submitForm()` are there for your own components. Needs a migration for the `forms` and `form-submissions` collections.
  - Requests without a session cookie from origins in `cors` now pass the CSRF check, so frontends on other origins can send forms without being trusted with cookies. Endpoints get the client's `ip`.
  - The admin's lists can be narrowed to one related document from the URL (`?f_form=3`).

## 0.19.0

### Minor Changes

- 34d5e66: New package `@easy-cms/plugin-redirects`: redirects editors manage under **Settings → Redirects** (from a path to an address or a document, as 301, 302, 307 or 308), and automatic redirects when a published page's address changes, in every locale, without chains or loops. `resolveRedirect(cms, url)` serves them from memory in a Nuxt server middleware or a Next.js 16 `proxy.ts`; other frontends call `GET /api/cms/resolve-redirect?path=`. Needs a migration for the new `redirects` collection.
  
  Collections can be listed under Settings in the admin menu with `admin: { group: 'settings' }`, next to Users and API keys.

## 0.18.0

No changes in this release.

## 0.17.0

### Minor Changes

- 0507a14: SEO for the whole site, not just each page.
  
  - **Sitemap:** `sitemap(cms)` (the shape of Next.js `app/sitemap.ts`) and `sitemapXml(cms)` list the pages visitors can see: published documents with an address from `generateURL`, with `lastmod` and hreflang links to every locale. Over 50,000 addresses become a sitemap index.
  - **robots.txt:** `robotsTxt({ config })` keeps crawlers out of the admin and the API (not uploaded files) and points them to the sitemap; `disallowAll` for staging.
  - **Hide from search engines:** a new `meta.noindex` checkbox adds `robots: noindex` and leaves the page out of the sitemap. It is a new column: run `easy-cms migrate:create` after updating.
  - **seoMeta:** `url: (doc, locale) => …` adds hreflang links and `x-default`; `locale` adds `og:locale`; `type: 'article'` adds the published and modified times and author. It also returns `jsonLd` (BlogPosting or WebPage) and `head` for Nuxt's `useHead()`. `siteJsonLd()` makes Organization and WebSite data, and `jsonLdScript()` renders JSON-LD safely in a `<script>`.
  - **Root endpoints:** `endpoints` accept `root: true` to serve a path from the site's root, e.g. `/robots.txt`. The standalone server (`easy-cms serve`) serves them, so it has `/sitemap.xml` and `/robots.txt` with the SEO plugin; Nuxt and Next.js apps add the routes themselves. `createRootEndpointHandler(cms)` is exported for other servers.

## 0.16.1

### Patch Changes

- 8b14b83: Next.js: one CMS instance per server again. Next.js loads the config into each server layer (route handlers, Server Components), so `getEasyCMS()` saw a "new" config whenever a request switched layers, closed the database and opened it again. Requests still running then failed or hung, most visibly with PGlite. Instances are now matched by the config's structure (`configSignature()` in core). In `next dev`, editing only a hook's code needs a restart.

## 0.16.0

No changes in this release.

## 0.15.0

### Minor Changes

- fdb3985: API keys for scripts, other apps and AI assistants. With `apiKeys: true`, **Settings → API keys** in the admin creates keys that are shown once and stored as a hash. A key acts as its owner, limited to the collections, globals and actions it lists (read, create or upload, update, delete, publish); it never reaches users or other keys. Send it as `Authorization: Bearer ecms_…`. Bad, expired or revoked keys get `401 Invalid or expired API key`. Also `cms.createApiKey()` in the Local API and `user.apiKey` in access rules and hooks.

## 0.14.0

### Minor Changes

- 6c7eb74: `easy-cms copy --from <config>` copies every document, version, user and global from one database into another, for example from SQLite to Postgres (or back). Ids stay the same, so relationships, history and logins keep working. Both configs must have the same collections and fields, and the target must be empty. Also available as `copyDatabase(source.db, target.db)` from `@easy-cms/core`.

## 0.13.1

No changes in this release.

## 0.13.0

### Minor Changes

- bf9fa90: Plugins can now add REST endpoints and admin UI, and the first official plugin is here.
  
  - `endpoints: [{ path, method, handler }]` adds routes under the REST API, with the same auth, CSRF and error format.
  - Admin components: Web Components from `admin.modules` can replace a field's input (`admin.component`), sit below a field (`admin.after`) or add panels to the edit page's side column (`admin.sidebar`). The admin passes the form's state as properties and listens for `change` and `set-field` events.
  - `@easy-cms/plugin-seo`: meta title, description and share image with length meters, a search result preview and Generate buttons in the admin, and `seoMeta()` for Nuxt's `useSeoMeta` and Next.js `generateMetadata`.

## 0.12.0

### Minor Changes

- 070d710: Small collections can open in a drawer: `editIn: 'drawer'` creates and edits documents in a panel over the list (`?edit=<id>` / `?new` in the URL, so back and reload work). Relationship fields get a "Create …" button that opens the same panel and selects the new document, for targets without drafts, versions or preview.
- 070d710: The admin now follows its design more closely: counts in the menu, a greeting and "View site" on the dashboard (`admin.siteUrl`), breadcrumbs and row menus in lists, and an edit page with a page-wide header, a large title input with the slug beneath it, a split Publish button, a save bar pinned to the bottom, and a side panel for fields with `position: 'sidebar'`. Icons replace the text buttons in the rich-text and blocks editors. The menu lists user accounts under Settings and the media library last; `admin.menu` sets the order of collections.

## 0.11.0

### Minor Changes

- a035bce: A refreshed admin look: new color tokens, the Anuphan typeface (Thai and Latin), Lucide icons, a menu that works on phones, and a light / dark / system theme switch. Brand the admin for a client with `admin.brand` (`name`, `logo`, `color`; shades are derived and text stays readable), and give collections and globals a menu `icon`.
- 2a5a18d: Admin layouts from the redesign: lists get status and select-field filters, a column picker, a floating bar for bulk publish / unpublish / delete, and cards on phones; the edit page moves publishing, scheduling, delete and history into a side panel; the dashboard shows recent edits, drafts to review and upcoming scheduled publishes (`cms.upcomingJobs()`); messages appear as toasts.

## 0.10.0

### Minor Changes

- cab02f9: `easy-cms backup <file>` copies a SQLite database to a new file while the CMS keeps running (a consistent snapshot through `VACUUM INTO`). Databases expose it as the optional `db.backup(file)`; for Postgres, use `pg_dump`.

## 0.9.1

No changes in this release.

## 0.9.0

No changes in this release.

## 0.8.0

### Minor Changes

- e032e1c: Webhook deliveries are saved before the first attempt, so a process that stops while sending no longer loses the event; it is retried by the next `runJobs()` after 5 minutes.

## 0.7.0

### Minor Changes

- da85424: `where` can look inside blocks: `layout.blockType`, `layout.heading`, `layout.heading.en`, fields in groups inside blocks, and `layout: { exists }`.
- da85424: Webhook deliveries that fail are saved in the database (`webhook-deliveries`) and retried for about a day, so a restart or a stopped serverless function no longer loses them. Retries run with scheduled jobs: `cms.runJobs()`, `cms.retryWebhooks()`, `GET <api>/jobs/run` (now also returns `webhooks: { sent, failed }`) and `easy-cms run-scheduled`. Projects with `webhooks` need a new migration.

## 0.6.0

### Minor Changes

- a76cf49: Blocks field: `{ type: 'blocks', blocks: [{ slug, fields }] }` holds rows of different kinds (`{ id, blockType, ...fields }`), validated, populated and typed as a union, with an admin editor to add, reorder and remove blocks. Inferred types now treat arrays, blocks, groups and hasMany fields as always present.
- a76cf49: Localized arrays and hasMany fields: one list per locale (child tables get a `_locale` column; existing rows become the default locale's), queryable as `tags.en`. Reads with `locale: 'all'` no longer turn localized relationships into `null`.
- a76cf49: Scheduled publishing: `schedule: true` on collections or globals with drafts. `cms.schedule(collection, id, { action, at })`, a Schedule button in the admin, a per-minute runner in long-running servers, `GET <api>/jobs/run` for cron (Bearer `CRON_SECRET`) and `easy-cms run-scheduled`.
- a76cf49: Webhooks: `webhooks: [{ url, events?, collections?, globals?, secret? }]` POSTs signed JSON (`x-easy-cms-signature`) on create, update, delete, publish, unpublish and draft saves, with retries, without slowing saves; `cms.flushWebhooks()` for serverless.

## 0.5.0

### Minor Changes

- df8b783: Localization: `localization: { locales, defaultLocale }` in the config and `localized: true` on fields store one value per locale (one column per locale; the default locale keeps the existing column, so turning it on keeps data). Reads and writes take `locale` (or `'all'`) and `fallbackLocale`, REST takes `?locale=` and `?fallback-locale=`; queries, sorting, slugs and unique values work per locale. The admin gets a content language switcher.
- df8b783: Preview tokens: the admin adds `easy-cms-preview=<token>` to live preview URLs. The token opens one document's current draft (or one global) for an hour without a login, via `GET /:collection/:id?preview=<token>`, so frontends on another origin can preview drafts that were never published. `cms.createPreviewToken` / `cms.verifyPreviewToken` on the server, `getPreviewToken()` in `@easy-cms/core/live-preview`.

## 0.4.0

### Minor Changes

- b6f8aa3: Live preview: `preview: ({ doc }) => url` on a collection or global adds a Preview pane to the admin that shows the real page and updates it as you type, without saving. The server builds the preview document like a normal read (`cms.preview`, `POST /:collection/:id/preview`); pages receive it through `useLivePreview` (auto-imported in Nuxt, `@easy-cms/next/live-preview` in Next.js) or `subscribeLivePreview` from `@easy-cms/core/live-preview`.

## 0.3.0

### Minor Changes

- 8dd12a8: Version history: `versions: true` (or `{ max }`) on a collection or global keeps a version of every save, with history and restore in the Local API (`findVersions`, `findVersion`, `restoreVersion`), REST and a History panel in the admin. With `drafts`, a draft of a published document is kept as a version and the published document stays live until it is published again; `unpublish` and `discardDraft` are new actions. Projects without versions are unchanged and need no migration.

## 0.2.0

### Minor Changes

- d626995: Standalone mode: `easy-cms serve` runs the admin and REST API as their own server (with `--watch` for development and `/healthz`), so Vite, React, Vue or static frontends can use Easy CMS as a backend. `create-easy-cms` sets one up in a new or empty directory, or with `--standalone`. The REST API supports CORS through the new `cors` config option; `createStandaloneHandler` is exported for Bun, Deno or Hono servers.

## 0.1.1

### Patch Changes

- 01f3816: - Next.js builds no longer trace the whole project into the server output: the config lookup and local upload storage mark their runtime paths with `turbopackIgnore`.
  - `create-easy-cms` and the "secret is required" error now say that the secret must be set in the production environment (Nuxt's production server does not read `.env`).

## 0.1.0

### Minor Changes

- 312df64: First release of Easy CMS: an embedded, code-first headless CMS for Nuxt and Next.js with an admin UI,
  typed Local API, REST API, SQLite and Postgres adapters, uploads, drafts, hooks and access control.
