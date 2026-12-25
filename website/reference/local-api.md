# Local API reference

Every method of the `cms` object you get from `useEasyCMS()` (Nuxt), `getEasyCMS(config)`
(Next.js) or `createEasyCMS(config)`. A test checks this list against the `EasyCMS` class. For
examples, see [Local API](/guide/local-api).

The Local API trusts its caller and skips access rules. Pass `{ user, overrideAccess: false }`
to apply them, as the REST API does.

## Options

| Option | On | |
|---|---|---|
| `overrideAccess` | every method | `false` applies access rules for `user`. Default `true`. |
| `user` | every method | The user to check access for; `null` = not logged in. |
| `context` | every method | What the call is about besides its user, e.g. its tenant: given to access rules, hooks and `filterOptions`. From `forRequest`, or your own. |
| `depth` | reads and writes | Levels of relationships to populate. Default 1, at most 3. |
| `locale` | reads and writes | A content locale, or `'all'` for `{ [locale]: value }`. Default: the default locale. |
| `draft` | reads | Include drafts. Default: published documents only. |
| `fallbackLocale` | reads | Use the default locale's value when a value is empty. Default `localization.fallback`. |
| `where` | `find`, `count` | Filter: `{ field: { equals, not_equals, in, not_in, gt, gte, lt, lte, like, exists } }`, with `and` / `or`. Values may be `'$me'`, `'$now'`, `'$today'`, `'$startOfWeek'` or `'$startOfMonth'` ([Me, now and today](/guide/local-api#where-values)). |
| `sort` | `find` | Field path; `-` for descending. Default `-createdAt`. |
| `limit` | `find` | Default 10; `0` returns every match. |
| `page` | `find` | 1-based. Default 1. |

`find` returns `{ docs, totalDocs, limit, page, totalPages, hasNextPage, hasPrevPage }`.

<!-- api: EasyCMS -->
## Methods

### Documents

| Method | Returns | |
|---|---|---|
| `find(collection, options?)` | a page of documents | List with `where`, `sort`, `limit`, `page`; `count: false` skips the totals (`null`); `cursor` pages by cursor (`nextCursor`). |
| `findById(collection, id, options?)` | document \| `null` | One document. |
| `count(collection, options?)` | `number` | How many match `where`. |
| `aggregate(collection, { sum \| avg, where?, … })` | `number \| null` | The sum or average of a top-level number field over what matches `where`, by the database; `null` when none has a value. |
| `create(collection, data, options?)` | document | Validates, runs hooks, saves. |
| `update(collection, id, data, options?)` | document | Changes the given fields. With `where`, only while the stored document matches it (compare and set): `null` when it doesn't, so one of two concurrent calls wins. |
| `increment(collection, id, field, by, { min?, max? })` | `number \| null` | Adds `by` to a top-level number field in one statement, safe with concurrent calls, e.g. stock. `null` when the result would pass `min` / `max`; `NotFoundError` when there is no such document. Skips hooks and access. |
| `delete(collection, id, options?)` | the deleted document | Also deletes its versions and scheduled jobs. Deleting a user with `auth.rbac`: `{ transferTo: id }` gives the documents they own to another user; otherwise they have no owner. |

### Transactions and SQL

| Method | Returns | |
|---|---|---|
| `transaction(async (tx) => …)` | what the function returns | Runs the function in one database transaction: every read and write inside joins it, by `tx` or any code it calls. Commits when it resolves, rolls back and rethrows when it throws. `before*` hooks run inside; `after*` hooks, webhooks, `on` listeners, `emit()` events and realtime events wait for the commit and are dropped on a rollback. Inside one already, it joins it. Uploaded files are not rolled back. [Transactions](/guide/local-api#transactions) |
| `sql` (a tagged template: `` sql`select … ${value}` ``) | rows | Raw SQL; each `${}` is a bound parameter. In the transaction when inside one. No access rules, hooks, validation, versions or events. [Raw SQL](/guide/local-api#raw-sql) |

### Media

| Method | Returns | |
|---|---|---|
| `upload({ data, name }, fields?, options?)` | media document | Stores a file; images get dimensions and resized copies. |
| `uploadFromURL(url, fields?, options?)` | media document | Downloads a file from a link, then as `upload`. [From a link](/guide/uploads#from-a-link) |
| `mediaURL(key)` | `string` | URL of a stored file: public, or the API's for private files. |
| `signedMediaURL(doc, { expiresIn?, size? })` | `string` | A link to a private file that works without signing in until it expires (default `'1h'`, at most `'7d'`). [Private folders](/guide/uploads#private-folders) |
| `verifyMediaSignature(key, expires, signature)` | `boolean` | Whether a signed link is genuine and not expired. |
| `storageFor(isPrivate)` | `StorageAdapter` | The storage for public or private files (`upload.privateStorage`). |
| `createUpload({ name, size, type? }, fields?, options?)` | `{ ticket, upload }` | Starts an upload straight to the storage. [Large files](/guide/uploads#large-files) |
| `completeUpload(ticket, options?)` | media document | Checks a file sent straight to the storage and makes its document. |
| `mediaUsage(ids)` | `number` | How many documents use these files in a top-level upload field. |

### Drafts and versions

| Method | Returns | |
|---|---|---|
| `unpublish(collection, id, options?)` | document | Takes a document off the site. |
| `discardDraft(collection, id, options?)` | document | Throws away the pending draft of a published document. |
| `findVersions(collection, id, options?)` | a page of versions | Newest first. Needs update access. |
| `findVersion(collection, id, versionId, options?)` | version \| `null` | One version with its `data`. |
| `restoreVersion(collection, id, versionId, options?)` | document | Makes an old version current (as a draft with drafts). |

### Globals

| Method | Returns | |
|---|---|---|
| `findGlobal(slug, options?)` | global | Read a global. |
| `updateGlobal(slug, data, options?)` | global | Change a global. |
| `unpublishGlobal(slug, options?)` | global | Take it off the site. |
| `discardGlobalDraft(slug, options?)` | global | Throw away its pending draft. |
| `findGlobalVersions(slug, options?)` | a page of versions | Newest first. |
| `findGlobalVersion(slug, versionId, options?)` | version \| `null` | One version. |
| `restoreGlobalVersion(slug, versionId, options?)` | global | Make an old version current. |

### Live preview

| Method | Returns | |
|---|---|---|
| `preview(collection, id \| null, data, options?)` | `{ doc, url }` | The document as if `data` were saved; nothing is written. |
| `previewGlobal(slug, data, options?)` | `{ doc, url }` | The same for a global. |
| `compute(collection, id \| null, data, options?)` | document | [Computed fields](/guide/computed-fields) worked out for unsaved `data`; nothing is written. |
| `computeGlobal(slug, data, options?)` | global | The same for a global. |
| `recompute(collection, { after?, batch?, onBatch? })` | `{ scanned, updated, last }` | Works out stored computed fields of every document again and writes those that changed; no hooks, `updatedAt` kept. |
| `createPreviewToken(target, { expiresIn? })` | `string` | A token that opens one draft without a login (default one hour). |
| `verifyPreviewToken(token)` | target \| `null` | What a token opens, or `null` when invalid or expired. |

### State machines

| Method | Returns | |
|---|---|---|
| `transition(collection, id, name, { input?, user?, overrideAccess? })` | document | Moves it to another state: checks the state it starts from, `access`, `requires` and `guard`, writes with compare and set (a 409 for the loser of a race), records its history; `effect` runs after commit. [State machines](/guide/state-machines) |
| `transitionHistory(collection, id, options?)` | `StateTransitionRecord[]` | Its transitions, newest first; needs read access. |
| `lockedFields(collection, id)` | `true \| string[]` | The fields its state locks. |

### Scheduling

| Method | Returns | |
|---|---|---|
| `schedule(collection, id, { action, at }, options?)` | job | Publish or unpublish at `at`. |
| `findSchedule(collection, id, options?)` | jobs | Pending jobs of a document, soonest first. `missing` on a `publish` job: the required fields still empty ([Scheduling](/guide/drafts#scheduled-publishing)). |
| `cancelSchedule(collection, id, jobId, options?)` | — | Cancel a pending job. |
| `scheduleGlobal(slug, { action, at }, options?)` | job | The same for a global. |
| `findGlobalSchedule(slug, options?)` | jobs | |
| `cancelGlobalSchedule(slug, jobId, options?)` | — | |
| `upcomingSchedules({ limit?, from?, to?, user?, overrideAccess? })` | jobs | The next pending jobs across everything; `from`/`to` (ISO) keep those due in that range. |

### Jobs and webhooks

| Method | Returns | |
|---|---|---|
| `runJobs(now?)` | `{ scheduled, webhooks, emails, jobs, outbox, tasks, effects, bulk }` | Due scheduled jobs, webhook and email retries, the config's `jobs`, outbox entries, tasks and transition effects that are due (what cron and the timer call). |
| `jobs.enqueue(name, payload?, { delay?, runAt?, idempotencyKey? })` | task id | Adds a [task](/guide/jobs#tasks) to run once; inside `cms.transaction`, once it commits. |
| `jobs.get(id)`, `jobs.list({ name?, status?, limit? })` | `TaskRecord`, `TaskRecord[]` | Tasks with their status, attempts and error. |
| `jobs.cancel(id)`, `jobs.retry(id)` | `boolean` | Cancels a waiting or failed task; puts a failed or cancelled one back in line. |
| `jobs.idle()` | — | Waits for tasks this process started; call before a serverless function returns. |
| `workflows.start(name, input?, { id? })` | run | Starts a [workflow](/guide/workflows) run, or returns the one with that id. |
| `workflows.sendEvent(event, payload?)` | `number` | Sends an event to waiting runs; returns how many it woke. |
| `workflows.get(id)`, `workflows.list({ name?, status?, limit? })` | run with steps, runs | Runs with their status, and a run's steps. |
| `workflows.cancel(id)`, `workflows.retry(id)` | `boolean` | Stops a run that hasn't finished; runs a failed one (or one that needs attention) again from where it stopped. |
| `on(event, handler)` | `() => void` (stops listening) | Runs `handler({ event, data, about? })` after an event on this server: content changes, `cms.emit()` events and Easy CMS's failure events. Errors are logged. [Webhooks](/guide/webhooks#listening-on-the-server) |
| `emit(event, data, about?)` | — | Sends an event of the config's `events` (e.g. `order.paid`) to the webhooks that list it; `about`: `{ collection, id }`. [Webhooks](/guide/webhooks#your-own-events) |
| `runScheduled(now?)` | `{ ran, failed }` | Only the due scheduled jobs. |
| `retryScheduled(id)` | `boolean` | Puts a failed scheduled job back in the queue and runs what is due; `false` when it isn't a failed one. |
| `retryWebhooks(now?)` | `{ sent, failed }` | Only the due webhook retries. |
| `startScheduler(interval?)` | — | Runs `runJobs` every `interval` ms (default one minute). `createEasyCMS` starts it when something is scheduled or webhooks are set. |
| `flushWebhooks()` | — | Waits for deliveries in progress; call before a serverless function returns. |
| `flushOutbox()` | — | With `outbox: true`: waits until the outbox ran what saves left so far; call before a serverless function returns. What fails stays queued for its retry. |
| `sendEmail(message)` | — | Queues an email for the config's `email` adapter and sends it in the background. [Email](/guide/email) |
| `flushEmails()` | — | Waits for emails being sent; call before a serverless function returns. |
| `settle()` | — | Waits for work that goes on after a response (backups, emails and webhooks being sent, the outbox, tasks), e.g. before a serverless function returns. The API handlers do it with the host's `waitUntil`. |
| `inBackground(promise)` | — | Keeps track of work that goes on after a response, for `settle()` and `busy` (`true` while any goes on). |
| `emailAdapter()` | `EmailAdapter \| undefined` | The adapter that sends now: the email provider an admin chose, else the config's `email`. [Email providers](/guide/email#providers) |

### Search

| Method | Returns | |
|---|---|---|
| `search(query, { collections?, locale?, limit?, page?, depth?, user?, overrideAccess? })` | `{ hits: { collection, doc }[], total, page, limit, hasNextPage }` | Published documents of collections with `search`, best match first, read with the access options given. `total` counts matches before access rules. [Search](/guide/search) |
| `subscribe(collection, { where?, id?, draft?, depth?, locale?, after?, user?, overrideAccess? })` | async iterator of `{ event, eventId, collection, id, doc? }`, with `ready` and `close()` | Changes of a collection with `realtime: true`, saved on any instance: `create`, `update`, `publish`, `unpublish` with the document as read with the access options given; `delete` and `leave` with its id. [Realtime](/guide/realtime#local-api) |
| `reindexSearch(collection?)` | `{ collection, documents }[]` | Builds the search index again from the database, for every searchable collection or one. |

### Other

| Method | Returns | |
|---|---|---|
| `createApiKey({ name, permissions?, expiresAt?, user? }, options?)` | `{ key, doc }` | A new [API key](/guide/api-keys) (with `apiKeys: true`); the key is returned only here. |
| `documentPermissions(collection, id, user)` | `{ update, delete }` | What a user may do with one document. |
| `runAction(collection, name, { id } \| { ids } \| { where }, { user, input? })` | `{ message?, open? }`, or a bulk result | Runs a collection's [action](/guide/actions) as `user`, checking who may, `when` and its form: on one document, up to 100 now, or every match in the background. |
| `runListAction(collection, name, { user, where?, input? })` | `{ message?, open? }` | Runs a collection's [list action](/guide/actions#list-actions) once as `user`, with the list's filter (`{}` by default), checking who may, `when` and its form. |
| `destroy()` | — | Stops the scheduler, waits for webhook deliveries and closes the database. |
| `uniqueScope(collection, field, { user?, context? })` | `{ [field]: value }` | What a unique field's values differ within for a call (`uniqueWithin`, e.g. the tenant), as its hooks would set it; `{}` when unique everywhere. For finding documents by such a field. |
| `forRequest(request \| headers)` | `{ user, context }` | A request's user (session cookie or Bearer token) and context (`onRequest`), as REST works them out; pass both with `overrideAccess: false`. |

The `cms` object also has `config` (the resolved config), `auth` (login and session checks),
`auth.sso` (signing in with `auth.providers`), `audit` (with `audit`: `audit.record({ action, target, doc })` writes an entry), `roles` (with `auth.rbac`: `roles.allows(user, { collection }, operation)` says what a user's role
allows), `integrations` (connections: `integrations.get(id)`, [Integrations](/guide/integrations)),
`emailProviders` (with email providers: `emailProviders.suppress(address, reason, detail, source)` keeps an address off the site's email, [Email providers](/guide/email#providers)),
`signIn` (sign-in providers: `signIn.providers()` lists those signing people in now, the config's and those turned on in the admin; `signIn.reset(null)` goes back to the config's, [In the admin](/guide/sso#in-the-admin)),
`ai` (with `@easy-cms/plugin-ai`, else `null`: `ai.generate({ feature, prompt })`, [AI](/guide/ai)), `db`,
`storage`, `logger` and `cwd`.

`db` is the database adapter, beneath access rules, hooks and versions: what it offers can change
between minor versions. `config` is the resolved config: the options you set are stable, the rest
(defaults filled in) may grow. `@easy-cms/core/internal` and `@easy-cms/drizzle` are shared by the
`@easy-cms/*` packages and are not part of the public API.
