---
"@easy-cms/core": patch
"@easy-cms/drizzle": patch
---

Scheduled backups run on a long-running server again when nothing else in the config is scheduled. `createEasyCMS` started the scheduler only for scheduled publishing, webhooks, email, `jobs`, the outbox and realtime, so a site whose only scheduled work was `backups: { frequency: 'daily' }` never made its backups until `easy-cms jobs:run` or `<api>/jobs/run` ran. The scheduler now starts whenever the database can make backups (SQLite, or another database with `backups.sqlite`): an admin can set the schedule in Settings → Backups without a `backups` in the config, and the same runs finish backups a stopped process left, mark interrupted ones failed and send failed copies to destinations again.

A restored backup no longer shows itself as running. The copy was made while the backup's own record said "running", so after a restore the Backups page showed it running and "Back up now" answered 409 "A backup is already running" until a jobs run marked it failed 30 minutes later. The copy now holds that record as done, with its file name and places (its size isn't known until the copy is compressed). `Database.backup()` takes an optional `{ replace }`, the record to write differently in the copy; the SQLite adapter writes it into the file it copied to, and a copy made through `backups.sqlite` (Postgres, Turso) gets it before it is written out.
