# REST API

::: info What you'll learn
The HTTP API at `/api/cms`: endpoints, queries, authentication, CSRF and errors.

**Before this page:** [Local API](./local-api).
:::

Served at `routes.api` (default `/api/cms`). All responses are JSON; access rules always apply.

## Collections

| Method | Path | |
|---|---|---|
| GET | `/:collection` | List. Query: `where`, `sort`, `limit` (1–100), `page`, `depth`, `draft`, `count=false` (no `totalDocs`/`totalPages`, faster on large collections), `cursor` (`?cursor=` for the first page, then `nextCursor`; instead of `page`): [counting and cursors](./local-api#find-results) |
| POST | `/:collection` | Create (JSON body) |
| GET | `/:collection/:id` | One document. Query: `depth`, `draft`, `preview` (a [preview token](./live-preview#preview-tokens): the current draft, no login) |
| PATCH | `/:collection/:id` | Update the given fields |
| DELETE | `/:collection/:id` | Delete |
| GET | `/:collection/export.csv` | Signed in (session or API key): the list as CSV, UTF-8 with a BOM, at most 100,000 rows. Query: `where`, `sort`, `locale`, `draft`, `ids` (only these), `columns` (`title,author,updatedAt`, or `all`: every field you may read), `headers=names` (field names instead of labels), `lang` (`en` or `th`, for labels). Relationships are titles, rich text plain text, dates ISO 8601 in `timeZone`. Each export goes to the audit log; `admin.export: false` turns it off ([Export](/guide/admin#export-to-csv)) |
| POST | `/:collection/bulk` | Signed in: `{ action, ids }` (at most 100) runs `publish`, `unpublish`, `delete` or `move` (media, with `folder`) on each document now, with the user's access, and answers `{ done, skipped, failed }` (`skipped`: `forbidden` or `not-found`). `{ action, where }` does it to every match, at most 10,000, in the background: `202` with the operation; `GET /:collection/bulk/:id` says how far it got (and moves it on), `POST /:collection/bulk/:id/cancel` stops it after the current 100 |
| GET / PATCH | `/globals/:slug` | Read / update a global (`POST` works too) |
| POST | `/media` | Upload (`multipart/form-data`, field `file`), or JSON `{ url }` to download it ([from a link](/guide/uploads#from-a-link)) |
| GET | `/media/file/:name` | A stored file (public) |
| GET | `/auth/:provider/login` | Starts signing in with a provider (`?redirect=` an admin page); `/auth/:provider/callback` finishes. `POST /auth/:provider/link` (signed in) returns `{ url }` to link an account; `GET /auth/identities` and `DELETE /auth/identities/:id` list and unlink them ([Single sign-on](/guide/sso)) |
| GET | `/admin/audit` | For admins and roles given it: audit log entries, newest first (`action`, `target`, `doc`, `actor`, `from`, `to`, `page`). `/admin/audit.csv` exports them; `POST /admin/audit/verify` checks their signatures ([Audit log](/guide/audit-log)) |
| GET | `/admin/status` | For admins (and [roles](/guide/roles) given it): the system and what needs attention ([Health checks](/guide/health-checks)) |
| GET | `/admin/roles` | For admins, with `auth.rbac`: the roles and what can be given. `POST /admin/roles` with `{ key, name?, permissions? }` adds one; `PATCH /admin/roles/:id` with `{ name?, permissions? }` changes one; `DELETE /admin/roles/:id` deletes one; `GET /admin/roles/:id/history` lists its changes ([Roles](/guide/roles)) |
| GET | `/admin/backups` | For admins: the backup settings and backups. `POST /admin/backups` backs up now (202); `GET /admin/backups/:id/download` downloads one; `DELETE /admin/backups/:id` deletes one |
| GET | `/admin/email` | For admins: the email adapter and its settings (never secrets). `POST /admin/email/verify` checks the connection; `POST /admin/email/test` with `{ to?, locale? }` sends a test email now (5 in 10 minutes) |
| GET | `/admin/deliveries` | For admins (and roles given it): saved webhook deliveries or emails (`kind=webhook\|email`, `state=failed\|pending`, `page`). `POST /admin/deliveries/:kind/:id/retry` and `/:kind/retry` (all failed) send now; `DELETE /admin/deliveries/:kind/:id` and `/:kind` (all failed) delete |
| GET | `/:collection/:id/versions` | Versions, newest first. Query: `limit`, `page` |
| GET | `/:collection/:id/versions/:version` | One version with its `data` |
| POST | `/:collection/:id/versions/:version/restore` | Restore a version |
| POST | `/:collection/:id/unpublish` | Unpublish (collections with drafts) |
| POST | `/:collection/:id/discard-draft` | Discard the pending draft |
| GET / POST | `/:collection/:id/schedule` | Pending [scheduled](./drafts#scheduled-publishing) jobs / schedule `{ action, at }` |
| DELETE | `/:collection/:id/schedule/:job` | Cancel a scheduled job |
| GET / POST | `/jobs/run` | Run due scheduled jobs and webhook retries (cron secret; admins with `POST`) |
| POST | `/:collection/:id/preview` | [Live preview](./live-preview): `{ doc, url }` for unsaved changes (`/:collection/preview` for a new document) |

Globals have the same version routes under `/globals/:slug/…` (`versions`, `versions/:version`,
`versions/:version/restore`, `unpublish`, `discard-draft`, `preview`, `schedule`). Version and preview routes need update access.

What the admin UI alone uses lives under `/admin/ui/…` (`schema`, `counts`, `search`, `modules`,
`scheduled`, `access`, `bulk`, `total`, `media-usage`, `owned`, `sso`). Those routes are internal, not part of the
public API, and may change in any release; build on the routes above instead.

`where` uses brackets or JSON:

```
GET /api/cms/posts?where[status][equals]=published&where[views][gte]=10&sort=-createdAt&limit=20
GET /api/cms/posts?where={"or":[{"featured":{"equals":true}},{"views":{"gt":100}}]}
```

`in` / `not_in` accept comma-separated values, `exists` takes `true`/`false`, and `equals=null`
matches empty values. `draft=true` only works for logged-in users. With
[localization](./localization), `locale` (`th`, `en`… or `all`) and `fallbackLocale=false` work on
every read and write.

With a [search adapter](./search), `GET /api/cms/search?q=…` searches published documents of
the collections that have `search`, best match first.

## Authentication

| Method | Path | |
|---|---|---|
| POST | `/auth/login` | `{ email, password }` → session cookie, `{ user, exp, csrfToken }` |
| GET, DELETE | `/auth/sessions` | Your sessions; `DELETE` ends the others, `DELETE /auth/sessions/:id` one ([more](./auth#your-sessions)) |
| POST | `/auth/confirm` | `{ password, code? }` → for 10 minutes this session may change how the account is signed in to |
| POST | `/auth/totp` | `{ token, code }` → finishes a login that answered `401` with `totp` (below) |
| POST | `/auth/logout` | Ends the session |
| GET | `/auth/me` | `{ user, csrfToken }` for the current session |
| GET | `/auth/init` | `{ hasUsers }` |
| POST | `/auth/first-register` | Creates the first admin while there are no users |
| GET | `/auth/signup` | With `auth.members.signUp`: `{ token, turnstile, verifyEmail }` for a sign-up form ([Site members](./members)) |
| POST | `/auth/signup` | `{ email, password, name?, token }` → `202 { verify: true }`, or a session without email confirmation |
| POST | `/auth/verify-email` | `{ token }` from the confirmation email → confirms it and signs in |
| POST | `/auth/forgot-password` | `{ email }` → emails a link to set a new password ([Authentication](./auth)) |
| GET | `/auth/reset-password` | `?token=` → checks a password link |
| POST | `/auth/reset-password` | `{ token, password }` → sets the new password and signs in |

With an [authenticator app](./auth#authenticator-app), every route above that signs in answers `401` with
`totp: { step, token, expiresAt }` in the body instead of a session. Send the `token` with the app's
code or a recovery code to `POST /auth/totp` within ten minutes. With `step: 'setup'` the role needs
an app first: `totp` also has its `secret` and `uri` (the QR code's text), and the answer to
`POST /auth/totp` has `recoveryCodes`. Scripts are better off with an [API key](./api-keys).

These routes used to live under `/users/…` (`/users/login`, `/users/me`…). The old paths keep
working as aliases through 1.x.

**Browsers** send the session cookie. Every POST, PATCH, PUT and DELETE made with the cookie
must include the CSRF token as `x-csrf-token` (from the login response, `GET /auth/me` or the
`ecms-csrf` cookie), and come from the API's own origin or one in `auth.trustedOrigins`.

**Servers and apps** send `Authorization: Bearer <token>` with an [API key](./api-keys) or the
session token ([how to get one](./auth#tokens-for-other-apps)); no CSRF token is needed.

## Reading from edge runtimes

Easy CMS needs Node.js, but `@easy-cms/core/client` doesn't: it reads content over this API from
Vercel's edge runtime, Cloudflare Workers, Deno or the browser. It is one file with no
dependencies, and gives the same document types as the Local API.

```ts
import { createClient } from '@easy-cms/core/client'
import type config from './easy-cms.config' // types only: nothing of the config is bundled

const cms = createClient<typeof config>({ url: 'https://cms.example.com/api/cms' })

const { docs } = await cms.find('posts', {
  where: { category: { equals: 3 } },
  sort: '-publishedAt',
  limit: 10,
  fetch: { next: { revalidate: 60, tags: ['posts'] } }, // passed on to fetch
})
const post = await cms.findById('posts', 12) // null when there is none
const site = await cms.findGlobal('site')
const preview = await cms.findById('posts', 12, { preview: token }) // the page's easy-cms-preview
const results = await cms.search('easy', { collections: ['posts'] })
```

Without the config at hand (another repository), use the types from
[`easy-cms generate:types`](./typescript): `createClient<{ collections: Collections; globals: Globals }>()`.

| Option | |
|---|---|
| `url` | The API's URL, `routes.api` on your site. |
| `token` | An [API key](./api-keys) or session token, sent as `Bearer`: reads what it may, and `draft: true`. Keep it on the server. |
| `fetch` | Your own `fetch`. |
| `fetchOptions` | Passed to every request, e.g. `{ cf: { cacheTtl: 60 } }` on Cloudflare. |

`find` takes `where`, `sort`, `limit`, `page`, `cursor`, `count`, `depth`, `locale`,
`fallbackLocale` and `draft`, as the query parameters above. A refused request throws an
`EasyCMSClientError` with `status` and the API's `errors`. The client only reads: write with the
REST API or the Local API on the server.

## CORS

Browser code on another origin can call the API when that origin is listed in `cors` (or in
`auth.trustedOrigins`, which also allows cookies). Preflight `OPTIONS` requests are answered for
those origins; other origins get no CORS headers, so the browser blocks the response.

## Errors

```json
{ "errors": [{ "message": "is required", "field": "title", "code": "VALIDATION_ERROR" }] }
```

| Code | Status | When |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid data: each error names its `field`. A built-in check also has `rule` (`required`, `email`, `number`, `date`, `option`, `minLength`, `maxLength`, `min`, `max`, `minItems`, `maxItems`, `unique`) and, for a limit, `params` (`{ "max": 60 }`), to say it in your own words; a field's own `validate` has none. |
| `BAD_USER_INPUT` | 400 | A wrong query or argument, e.g. an unknown field in `where` or `limit=500`. |
| `UNAUTHORIZED` | 401 | Not signed in where that is needed (with `WWW-Authenticate: Bearer`). |
| `FORBIDDEN` | 403 | Not allowed. |
| `OUTSIDE_ACCESS` | 403 | The change would take the document out of what you may change ([`checkAfterUpdate`](./access-control#check-after-update)). Nothing was saved. |
| `CONFIRM_REQUIRED` | 403 | [Confirm it's you](./auth#confirm) first, with `POST /auth/confirm`. |
| `NOT_FOUND` | 404 | No such document, collection or route. |
| `METHOD_NOT_ALLOWED` | 405 | The route takes other methods (listed in `Allow`). |
| `PAYLOAD_TOO_LARGE` | 413 | The body or the file is over the limit. |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | Not JSON (or multipart for uploads). |
| `TOO_MANY_REQUESTS` | 429 | Too many attempts or requests ([`rateLimit`](./security#rate-limits)); `Retry-After` says how many seconds to wait. |
| `CONFIG_ERROR`, `INTERNAL_SERVER_ERROR` | 500 | Something went wrong on the server; in production without details. |

New codes may be added; these keep their meaning. On the server, every Easy CMS error has the same
`code` (`error.code`, with `error.status`).

Successful calls answer 200, or 201 when they create a document (202 when signing up waits for the
email to be confirmed). Calls that start a session (login, sign-up, first admin, confirming an
email, setting a password) answer 200 with it. `DELETE` on a document answers with the document;
other deletions answer `{ "deleted": n }`.

## Next steps

- [Users & auth](./auth): log in and tokens.
- [TypeScript](./typescript): types for other apps.
