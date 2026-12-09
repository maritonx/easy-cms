---
'@easy-cms/db-postgres': patch
---

The `writeConnections` get their own `application_name`: `applicationName` with `-write` (`easy-cms-write` by default), so `pg_stat_activity` tells them from the read pool. A filter on `application_name = 'easy-cms'` now sees the read pool only.
