---
'@easy-cms/plugin-analytics': minor
---

Reading time (ADR-0080): `analytics.js` measures the seconds a document is read (shown, and its reader active within `views.idleSeconds`, at most `views.maxSeconds` an opening) and sends them to `POST /analytics/time`. The admin shows the average on the Analytics page (a card, a sortable column), in the CSV and in the edit page's panel. The counts get two columns: run `easy-cms migrate:create` and `easy-cms migrate`.
