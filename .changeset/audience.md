---
'@easy-cms/plugin-analytics': minor
---

Audience (ADR-0081): a new **Analytics → Audience** page shows where readers come from (referrer host, known sites by name, or `utm_source`, counted on entering the site) and their device, country, browser and OS, as daily totals: nothing per visitor. `analytics.js` sends the entry's source with the page's first view. The country is read from the CDN's header (`views.countryHeader`) only when the visitor's IP is known. On by default; `views.audience: false` turns it off. The counts get a table: run `easy-cms migrate:create` and `easy-cms migrate`.
