# @easy-cms/plugin-analytics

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
