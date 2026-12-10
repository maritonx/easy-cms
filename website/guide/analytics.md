# Analytics & consent

::: info What you'll learn
Add Google Tag Manager to your site from the admin, ask visitors for consent the way PDPA and
GDPR expect (Consent Mode v2), keep proof of their choice, and count views of your content
without cookies.

**Before this page:** [Plugins](./plugins).
:::

::: warning Experimental
This plugin is experimental. It has the same version number as the rest of Easy CMS, but its
options, endpoints and data may still change in a minor release, after 1.0 too: it is not covered
by the [stability promise](./versioning#experimental). The changelog and the
[upgrade guide](./upgrading) say what changed.
:::

`@easy-cms/plugin-analytics` puts Google Tag Manager on your pages with one script, set up in
**Settings → Analytics & consent**. Marketing can change the container or the banner's text
without a deploy, and tags only fire once visitors agree.

```bash [pm]
npm install @easy-cms/plugin-analytics
```

```ts
import { defineConfig } from '@easy-cms/core'
import { analyticsPlugin } from '@easy-cms/plugin-analytics'

export default defineConfig({
  // …
  plugins: [analyticsPlugin({ defaults: { gtm: process.env.GTM_ID } })],
})
```

`defaults.gtm` is used until an admin saves the settings; leave it out to set the container in the
admin only.

## Add the script to your pages {#the-script}

Everything runs from one script the API serves, `<api>/analytics.js`. It sets the consent
defaults, shows the banner, loads Tag Manager and defines `easyConsent` and `easyAnalytics`.

::: code-group

```ts [Nuxt]
// Nothing to do: the module adds the script to every page when the plugin is installed.
```

```tsx [Next.js: app/layout.tsx]
import { EasyAnalytics } from '@easy-cms/next/analytics'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <EasyAnalytics />
      </body>
    </html>
  )
}
```

```html [Any other site]
<script src="https://cms.example.com/api/cms/analytics.js" async></script>
```

:::

Changes in the admin reach pages within a minute (the script is cached for 60 seconds).

**Never in the admin or previews.** In the admin's live preview, and on pages opened with
`?preview=`, the script loads nothing: editors' visits never show up in your reports.

## Settings {#settings}

**Settings → Analytics & consent** holds:

| Setting | |
|---|---|
| Google Tag Manager container | `GTM-XXXXXXX`. Empty: no Tag Manager; the banner and `dataLayer` still work |
| Show the consent banner | Off when you use your own consent tool (see below) |
| Banner title, text | Empty: the built-in text, in English or Thai to match the page |
| Privacy policy page | Linked from the banner, e.g. `/privacy` |
| Ask for consent | Everywhere (recommended), or only in the EU/EEA, UK, Switzerland and Thailand |
| Keep consent records, for (days) | See [Consent records](#consent-records). Default on, 730 days |

With [localization](./localization), the title, text and privacy page have a value per language.
With [multi-tenant](./multi-tenant), list `analytics` in the plugin's `globals` and
`consent-records` in its `collections`: each site has its own container, banner and records.

## Consent {#consent}

The script uses Google's [Consent Mode v2](https://developers.google.com/tag-platform/security/guides/consent):
everything is **denied** until the visitor chooses, so Google tags send no cookies before then.

| In the banner | Consent Mode |
|---|---|
| Necessary (always on) | none: remembering the choice |
| Analytics | `analytics_storage` |
| Marketing | `ad_storage`, `ad_user_data`, `ad_personalization` |

The banner has **Accept all** and **Reject all** side by side, of the same weight, and **Settings**
to choose per category. The choice is kept for 12 months in a first-party cookie, `easy_consent`.
Changing the banner's title, text or privacy page asks everyone again.

Let visitors change their mind with any element marked `data-easy-consent`, e.g. in the footer:

```html
<a href="#" data-easy-consent>Cookie settings</a>
```

The banner takes your colors from CSS variables: `--easy-consent-accent`, `--easy-consent-bg` and
`--easy-consent-fg`.

### Your own consent tool {#own-consent-tool}

Using Cookiebot, OneTrust or your own banner? Turn **Show the consent banner** off. The defaults
stay denied, and your tool grants consent with `gtag('consent', 'update', …)`, which most do
already, or with:

```js
window.easyConsent.set({ analytics: true, marketing: false })
window.easyConsent.get() // { analytics: true, marketing: false }, or null before a choice
```

## Consent records {#consent-records}

PDPA and GDPR ask you to show that a visitor agreed. Each choice is kept in **Consent records**:
a random ID (the one in the visitor's cookie), the categories, the banner's version and the time.
No IP address and nothing that names the person. Admins can read them; nobody can edit them. They
are deleted after the days set in the settings.

## Events {#events}

Easy CMS pushes events to Tag Manager's `dataLayer` with
[GA4's names](https://developers.google.com/analytics/devguides/collection/ga4/reference/events),
so a GA4 tag in Tag Manager picks them up with no code on your site. Consent Mode decides what the
tags then send.

| Event | When | Data |
|---|---|---|
| `generate_lead` | An [`<easy-form>`](./forms) is sent | `form_id`: the form's slug |
| `login`, `sign_up` | A customer signs in or signs up with the [shop's client](./ecommerce) | `method: 'email'` |
| `view_item` | `shop.viewItem(product)` on a product page | `ecommerce`: the product, its price |
| `add_to_cart`, `remove_from_cart` | The cart changes: add, quantity up or down, remove, clear | `ecommerce`: what changed |
| `begin_checkout` | `shop.checkout()` | `ecommerce`: the cart |
| `purchase` | An order is placed (`checkout()` for a bank transfer, `confirm()` after a card); not with [GA4 from the server](#server-purchases) | `ecommerce`: `transaction_id` (the order number), the cart |
| `easy_consent` | A visitor chooses in the banner | `consent: { analytics, marketing }` |

Shop events carry `currency`, `value` and `items` (`item_id`, `item_name`, `item_variant`, `price`,
`quantity`) in the currency's main unit (baht, not satang). `purchase` is sent once per order,
also when a card payment comes back from the bank. Turn the shop's events off with
`createShopClient({ analytics: false })` (or the same option on `ShopProvider` and `provideShop`).

Push your own, e.g. a search or a sign-up on your own form:

```js
window.easyAnalytics.track('search', { search_term: query })
window.easyAnalytics.track('sign_up', { method: 'email' })
```

## Purchases from the server {#server-purchases}

The page reports a purchase when the order is placed, before a bank transfer is paid, and only if
Tag Manager loads. Connect **Google Analytics 4** in Settings → Integrations (Analytics) to have the
server send it instead, through GA4's
[Measurement Protocol](https://developers.google.com/analytics/devguides/collection/protocol/ga4),
when the money arrives:

| Integration field | Where |
|---|---|
| Measurement ID | Google Analytics → Admin → Data streams → your web stream (`G-…`) |
| API secret | The same stream → Measurement Protocol API secrets → Create |

**Test** checks both with GA4's validation server. Or set `GA4_MEASUREMENT_ID` and
`GA4_API_SECRET`.

Then:

- At checkout, the shop's client sends the Google Analytics IDs from the `_ga` cookies (client and
  session), with the customer's consent. They are kept on the order, read by staff only, and only
  when the customer agreed to **Analytics**; otherwise nothing is kept and nothing is sent.
- When the order is paid (`order.paid`: a card payment confirmed, a transfer marked received),
  the server sends `purchase`; when it is refunded, `refund`. Once per order, with the order number
  as `transaction_id`, in the currency's main unit. `ad_user_data` and `ad_personalization` follow
  the customer's **Marketing** choice.
- The page stops pushing its own `purchase`, so it isn't counted twice. The cart and checkout
  events stay.
- A hit Google doesn't take (a network error, a 5xx) is tried again after 1, 5 and 30 minutes
  by the `analytics:ga4` job; after that the integration shows the error.

## Views {#views}

Count how often each document is read, show it on the page and in the admin. The CMS counts by
itself: no cookie and nothing that names a visitor is kept, so it needs no consent and works
whether or not a visitor accepts the banner.

```ts
analyticsPlugin({
  views: { collections: ['posts'] },
  // Only views? Turn the banner off: without a container it has nothing to ask about.
  defaults: { banner: false },
})
```

Each collection you name gets a read-only `views` field: a column in the admin's list, and in the
edit page's side column the document's views with a chart of the last 30 days. The dashboard gets
a **Views** panel with the week's views and the most read documents, and the menu an **Analytics**
group with the [Views page](#views-page). Run `easy-cms migrate:create` and `easy-cms migrate`: the
plugin adds three hidden collections and the field.

Then say which document a page shows. With `<EasyAnalytics />` in the root layout, in Next.js:

```tsx
import { EasyView } from '@easy-cms/next/analytics'

export default async function Post({ params }) {
  const post = await getPost(params.slug)
  return (
    <article>
      {/* … */}
      <EasyView collection="posts" id={post.id} />
    </article>
  )
}
```

Anywhere else (Nuxt, a static site) put the same element in the page:

```html
<span hidden data-easy-view="posts:42" data-easy-view-locale="th"></span>
```

`analytics.js` sends one beacon for it, and another when a client-side navigation shows another
document.

What counts as a view:

- **A view:** a visitor opens the document. The same visitor opening it again within 30 minutes
  is still one view.
- **Daily unique visitors:** a hash of the IP address and browser with a random salt that is
  thrown away at the end of each day (in `timeZone`, UTC by default). So a visitor is known within one day only: over a week,
  the admin shows the sum of each day's visitors, and someone who comes back on another day counts
  again.
- **Not counted:** visitors who can't read the document (a draft), browsers that say they are
  automated or bots, people signed in to the admin on the same site, the admin's preview, and more
  than 60 views a minute from one IP address (`rateLimit`).
- **Behind a proxy**, set `trustProxy` ([Security](./security)) so the server sees the visitor's IP.
  Without it, views are still counted, but not unique visitors, and the admin says so.
- **With [localization](./localization)**, pass the page's locale (`locale` / `data-easy-view-locale`):
  the admin shows the views per language, the total counts them all.

### Show the number on the page {#views-on-the-page}

The `views` field is copied from the counts every ten minutes, so pages that read the document get
it with the rest:

```tsx
import { formatViews } from '@easy-cms/plugin-analytics'

<span>{formatViews(post.views, 'en')} views</span> // 1.2K views
```

The field changes without a new version or `updatedAt`, and a cached page shows it as it was when
the page was cached. For the current number, or for a static site, ask the API (at most 100
documents, cached for a minute):

```
GET /api/cms/analytics/views?collection=posts&ids=42,43
→ { "views": { "42": 1234, "43": null } }
```

It answers only for documents a visitor may read. With `publicMin`, a smaller number is `null`, so
a new post doesn't show "3 views".

| `views` option | Default | |
|---|---|---|
| `collections` | required | The collections whose documents are counted |
| `publicMin` | `0` | Below this, `GET /analytics/views` answers `null` |
| `roles` | every admin user | Roles that see the numbers in the admin |
| `rateLimit` | `{ max: 60, window: 60 }` | Views per IP address per `window` seconds; `false`: none |
| `timeZone` | `UTC` | Where days start, e.g. `Asia/Bangkok`: the admin's days and the salt's |
| `idleSeconds` | `30` | Reading time: without a scroll, mouse move, key or touch for this long, the reader isn't reading |
| `maxSeconds` | `1800` | Reading time counted of one opening, at most |
| `audience` | `true` | The [Audience page](#audience-page), for the whole site; `'content'`: content only; `false`: off |
| `countryHeader` | the platform's | Request headers with the visitor's country, e.g. `cf-ipcountry` |

Set `timeZone` before the first views. Days already counted keep their old start, so after a change
the days around it are cut at different hours.

### Reading time {#reading-time}

`analytics.js` also measures how long a document is read: the seconds its page is shown and the
reader scrolls, moves the mouse, types or touches within `idleSeconds`, at most `maxSeconds` an
opening. It sends them as the page is hidden or left, when another document is shown, and every two
minutes. Like views it keeps nothing on the visitor's device and needs no consent, and it skips the
same visitors views skip.

The admin shows the **average reading time**: on the [Views page](#views-page), in the CSV and in
the edit page's panel. It is the time read divided by the openings that sent any; under a second is
left out. A beacon adds at most two minutes, and no more than the time since that reader's last one.

Updating from a version without it? Run `easy-cms migrate:create` and `easy-cms migrate`: the counts
get two columns.

### The Views page {#views-page}

**Analytics → Views** in the admin (`<admin>/p/analytics`) shows the whole site:

- The views, unique visitors, documents viewed and average [reading time](#reading-time) in the last
  7, 30 or 90 days, between two dates, or since the first view, each compared with the same number
  of days before.
- A chart of views and unique visitors per day (per week past 120 days), with the days before as a
  dashed line.
- Every document viewed in the range, 50 to a page, sortable, with its views per language, its
  average reading time and a small trend line. A deleted document keeps its views and shows its ID.
- Filters for collection and language, and **Export CSV**: one line per document, or one per
  document, day and language for a spreadsheet.

The range and filters are in the page's address, so a link opens the same view. The same numbers
come from `GET <api>/analytics/views/report.json` and `GET <api>/analytics/views/export.csv`, for the
roles in `roles`. The sums are made by the database (SQLite or Postgres); a database adapter without
raw SQL is read row by row instead.

### The Audience page {#audience-page}

**Analytics → Audience** (`<admin>/p/audience`) shows where readers come from and what they read
on, in five cards, for the same ranges, collections and languages as the Views page:

- **Sources**: the site, search engine or app a visitor came from (Google, Facebook, LINE…, or the
  host name), or the link's `utm_source`; "direct" without either. Counted on entering the site:
  the page's first view, unless the visitor came from another page of the site. Hosts with fewer
  than 3 visits are added up as "Other sites", so referrer spam stays out of sight; the CSV has
  them all.
- **Devices**, **countries**, **browsers** (in-app LINE and Facebook apart) and **operating
  systems**, for every counted view.

Each card shows the largest 8 and the rest in one line, in **people** (readers once a day per
collection and language) or **views**. Nothing is kept per visitor: the user agent is made into
device, browser and OS as a view arrives, the referrer arrives as a host name only, and each card
is a total per day, so they can't be combined ("Android readers from Thailand"). The numbers start
with the update: there are none from before.

**Other pages** (the home page, a category, search…) are counted too, unless `audience` is
`'content'`: `analytics.js` watches the page's address, and a page with no document a second after
it loads, or after a client-side navigation, sends a beacon with its language but not its address.
Their readers and entries are under "Other pages" in the content filter, and **Whole site / Content
only** switches them in and out. As the page isn't known, each opening counts as a view; they have
no reading time and aren't on the Views page. Busy sites that would rather not write on every page
set `audience: 'content'`.

The country comes from your CDN or host's header (`x-vercel-ip-country` on Vercel, else
`cf-ipcountry` or `cloudfront-viewer-country`; set `countryHeader` for another), and only when the
visitor's IP is known, as with `trustProxy`: otherwise anyone could send it. Without it the page
says so and shows "Unknown".

The same numbers come from `GET <api>/analytics/audience/report.json` and
`GET <api>/analytics/audience/export.csv` (`dimension,value,uniques,views`). Updating from a version
without it? Run `easy-cms migrate:create` and `easy-cms migrate`: the counts get a table.

### Import views from before {#views-import}

Counted views start the day you add `views`. Views another tool counted before (Umami, Plausible,
GA…) can be added with `easy-cms analytics:import`, from a CSV of daily numbers per document:

```csv
collection,slug,locale,day,views,uniques
posts,hello-world,,2026-11-02,41,35
posts,hello-world,,2026-11-03,18,16
```

- `collection`: one of `views.collections`.
- `slug` or `doc`: the document's slug, or its id. With slugs, the CSV can be made without the
  database: from the paths of the other tool's report.
- `locale`: one of the site's locales; empty on a site without them.
- `day`: `YYYY-MM-DD`, in `views.timeZone`. Not after today.
- `views`, and `uniques` (optional, at most `views`): the day's numbers.

```bash
npx easy-cms analytics:import views.csv --dry-run
npx easy-cms analytics:import views.csv
```

Without a file it reads the standard input, e.g. `docker compose exec -T web npx easy-cms
analytics:import < views.csv`. Every line is checked first: with a problem (an unknown slug, a
date that isn't one), each is listed with its line and nothing is imported. `--dry-run` lists what
each line would do and writes nothing.

Each line **sets** its day, and the document's all-time total and `views` field follow at once.
Running the same file again changes nothing. A day that has other numbers already (counted by
Easy CMS, or imported before) is kept and reported, unless `--overwrite`: so import days before
the first day Easy CMS counted, and the two never add up twice. Imported days have no reading time
and no audience: the Views page's average reading time comes from the days that have it.

Numbers from another tool aren't counted the same way: script blockers often stop third-party
tools, which may count admin users and reloads too. The imported days are added up with the
counted ones, as one number.

## Content Security Policy {#csp}

If your site sends a Content Security Policy, allow Tag Manager, and anything your tags load:

```
script-src 'self' https://www.googletagmanager.com;
```

## Next steps

- [SEO](./seo): meta tags, sitemaps and structured data for the same pages
- [Forms](./forms): forms in the admin, with spam protection
