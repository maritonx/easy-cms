# Backups & upgrades

::: info What you'll learn
What to back up, how to restore, and how to upgrade Easy CMS safely.

**Before this page:** [Migrations & deployment](./deployment).
:::

Easy CMS keeps everything in two places: the **database** (documents, users, versions, scheduled
jobs, queued webhooks and the migrations table) and the **uploads** (local `upload.dir` or your
S3 bucket). Back up both. The database can be backed up [from the admin](#from-the-admin), on a
schedule; uploads are yours to back up.

## What to back up

| What | Where | How often |
|---|---|---|
| Database | SQLite file or Postgres database | Daily, and before every deploy that runs migrations |
| Uploads | `uploads/` (or `upload.dir`), or the S3 bucket | Daily; turn on bucket versioning for S3 |
| `EASY_CMS_SECRET` | Your host's secret settings | Once, kept in a password manager |
| `backups.encryptionKey` | Your host's secret settings | Once, kept somewhere other than the backups |
| `easy-cms/migrations` | Git | Already there when you commit them |

Losing `EASY_CMS_SECRET` loses no content: it signs sessions and preview links, not passwords.
Setting a new one signs everyone out and invalidates preview links.

## From the admin

<Screenshot name="backups" alt="Settings → Backups: the schedule, back up now, and the backups with Download" />

Admins find **Settings → Backups** in the admin: **Back up now**, the list of backups with who
made them and where each one is, **Download** and **Delete**, and the settings: when backups run
(every day or week, at a time), how many to keep, and **where they go**. What the config sets is
the default: an admin can change it, and **Use the code's** sets it back. `locked: true` keeps the
config's values, shown as set in the code:

```ts
import { sqlite } from '@easy-cms/db-sqlite'

backups: {
  frequency: 'daily',   // or 'weekly'; leave out for backups by hand only
  at: '03:00',           // in `timeZone` (the server's by default; see Jobs)
  keep: 7,               // older ones are deleted
  // locked: true,       // the admin can't change frequency, at and keep
  // dir: 'backups',     // default; never served publicly
  // storage: s3Storage({ bucket: 'my-private-backups' }), // instead of the server's disk
  // encryptionKey: process.env.EASY_CMS_BACKUP_KEY,       // encrypt the files: see below
  // sqlite,             // Postgres only: see below
},
```

- **Each backup is one compressed SQLite file** (`<site>-YYYY-MM-DD-HHmm.db.gz`) of the whole
  database: documents, users, versions, settings. SQLite copies itself; **Postgres** is copied
  into a SQLite file, so pass `sqlite` from `@easy-cms/db-sqlite` as `backups.sqlite` (install the
  package). For a large Postgres database, keep your provider's backups or `pg_dump` too.
- **Turso and other remote libSQL databases** are copied into a local SQLite file, table by table,
  like Postgres; the SQLite adapter does this itself.
- **Uploaded files are not included**: back up the uploads folder, or turn on versioning for the
  S3 bucket.
- **Where they're kept:** `backups/` on the server's disk by default, which is lost with the server
  (and on serverless hosts, with every deploy). Send them to a [destination](#destinations), set
  `backups.storage` to a **private** bucket, or download them. Never use the uploads folder or a public bucket: a backup holds password hashes
  and API key hashes. A `backups.storage` that gives public URLs (e.g. S3 with `publicURL`) logs a
  warning at startup. `create-easy-cms` adds `backups/` to `.gitignore`.
- **Encryption:** with `backups.encryptionKey` (at least 32 characters, e.g.
  `process.env.EASY_CMS_BACKUP_KEY`), each file is encrypted with AES-256-GCM and named
  `….db.gz.enc`, so a leaked bucket or disk holds nothing readable. Downloads from the admin are
  decrypted. Keep a copy of the key somewhere other than the backups: without it they can't be
  restored.
- **Scheduled backups** run with [scheduled jobs](./drafts#scheduled-publishing): every minute on a
  long-running server, or from your cron calling `<api>/jobs/run`. A database that can make
  backups (SQLite, or Postgres with `backups.sqlite`) starts the scheduler even when nothing else
  is scheduled. One runs at a time; one a process stopped in the middle is finished by the next
  run. The dashboard tells admins when the
  last scheduled backup failed, or when none finished in two periods.
- **On serverless hosts** (Vercel, Netlify), a backup goes on after the admin's request has its
  answer: the API handler asks the host to keep the function running until it is done (Next.js's
  `after`, Nitro's `waitUntil`, or Vercel's and Netlify's own). One that never started is made by
  the next jobs run, two minutes on.
- **Downloads** go through the server, for admins only, and the list shows who downloaded each
  backup last. Keep downloaded files as safe as the database.
- Upgrading to Easy CMS 0.32 adds the `database-backups` table: create a migration
  (`npx easy-cms migrate:create backups`).

### Destinations: Google Drive, R2, S3 {#destinations}

Plugins add places backups can go, connected in **Settings → Integrations → Backups**:
`@easy-cms/plugin-backups` has **Google Drive** and **S3-compatible storage** (Cloudflare R2,
Backblaze B2, AWS S3, Wasabi). Connected ones are listed under **Where they go** in Settings →
Backups: tick this server, destinations, or both, each with how many to keep (cheap storage can
keep more).

- A destination that fails (busy, down) is tried again after 1, 5 and 30 minutes, from the file on
  this server; then the backup says so and `backup.failed` tells the [notify plugin](./notifications).
  A connection that was taken back fails at once, and its card in Integrations says why. With only
  destinations ticked and none taking the file, the backup fails.
- **Download** works from any place that still has the file.
- Without `encryptionKey` the page warns while backups leave the server: they hold the whole
  database, users' emails and password hashes included.

```bash [pm]
npm install @easy-cms/plugin-backups
```

```ts
import { backupsPlugin } from '@easy-cms/plugin-backups'

export default defineConfig({
  backups: { encryptionKey: process.env.EASY_CMS_BACKUP_KEY }, // strongly advised
  plugins: [backupsPlugin()],
})
```

#### Google Drive {#google-drive}

Backups go to a folder Easy CMS makes in your Drive (**Easy CMS backups – your site**), through a
Google Cloud app of your own. It asks only for `drive.file`: it sees the files it made, nothing else.

1. In the [Google Cloud console](https://console.cloud.google.com), make a project and enable the
   **Google Drive API**.
2. **Google Auth Platform**: set the audience to **External**, fill in the app's name and email,
   then **Publish app** so it is **In production**. An app left in *Testing* signs out after 7 days,
   and backups stop. `drive.file` needs no review by Google.
3. **Clients → Create client → Web application**, with the redirect URI shown in **Settings →
   Integrations → Google Drive → App keys**:
   `https://example.com/api/cms/admin/integrations/google-drive/callback`.
4. Paste the client ID and secret under **App keys** (or set `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`, which win), accept what is sent to Google, and **Connect**.

**Test** checks the connection and that the folder is still there (not in the bin). Taking the app's
access back in your Google account stops backups at once; the card says to connect again.

#### S3-compatible storage {#s3-compatible}

Any S3 API with a **private** bucket: connecting writes and deletes a small file to check the keys.

| | Endpoint | Region | Keys |
|---|---|---|---|
| Cloudflare R2 | `https://<account id>.r2.cloudflarestorage.com` | `auto` | R2 → Manage API tokens → *Object Read & Write* for the bucket |
| Backblaze B2 | `https://s3.<region>.backblazeb2.com` | e.g. `us-west-004` | Application Keys → read and write to the bucket |
| AWS S3 | empty | the bucket's | An IAM user with `s3:PutObject`, `GetObject`, `DeleteObject` on the bucket |
| Wasabi | `https://s3.<region>.wasabisys.com` | the bucket's | Access keys with access to the bucket |

`Folder in the bucket` (e.g. `backups/`) keeps them apart from anything else in it. R2 keeps 10 GB
free, so a long history costs little: set its own **keep** higher.

#### Your own destination

A plugin's integration says it keeps backups with `backups(values, { app }) => ({ put, get, delete })`;
a failure that trying again won't fix throws an error with `permanent: true`.

### Restoring a backup from the admin

Restoring is done on the server, not in the admin. Unpack the file first:

```bash
gunzip my-site-2026-10-04-0300.db.gz
```

An encrypted file taken straight from the storage (`.db.gz.enc`) is decrypted first with
[`easy-cms backup:decrypt`](./cli#backup-decrypt), which uses the key from the config:

```bash [pm]
npx easy-cms backup:decrypt my-site-2026-10-04-0300.db.gz.enc
```

- **SQLite:** stop the server, replace `cms.db` with the unpacked file (delete `cms.db-wal` and
  `cms.db-shm` if they exist), start the server.
- **Postgres:** copy the file into an empty database with `easy-cms copy`, as in
  [moving from SQLite to Postgres](./recipes/sqlite-to-postgres#with-content-to-keep): a config
  whose `db` is `sqlite({ url: 'file:./my-site-2026-10-04-0300.db' })` is the source.

## SQLite

The database runs in WAL mode, so copying `cms.db` while the server runs can give a broken copy.
Use `easy-cms backup` instead: it reads your config and writes a consistent copy while the CMS
keeps running.

```bash [pm]
npx easy-cms backup backups/cms-$(date +%F).db
```

The `sqlite3` command does the same: `sqlite3 cms.db ".backup 'backups/cms.db'"`.

**Restore:** stop the server, replace `cms.db` with the backup and delete `cms.db-wal` and
`cms.db-shm` if they exist, then start the server.

## Postgres

```bash
pg_dump --format=custom --file=cms-$(date +%F).dump "$DATABASE_URL"
```

If the database is shared with other apps, limit the dump to Easy CMS's tables with their prefix
(`tablePrefix`, default `ecms_`): `pg_dump -t 'ecms_*' …`. Managed Postgres (Neon, Supabase, RDS…)
usually has point-in-time recovery; turn it on as well.

**Restore:** stop the server, then

```bash
pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" cms-2026-10-01.dump
```

## After a restore

The backup includes the migrations table, so the database is at the schema of the day it was
taken. Start the version of your app that matches it, or deploy the current one and run
`easy-cms migrate` to apply the migrations made since. A production server refuses to start when
they don't match, so a mismatch shows up at once rather than as broken data.

Settings → Backups lists the backups the database knew of when the copy was made: the one you
restored shows as done (without its size), and later ones aren't listed, though their files are
still where they were kept.

**Test a restore** now and then: restore into a scratch database, start the app against it and
open the admin. A backup that has never been restored is a guess.

## Upgrading Easy CMS

All `@easy-cms/*` packages, `easy-cms` and `create-easy-cms` share one version number: upgrade
them together.

1. Read what changed in between: [Upgrading](./upgrading) (from 0.x to 1.0, and release by
   release), or the changelog (`packages/core/CHANGELOG.md` on GitHub).
2. Upgrade every package to the same version:
   ```bash [pm]
   npm install @easy-cms/core@latest @easy-cms/nuxt@latest @easy-cms/db-sqlite@latest easy-cms@latest
   ```
3. Run `npx easy-cms migrate:create upgrade`. A release sometimes adds internal tables
   (0.7 added `webhook-deliveries`); if it does, you get a migration to review and commit, and
   without it production refuses to start.
4. Try it against a copy of production data (a restored backup) before deploying.
5. Deploy as usual: back up, `easy-cms migrate`, start the new version.

**Rolling back:** migrations only go forward. To go back to the previous version, restore the
backup taken before the deploy and deploy the previous version of your app.

## Versions and support {#versioning}

What each version number promises, what it covers, how old names are retired and how long
releases get security fixes: see [Versions and deprecations](./versioning).

## Next steps

- [CLI](./cli): the backup command.
- [Security](./security): keep backups safe too.
