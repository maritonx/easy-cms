---
"@easy-cms/drizzle": minor
---

Deep pages by number read less (a deferred join): `find` with `page` picks the page's ids first and then reads only those rows whole, and the index on `created_at` holds `id` too (and `status` in a collection with drafts). In the default order (`-createdAt`) the rows before the page are then skipped in the index alone: at 1,000,000 posts on the Perf runner, a random page among 80,000 went from p95 4.7–5.0 s to 1.2–1.3 s, and under 200 editors, going to a page in the admin from 1.4–1.8 s to 350–400 ms. Other orders read the same as before. The index changes the schema: run `easy-cms migrate:create` after upgrading. On Postgres the new index is only read alone while VACUUM keeps up with the table's changes; under many saves it reads more of the table again.
