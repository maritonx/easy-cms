---
"@easy-cms/drizzle": minor
---

In production the app can connect to Postgres as a role that only reads and writes data: starting up and `/readyz` read the migrations table and no longer run `CREATE TABLE IF NOT EXISTS`. Run `easy-cms migrate` as the role that owns the schema; run as another, it now says so. The Database isolation guide shows how to set up both roles.
