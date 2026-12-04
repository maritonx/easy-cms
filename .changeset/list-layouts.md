---
'@easy-cms/core': minor
'@easy-cms/admin': minor
---

Ways of showing a list of your own (#387): `admin.list.layouts` adds buttons beside List, Calendar and Board, and a component from `admin.modules` draws the documents in place of the table (`?show=<name>`). It gets `docs`, `total`, `page`, `totalPages`, `query`, `selection` and `loading`, and sends `query`, `select`, `open` and `navigate`. `admin.list.table: false` leaves the table out, and saved views remember the layout (`show` in `admin.views`).
