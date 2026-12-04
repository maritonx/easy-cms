---
"@easy-cms/nuxt": patch
"@easy-cms/db-sqlite": patch
"@easy-cms/core": patch
---

Running an `easy-cms` command (`admin:create`, `seed`, `migrate`) while `nuxt dev` runs no longer loses the dev server's writes. With the SQLite file in the project root (`file:./cms.db`), the command deleted `cms.db-wal` and `cms.db-shm` when it exited, the dev server went on writing to the deleted files, and soon its routes failed with "Failed query". The cause was in `nuxi dev`: whenever a file in the project root changes, it reads the file to see whether its contents changed. Closing that file drops every SQLite lock the dev server's process holds on it, so the command took itself for the last connection and cleaned up the WAL. In development the module now makes those reads of the database files fail, and `nuxi dev` compares their modification times instead. The SQLite adapter lists the files it keeps locked (`lockedFiles`, a new optional member of `DatabaseAdapter`).
