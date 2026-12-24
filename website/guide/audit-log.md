# Audit log

::: info What you'll learn
How to keep a record of who changed what and when, who signed in, and what admins did, and how to
check that the record wasn't tampered with.

**Before this page:** [Users & auth](./auth).
:::

<Screenshot name="audit" alt="Settings → Audit log: filters, and entries with the time, the action, the document and who did it" />

Turn it on in the config:

```ts
audit: true, // or { keepDays: 365, values: true, failedLogins: 20 }
```

It adds the `audit-logs` table: create a migration (`npx easy-cms migrate:create audit`). Admins
then find **Settings → Audit log**; with [roles from the admin](./roles), other roles can be given
the page too.

Without the audit log, failed sign-ins (`login.failed`, `login.locked`, `sso.failed`) are still
written to the server's log as warnings, with the email tried and the IP address.

## What is recorded

- **Content:** creating, changing, publishing, unpublishing, restoring and deleting documents and
  globals, uploads, and scheduling, with **which fields changed** and their values before and
  after. A deleted document's title is kept.
- **Signing in:** creating the first admin, logins, failed logins (with the email tried),
  lock-outs, logouts, forgotten passwords, password links, and [single sign-on](./sso) (signing in, linking and unlinking), and
  [authenticator apps](./auth#authenticator-app): turned on, off or reset, and which logins used one.
- **Admin actions:** users (their role, deactivating them), roles, API keys, backups started,
  downloaded and deleted, test emails, and retried or deleted deliveries.

Each entry says **who** (their email at the time, still readable after they're deleted), **how**
(signed in, an API key by name, code, or a scheduled job), the **IP address** and the browser.
Reading is not recorded.

Changes made by your own code through the Local API (hooks, plugins, seed scripts) are recorded
too, as **code (system)**, or as the `user` you pass.

## Values

- Hidden fields, such as the password hash, are never kept; a new password shows only as
  "password changed".
- Rich text, blocks, arrays and JSON show only that they changed; values over 500 characters are cut.
- With sensitive data, `audit: { values: false }` keeps only which fields changed.

## In the admin

- **Settings → Audit log** lists entries newest first. Filter by action, collection, who and dates;
  open an entry to see each field before and after. **Export CSV** downloads the filtered entries
  (up to 10,000).
- A document's page shows its **Activity**: its latest entries, with a link to all of them.
- The dashboard warns about **many failed sign-ins** within an hour (`failedLogins`, default 20),
  entries that couldn't be written, and a failed integrity check.

## Tamper evidence

Entries can't be changed or deleted through Easy CMS: only those older than `keepDays` days (default
365; `0` keeps them all) are deleted, oldest first. Each entry is **signed** with your
`EASY_CMS_SECRET`, and with its id (after [rotating the secret](./security#rotating-the-secret),
sign them again with `easy-cms audit:resign`). **Check integrity** (and a daily check from
[scheduled jobs](./drafts#scheduled-publishing)) finds:

- **Entries changed in the database**, including one copied over another: the copy's signature is
  for the other entry's id.
- **Missing entries**: ids missing between entries (an insert that failed in Postgres leaves one
  too), and the newest entries deleted. Each server remembers the ids of the entries it wrote and
  checked lately, so its next check misses the newest ones at once.
- **The id counter set back** (`sqlite_sequence`, Postgres `setval`) so new entries take the ids of
  deleted ones: the server that wrote or checked them notices the first id used again, logs an
  error and records `audit.rewound`, which every check counts as missing entries.

With the [multi-tenant plugin](./multi-tenant), only admins of all tenants run it.

Entries written by older versions were signed without their id. They still check out, and the
first check signs them with it. Until then, a copy of one has the same signature as an entry before
it, and is found. After that check, an entry signed without its id that is older than it (put back
from an old copy of the database, say) is found too.

Each check also writes a line to the server's log with the number of entries and the last id
(`Audit log checked: …`), to compare with later.

What it can't see: someone who also has your secret, and the newest entries deleted with the id
counter set back while no server that wrote or checked them is running (a server remembers ids only
while it runs; compare the last id in the server's log). Restoring a backup of the database while
servers run looks like a rewind: restart them. For a copy nobody here can change, send events
elsewhere too, e.g. with [webhooks](./webhooks).

## Writing entries from code

```ts
await cms.audit.record({ action: 'invoice.sent', target: 'invoices', doc: invoice.id })
```

## If an entry can't be written

The change still goes through: the error is logged on the server, and the dashboard says how many
entries are missing.

## Next steps

- [Roles from the admin](./roles): who may see the audit log.
- [Security](./security): what else is protected.
