# @easy-cms/plugin-analytics

## 1.74.2

### Patch Changes

- @easy-cms/core@1.74.2

## 1.74.1

### Patch Changes

- Updated dependencies [63a3e36]
  - @easy-cms/core@1.74.1

## 1.74.0

### Patch Changes

- Updated dependencies [0d78f3b]
  - @easy-cms/core@1.74.0

## 1.73.1

### Patch Changes

- @easy-cms/core@1.73.1

## 1.73.0

### Patch Changes

- Updated dependencies [06f9f10]
  - @easy-cms/core@1.73.0

## 1.72.0

### Patch Changes

- @easy-cms/core@1.72.0

## 1.71.0

### Patch Changes

- Updated dependencies [bab7ffa]
- Updated dependencies [07409fa]
- Updated dependencies [3b885c1]
- Updated dependencies [bac129f]
- Updated dependencies [7aef463]
- Updated dependencies [b64e465]
  - @easy-cms/core@1.71.0

## 1.70.0

### Patch Changes

- @easy-cms/core@1.70.0

## 1.69.1

### Patch Changes

- Updated dependencies [e88a888]
- Updated dependencies [3848bde]
  - @easy-cms/core@1.69.1

## 1.69.0

### Minor Changes

- a5e039c: Safer connections (#170):
  
  - `integrationHosts` lists the private network hosts that addresses typed on the Integrations page may use, e.g. `['localhost']` for Ollama. New projects start with `[]`; without the option they keep working, with a warning in production, and only admins may enter them. `cms.outgoing.fetch` checks addresses in your own integrations.
  - Sign-in with OpenID Connect checks the ID token's signature, and reads groups from a claim that is an object.
  - `smtp()` needs STARTTLS for a server elsewhere on any port, not only 587. **If your server has no TLS, set `requireTLS: false`.**
  - `postgres({ ssl })`, and a warning in production when the database is on another network without encryption or a checked certificate.
  - A warning when requests come through a proxy that isn't trusted. `EASY_CMS_TRUST_PROXY` does what `--trust-proxy` does; `false` turns it off in the Docker image.
  - The shop limits guests' checkouts per IP and orders waiting for a manual payment per customer (`checkout.rateLimit`, `checkout.maxUnpaidOrders`); consent records are limited per IP.
  - The sitemap and `llms.txt` are kept for a minute, and read again after a change.

### Patch Changes

- Updated dependencies [677416a]
- Updated dependencies [a5e039c]
  - @easy-cms/core@1.69.0

## 1.68.0

### Patch Changes

- Updated dependencies [f09e747]
- Updated dependencies [179e9b1]
- Updated dependencies [da3c8a6]
- Updated dependencies [0217035]
  - @easy-cms/core@1.68.0

## 1.67.0

### Minor Changes

- 3e2150e: `postgres({ schema: 'easy_cms' })` keeps every table in a Postgres schema of its own: queries name it, whatever the role's `search_path`. Migration files don't, so the ones you have stay as they are. `easy-cms migrate:schema` moves an existing install's tables there in one transaction; the Database isolation guide shows how to do it with the site up. In your own `cms.sql`, name the schema: `easy_cms.ecms_posts`.

### Patch Changes

- Updated dependencies [ff6de1a]
- Updated dependencies [3e2150e]
- Updated dependencies [ac292dc]
- Updated dependencies [21410a9]
  - @easy-cms/core@1.67.0

## 1.66.0

### Patch Changes

- @easy-cms/core@1.66.0

## 1.65.0

### Patch Changes

- Updated dependencies [1d69280]
- Updated dependencies [969e38c]
  - @easy-cms/core@1.65.0

## 1.64.4

### Patch Changes

- Updated dependencies [3cb572f]
  - @easy-cms/core@1.64.4

## 1.64.3

### Patch Changes

- Updated dependencies [e621695]
  - @easy-cms/core@1.64.3

## 1.64.2

### Patch Changes

- Updated dependencies [85975ee]
  - @easy-cms/core@1.64.2

## 1.64.1

### Patch Changes

- Updated dependencies [c362add]
  - @easy-cms/core@1.64.1

## 1.64.0

### Minor Changes

- 1301621: `easy-cms analytics:import`: views another tool counted before (Umami, Plausible, GA…), from a CSV of
  daily numbers per document (`collection,slug|doc,locale,day,views,uniques`), from a file or the standard
  input. Every line is checked before anything is written; each line sets its day, and the document's total
  and `views` field follow. Running the same file again changes nothing; a day that has other numbers
  already is kept unless `--overwrite`. `--dry-run` shows what would change.

### Patch Changes

- @easy-cms/core@1.64.0

## 1.63.0

### Minor Changes

- 0397145: An Analytics page in the admin for views (ADR-0080): **Analytics → Views** at `<admin>/p/analytics`.
  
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
- 6c1fe52: Audience (ADR-0081): pages that aren't content (the home page, a category, search…) are counted too. `analytics.js` watches the page's address and sends a beacon for a page with no document, with its language but not its address; the Audience page gets **Whole site / Content only** and "Other pages" in its content filter. `views.audience: 'content'` counts content only, as before.
- 08d36b0: Audience (ADR-0081): a new **Analytics → Audience** page shows where readers come from (referrer host, known sites by name, or `utm_source`, counted on entering the site) and their device, country, browser and OS, as daily totals: nothing per visitor. `analytics.js` sends the entry's source with the page's first view. The country is read from the CDN's header (`views.countryHeader`) only when the visitor's IP is known. On by default; `views.audience: false` turns it off. The counts get a table: run `easy-cms migrate:create` and `easy-cms migrate`.
- d2fe9f7: Reading time (ADR-0080): `analytics.js` measures the seconds a document is read (shown, and its reader active within `views.idleSeconds`, at most `views.maxSeconds` an opening) and sends them to `POST /analytics/time`. The admin shows the average on the Analytics page (a card, a sortable column), in the CSV and in the edit page's panel. The counts get two columns: run `easy-cms migrate:create` and `easy-cms migrate`.
- `views.timeZone` says where a day starts for views (ADR-0079), e.g. `Asia/Bangkok`; default UTC.
  It cuts the daily counts, the admin's days and the change of the visitor hash's salt; a name that
  isn't a time zone fails when the config loads. Set it before the first views: days already counted
  keep their start.

### Patch Changes

- @easy-cms/core@1.63.0

## 1.62.0

### Minor Changes

- 4071a47: Views of your content, counted by the CMS without cookies (ADR-0079, experimental).
  
  - Analytics: `analyticsPlugin({ views: { collections: ['posts'] } })` counts views and daily unique
    visitors of those collections' documents. No cookie and no IP address is kept (a hash with a salt
    thrown away each day), so it needs no consent. The same visitor within 30 minutes is one view;
    bots, automated browsers, drafts, the admin's preview and people signed in to the admin aren't
    counted; 60 views a minute per IP at most.
  - Each counted collection gets a read-only `views` field (a list column, and the views with a
    30-day chart on the edit page), copied from the counts every ten minutes without a new version or
    `updatedAt`. The dashboard gets a Views panel.
  - `GET <api>/analytics/views?collection=posts&ids=…` gives the current numbers of documents a
    visitor may read; `publicMin` hides small ones. `formatViews()` writes `1.2K`.
  - Next.js: `<EasyView collection="posts" id={post.id} />` from `@easy-cms/next/analytics` names the
    document a page shows; elsewhere, `<span hidden data-easy-view="posts:42">`.
  - Run `easy-cms migrate:create` and `migrate` after turning it on: three hidden collections and the
    field.

