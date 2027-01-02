---
'easy-cms': patch
---

Fixed: a `wrangler.jsonc` written by `easy-cms build --target workers` since 1 January 2027 didn't start in `wrangler dev` ("This Worker requires compatibility date …"). It took the day of the build as its `compatibility_date`, which can be newer than the runtime in Wrangler knows. It now takes a date Easy CMS was tested with. In a `wrangler.jsonc` you already have, set `"compatibility_date": "2026-12-01"`.
