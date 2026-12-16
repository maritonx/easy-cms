---
"@easy-cms/drizzle": minor
---

Deep pages by number read less (a deferred join): `find` with `page` picks the page's ids first and then reads only those rows whole, and the index on `created_at` holds `id` too (and `status` in a collection with drafts). In the default order (`-createdAt`) the rows before the page are then skipped in the index alone: at 1,000,000 posts on a laptop, a random page among 80,000 went from p95 about 1 s to 140–280 ms. Other orders read the same as before. The index changes the schema: run `easy-cms migrate:create` after upgrading. On Postgres the new index is only read alone while VACUUM keeps up with the table's changes; under many saves it reads more of the table again.
