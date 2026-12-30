# Drafts, versions & scheduling

::: info What you'll learn
Drafts, the version history and restoring, and publishing or unpublishing at a set time.

**Before this page:** [Configuration](./configuration).
:::

<Screenshot name="edit" alt="A post with its publishing panel and history" />

```ts
{ slug: 'posts', drafts: true, fields: [/* … */] }
```

A collection (or global) with `drafts: true` gets a `status` of `draft` or `published`. New
documents start as drafts.

- **Drafts may be incomplete:** `required` is not enforced while `status` is `draft`; types
  still are.
- **Publishing validates everything.**
- **Reads return published documents** unless you pass `draft: true`: `find`, `findById`,
  `count`, populated relationships and the REST API. Over REST, `?draft=true` only works for
  logged-in users.
- **A global that isn't published reads as empty:** its default values, with `status: 'draft'`.
  The log names it once, so an empty header or footer is easy to explain.

```ts
await cms.find('posts') // published only
await cms.find('posts', { draft: true }) // everything
await cms.update('posts', id, { status: 'published' }) // publish
await cms.update('posts', id, { status: 'draft' }) // unpublish
await cms.updateGlobal('site', { name: 'My site', status: 'published' }) // save and publish a global
```

In the admin, a draft has **Save draft** and **Publish**; a published document has **Save** (stays
published) and **Unpublish**.

Without versions a document has one copy: saving a published document as a draft unpublishes
it. Turn on versions to edit drafts while the published version stays live.

## Versions

```ts
{ slug: 'posts', drafts: true, versions: true, fields: [/* … */] }
// or versions: { keep: 100 } — versions kept per document (default 50)
```

With `versions`, every save of a document (or global) is kept as a version:

- **History:** list versions, see a document as it was, and **restore** one. Restoring saves
  the old content as a new version; with drafts it is restored as a draft.
- **Separate drafts** (with `drafts: true`): saving a draft of a **published** document keeps the
  draft as a version. The site keeps showing the published content until you publish again.
  Reads with `draft: true` (the admin, previews) return the pending draft.
- **Unpublish** is its own action, and a pending draft can be **discarded** to go back to what is
  live. Discarded drafts stay in the history.

```ts
await cms.update('posts', id, { title: 'New title', status: 'draft' }) // live post unchanged
await cms.findById('posts', id) // the published post
await cms.findById('posts', id, { draft: true }) // the pending draft
await cms.update('posts', id, { status: 'published' }) // publish the draft
await cms.discardDraft('posts', id) // or throw it away
await cms.unpublish('posts', id) // take the post off the site

const { docs } = await cms.findVersions('posts', id) // newest first: id, status, latest, author, createdAt
const version = await cms.findVersion('posts', id, docs[1].id) // { ..., data }
await cms.restoreVersion('posts', id, docs[1].id)
```

Globals have the same methods: `findGlobalVersions`, `findGlobalVersion`, `restoreGlobalVersion`,
`unpublishGlobal` and `discardGlobalDraft`.

In the admin, documents with versions get a **History** panel. A published document with a
pending draft shows **Unpublished changes**, with **Publish changes**, **Save draft**,
**Discard changes** and **Unpublish**.

Things to know:

- Only users who may **update** a document can read its versions; they hold unpublished content.
- Versions are stored in one table (`ecms_document_versions`), added when the first collection or
  global turns versions on. In production that change needs a migration like any other.
- `where` filters and sorting apply to the published content; a pending draft is shown in the
  results but not matched on its own values.
- Hidden fields (such as password hashes) are never stored in versions.

## Scheduled publishing

```ts
{ slug: 'posts', drafts: true, schedule: true, fields: [/* … */] }
```

`schedule` lets editors publish or unpublish at a set time (the admin gets a **Schedule**
button). With versions, a scheduled publish puts the pending draft live.

The admin shows what is pending wherever a status shows (the edit page, lists, the calendar, the
dashboard): **Scheduled · 1 Nov, 09:00** for a draft waiting to go live, and beside **Published**,
**Unpublished changes**, **Publishes · …** or **Unpublishes · …**. On the edit page the date opens
the schedule to change or cancel it; a list's status menu has **Scheduled**.

```ts
await cms.schedule('posts', id, { action: 'publish', at: '2026-10-01T09:00:00+07:00' })
await cms.findSchedule('posts', id) // pending jobs, soonest first
await cms.cancelSchedule('posts', id, jobId)
```

A document with a `required` field still empty can be scheduled. The admin says at once what to fill
in before then, and updates the list with every save; in code it is `missing` on the job, from
`schedule` and `findSchedule`:

```ts
const job = await cms.schedule('posts', id, { action: 'publish', at })
job.missing // [{ field: 'summary', message: 'is required', rule: 'required' }], or not set
```

If it is still empty when the time comes, the document isn't published and the job is kept as
failed. `missing` doesn't run your hooks: a field that a `beforeValidate` hook fills in when
publishing is listed too.

Scheduling the same action again replaces the pending job. Globals have `scheduleGlobal`,
`findGlobalSchedule` and `cancelGlobalSchedule`.

**Who runs the jobs.** Long-running servers (Nuxt, `easy-cms serve`, a self-hosted Next.js)
check every minute. On serverless platforms nothing keeps running, so call the jobs endpoint
from a cron:

```json
// vercel.json — Vercel Cron sends Authorization: Bearer $CRON_SECRET
{ "crons": [{ "path": "/api/cms/jobs/run", "schedule": "* * * * *" }] }
```

Vercel's Hobby plan runs crons once a day. A scheduled GitHub Actions workflow can call the
endpoint more often for free (GitHub may start it a few minutes late):

```yaml
# .github/workflows/jobs.yml — secret CRON_SECRET, variable SITE_URL
on:
  schedule: [{ cron: '*/10 * * * *' }]
jobs:
  run:
    runs-on: ubuntu-latest
    steps:
      - run: >
          curl --fail-with-body -sS -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}"
          "${{ vars.SITE_URL }}/api/cms/jobs/run"
```

Set `CRON_SECRET` (or `cronSecret` in the config) to a random string of at least 32 characters.
Logged-in admins can call it too, with `POST` (a link can't run jobs for them), and
`npx easy-cms jobs:run` runs due jobs once from any cron. When the database doesn't answer (a
dropped connection, a timeout), a job is tried twice more, seconds apart. A job that still fails,
or fails for a reason of the document's (e.g. a publish that doesn't pass validation), is logged
and kept as failed, with the error and its cause. The same run retries
[webhook deliveries](./webhooks#delivery) that failed earlier. **Settings → Jobs** lists what is
waiting, running or failed, with **Retry** on a failed job for admins of the whole site (fix the
document first if it was refused), and runs your own [jobs](./jobs) too.

## Next steps

- [Live preview](./live-preview): preview drafts on the real page.
- [Webhooks](./webhooks): tell other services about publishing.