### Patch Changes

- Updated dependencies [8fdef6c]
  - @easy-cms/core@1.62.0

## 1.61.6

### Patch Changes

- Updated dependencies [b208eee]
  - @easy-cms/core@1.61.6

## 1.61.5

### Patch Changes

- Updated dependencies [7fb7d80]
  - @easy-cms/core@1.61.5

## 1.61.4

### Patch Changes

- @easy-cms/core@1.61.4

## 1.61.3

### Patch Changes

- Updated dependencies [1d1ef04]
  - @easy-cms/core@1.61.3

## 1.61.2

### Patch Changes

- Updated dependencies [4f69d14]
- Updated dependencies [5fe845f]
  - @easy-cms/core@1.61.2

## 1.61.1

### Patch Changes

- Updated dependencies [45b5caa]
  - @easy-cms/core@1.61.1

## 1.61.0

### Patch Changes

- Updated dependencies [cf65a38]
- Updated dependencies [400e568]
- Updated dependencies [0f9addc]
- Updated dependencies [acc9009]
  - @easy-cms/core@1.61.0

## 1.60.0

### Patch Changes

- Updated dependencies [0ca34ff]
  - @easy-cms/core@1.60.0

## 1.59.0

### Patch Changes

- @easy-cms/core@1.59.0

