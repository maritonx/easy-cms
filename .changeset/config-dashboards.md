---
'@easy-cms/core': minor
'@easy-cms/admin': minor
'@easy-cms/drizzle': minor
---

Dashboards made in the config (ADR-0078, #527). `admin.dashboard` takes stat widgets (`{ type: 'stat', label, collection, where?, sum?, avg? }`: a count, or a sum or average computed by the database) and list widgets (`{ type: 'list', label, collection, where?, sort?, limit?, fields? }`), within each user's read access, with `$me`/`$today` in `where`; a click opens the list filtered alike. The built-in panels go by name (`attention`, `collections`, `drafts`, `recent`, `scheduled`, `system`): name any and the list is the whole page, in order; widgets alone come after the page as before, so existing configs look the same. Every entry takes `roles`. `admin.home` (a path, or a function of the user) opens the admin elsewhere after login; the menu's Home still opens the dashboard. New `cms.aggregate(collection, { sum | avg, where })` and an optional `aggregate` method for database adapters (the Drizzle adapters have it). The admin schema's `dashboard` is now `{ items, layout }`.
