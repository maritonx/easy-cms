---
'@easy-cms/plugin-analytics': minor
---

An Analytics page in the admin for views (ADR-0080): **Analytics → Views** at `<admin>/p/analytics`.

- The views, daily unique visitors and documents viewed over 7, 30 or 90 days, two dates or all
  time, each against the same number of days before; a chart per day (per week past 120 days).
- Every document viewed, 50 to a page, sortable by views, visitors, title or change, with its
  views per language and a trend line; filters for collection and language. The range and filters
  are in the page's address.
- Export CSV: a line per document, or per document, day and language.
- `GET <api>/analytics/views/report.json` and `GET <api>/analytics/views/export.csv`, for the
  `views.roles`. The dashboard's Views panel links to the page.
- The sums, the dashboard panel's and the edit page's included, are now made by the database with
  `GROUP BY` (SQLite and Postgres), not by reading every row.