## 1.58.0

### Patch Changes

- Updated dependencies [945a569]
- Updated dependencies [518d32a]
- Updated dependencies [f161481]
- Updated dependencies [f55572a]
- Updated dependencies [89ba51f]
- Updated dependencies [7b0073a]
- Updated dependencies [7c806cd]
- Updated dependencies [8bba1f1]
- Updated dependencies [6ce3a0f]
- Updated dependencies [8901930]
- Updated dependencies [7b0073a]
  - @easy-cms/core@1.58.0

## 1.57.3

### Patch Changes

- Updated dependencies [06f4723]
  - @easy-cms/core@1.57.3

## 1.57.2

### Patch Changes

- Updated dependencies [b78cf4e]
  - @easy-cms/core@1.57.2

## 1.57.1

### Patch Changes

- @easy-cms/core@1.57.1

## 1.57.0

### Patch Changes

- Updated dependencies [0d6260d]
  - @easy-cms/core@1.57.0

## 1.56.2

### Patch Changes

- @easy-cms/core@1.56.2

## 1.56.1

### Patch Changes

- Updated dependencies [f3562ba]
  - @easy-cms/core@1.56.1

## 1.56.0

### Patch Changes

- Updated dependencies [c4103eb]
  - @easy-cms/core@1.56.0

## 1.55.0

### Minor Changes

- 8f795b6: GA4 purchases from the server (ADR-0073, phase two). Connect Google Analytics 4 in Settings → Integrations, in the new Analytics category (Measurement ID and API secret, with a Test button), and the server sends `purchase` when a shop's order is paid and `refund` when it is refunded, through GA4's Measurement Protocol: once per order, in the currency's main unit, retried by the `analytics:ga4` job.
  
  - At checkout, the shop's client sends the Google Analytics client and session IDs from the `_ga` cookies, only with the customer's consent to analytics. They are kept on the order (`analytics`, read by staff only); without consent nothing is kept or sent.
  - With GA4 connected, the page no longer pushes its own `purchase`, so it isn't counted twice.
  - Schema: a new hidden `analytics-hits` collection (plugin-analytics) and an `analytics` field on orders (plugin-ecommerce). Create a migration with `easy-cms migrate:create` after upgrading.

### Patch Changes

- Updated dependencies [8f795b6]
  - @easy-cms/core@1.55.0

## 1.54.0

### Minor Changes

- 790e4f3: GA4 events in Tag Manager's `dataLayer` (ADR-0073), with no code on the site:
  
  - `generate_lead` (with `form_id`) when an `<easy-form>` is sent.
  - The shop's client pushes GA4 ecommerce events as the cart and checkout go: `add_to_cart` and `remove_from_cart` for every change to the cart, `begin_checkout`, and `purchase` once per order (the order number as `transaction_id`, also after a card payment's redirect), in the currency's main unit. `shop.viewItem(product)` sends `view_item`; `login` and `sign_up` are pushed too. `analytics: false` turns them off.
- 829084f: New experimental `@easy-cms/plugin-analytics`: Google Tag Manager on your pages, set up in Settings → Analytics & consent (ADR-0073).
  
  - One script, `<api>/analytics.js`: Consent Mode v2 defaults (everything denied until the visitor chooses), the consent banner, then Tag Manager. The Nuxt module adds it to every page when the plugin is installed; Next.js has `<EasyAnalytics />` from `@easy-cms/next/analytics`.
  - A consent banner in English and Thai: Accept all and Reject all side by side, Settings per category (analytics, marketing), remembered for 12 months, reopened from any `[data-easy-consent]` element. Turn it off to use your own consent tool with `gtag('consent', 'update', …)` or `easyConsent.set()`.
  - Consent records (random ID, choice, banner version, time; no IP address) as proof for PDPA and GDPR, deleted after the days you set.
  - Nothing loads in the admin's live preview or on `?preview=` pages.
  - `easyAnalytics.track(event, params)` pushes your own events to the `dataLayer`.

### Patch Changes

- @easy-cms/core@1.54.0
