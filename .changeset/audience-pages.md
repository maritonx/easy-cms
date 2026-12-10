---
'@easy-cms/plugin-analytics': minor
---

Audience (ADR-0081): pages that aren't content (the home page, a category, search…) are counted too. `analytics.js` watches the page's address and sends a beacon for a page with no document, with its language but not its address; the Audience page gets **Whole site / Content only** and "Other pages" in its content filter. `views.audience: 'content'` counts content only, as before.
