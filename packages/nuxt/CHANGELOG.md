# @easy-cms/nuxt

## 1.74.2

### Patch Changes

- @easy-cms/admin@1.74.2
  - @easy-cms/core@1.74.2

## 1.74.1

### Patch Changes

- Updated dependencies [63a3e36]
  - @easy-cms/core@1.74.1
  - @easy-cms/admin@1.74.1

## 1.74.0

### Patch Changes

- Updated dependencies [0d78f3b]
  - @easy-cms/core@1.74.0
  - @easy-cms/admin@1.74.0

## 1.73.1

### Patch Changes

- @easy-cms/admin@1.73.1
  - @easy-cms/core@1.73.1

## 1.73.0

### Patch Changes

- Updated dependencies [06f9f10]
  - @easy-cms/core@1.73.0
  - @easy-cms/admin@1.73.0

## 1.72.0

### Patch Changes

- @easy-cms/admin@1.72.0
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
  - @easy-cms/admin@1.71.0

## 1.70.0

### Minor Changes

- 8fbb6d4: Your pages now say they run Easy CMS, so tools that detect a site's software can recognize it. Next.js sites wrapped in `withEasyCMS()` send `X-Generator: Easy CMS`, and Nuxt sites have `<meta name="generator" content="Easy CMS">`. Neither says the version.
  
  It is on by default, for existing sites too. To turn it off: `withEasyCMS(nextConfig, { generator: false })` in Next.js, or `easyCms: { generator: false }` in `nuxt.config.ts`.

### Patch Changes

- @easy-cms/admin@1.70.0
  - @easy-cms/core@1.70.0

## 1.69.1

### Patch Changes

- Updated dependencies [e88a888]
- Updated dependencies [3848bde]
  - @easy-cms/core@1.69.1
  - @easy-cms/admin@1.69.1

## 1.69.0

### Patch Changes

- Updated dependencies [677416a]
- Updated dependencies [a5e039c]
  - @easy-cms/core@1.69.0
  - @easy-cms/admin@1.69.0

## 1.68.0

### Patch Changes

- Updated dependencies [f09e747]
- Updated dependencies [179e9b1]
- Updated dependencies [da3c8a6]
- Updated dependencies [0217035]
  - @easy-cms/core@1.68.0
  - @easy-cms/admin@1.68.0

## 1.67.0

### Patch Changes

- Updated dependencies [ff6de1a]
- Updated dependencies [3e2150e]
- Updated dependencies [ac292dc]
- Updated dependencies [21410a9]
  - @easy-cms/core@1.67.0
  - @easy-cms/admin@1.67.0

## 1.66.0

### Patch Changes

- @easy-cms/admin@1.66.0
  - @easy-cms/core@1.66.0

## 1.65.0

### Patch Changes

- Updated dependencies [1d69280]
- Updated dependencies [969e38c]
- Updated dependencies [302c8bd]
- Updated dependencies [e32ff12]
  - @easy-cms/core@1.65.0
  - @easy-cms/admin@1.65.0

## 1.64.4

### Patch Changes

- Updated dependencies [3cb572f]
  - @easy-cms/core@1.64.4
  - @easy-cms/admin@1.64.4

## 1.64.3

### Patch Changes

- Updated dependencies [e621695]
  - @easy-cms/core@1.64.3
  - @easy-cms/admin@1.64.3

## 1.64.2

### Patch Changes

- Updated dependencies [85975ee]
  - @easy-cms/core@1.64.2
  - @easy-cms/admin@1.64.2

## 1.64.1

### Patch Changes

- Updated dependencies [c362add]
  - @easy-cms/core@1.64.1
  - @easy-cms/admin@1.64.1

## 1.64.0

### Patch Changes

- @easy-cms/admin@1.64.0
  - @easy-cms/core@1.64.0

## 1.63.0

### Patch Changes

- @easy-cms/admin@1.63.0
  - @easy-cms/core@1.63.0

## 1.62.0

### Patch Changes

- Updated dependencies [8fdef6c]
  - @easy-cms/core@1.62.0
  - @easy-cms/admin@1.62.0

## 1.61.6

### Patch Changes

- Updated dependencies [b208eee]
  - @easy-cms/core@1.61.6
  - @easy-cms/admin@1.61.6

## 1.61.5

### Patch Changes

- Updated dependencies [7fb7d80]
  - @easy-cms/core@1.61.5
  - @easy-cms/admin@1.61.5

## 1.61.4

### Patch Changes

- Updated dependencies [d95fe40]
  - @easy-cms/admin@1.61.4
  - @easy-cms/core@1.61.4

## 1.61.3

### Patch Changes

- Updated dependencies [1d1ef04]
  - @easy-cms/core@1.61.3
  - @easy-cms/admin@1.61.3

## 1.61.2

### Patch Changes

- 5fe845f: Running an `easy-cms` command (`admin:create`, `seed`, `migrate`) while `nuxt dev` runs no longer loses the dev server's writes. With the SQLite file in the project root (`file:./cms.db`), the command deleted `cms.db-wal` and `cms.db-shm` when it exited, the dev server went on writing to the deleted files, and soon its routes failed with "Failed query". The cause was in `nuxi dev`: whenever a file in the project root changes, it reads the file to see whether its contents changed. Closing that file drops every SQLite lock the dev server's process holds on it, so the command took itself for the last connection and cleaned up the WAL. In development the module now makes those reads of the database files fail, and `nuxi dev` compares their modification times instead. The SQLite adapter lists the files it keeps locked (`lockedFiles`, a new optional member of `DatabaseAdapter`).
- Updated dependencies [4f69d14]
- Updated dependencies [65e2450]
- Updated dependencies [5fe845f]
  - @easy-cms/core@1.61.2
  - @easy-cms/admin@1.61.2

## 1.61.1

### Patch Changes

- Updated dependencies [de5f771]
- Updated dependencies [45b5caa]
  - @easy-cms/admin@1.61.1
  - @easy-cms/core@1.61.1

## 1.61.0

### Patch Changes

- Updated dependencies [cf65a38]
- Updated dependencies [400e568]
- Updated dependencies [5e7a6eb]
- Updated dependencies [0f9addc]
- Updated dependencies [acc9009]
  - @easy-cms/core@1.61.0
  - @easy-cms/admin@1.61.0

## 1.60.0

### Minor Changes

- 0ca34ff: Admin theme (#389):
  - **Font:** `admin.brand.font: { family, stylesheet?, origins? }`. It comes before the admin's own fonts, so Thai is still drawn. The admin's CSP opens `style-src` and `font-src` only for the stylesheet's origin and `origins`; `https://fonts.gstatic.com` is added for a Google Fonts stylesheet.
  - **Favicon:** `admin.brand.favicon`, a path or an `https://` URL. Without one, the admin's icon is drawn in `brand.color` from the first paint.
  - **`admin.css`:** stylesheets loaded after the admin's own, on the login page too. Like `admin.modules`, they are files or package exports, served at `<api>/admin/ui/css/<n>.css` with an ETag, and given as code in Studio. Plugins' come first and the config's own last. Nuxt and Next.js builds trace them.
  - **The contract:** the admin's CSS variables (`--brand`, `--surface`, `--radius`, `--font`, `--font-base`…) and new `data-ecms` hooks (`app`, `topbar`, `sidebar`, `nav`, `main` with `data-ecms-view`, `page-header`, `edit-sidebar`, `auth`) change only with a changelog note. The brand's color and font are now set in a stylesheet before `admin.css` (not inline), so `admin.css` can change them.
  
  See the new Admin theme guide.

### Patch Changes

- Updated dependencies [0ca34ff]
  - @easy-cms/core@1.60.0
  - @easy-cms/admin@1.60.0

## 1.59.0

### Patch Changes

- 464476a: Production builds on Nuxt 4.7 start again with packages that have a `module-sync` export (such as graphql 17, used by `@easy-cms/plugin-graphql`). Nitro 2.14 traced only their `node` file, while Node loads the `module-sync` one, so the server could not start. The module now adds `module-sync` to Nitro's export conditions.
- @easy-cms/admin@1.59.0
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
  - @easy-cms/admin@1.58.0

## 1.57.3

### Patch Changes

- Updated dependencies [06f4723]
  - @easy-cms/core@1.57.3
  - @easy-cms/admin@1.57.3

## 1.57.2

### Patch Changes

- Updated dependencies [b78cf4e]
  - @easy-cms/core@1.57.2
  - @easy-cms/admin@1.57.2

## 1.57.1

### Patch Changes

- Updated dependencies [b9d3542]
  - @easy-cms/admin@1.57.1
  - @easy-cms/core@1.57.1

## 1.57.0

### Patch Changes

- Updated dependencies [fed759d]
- Updated dependencies [0d6260d]
  - @easy-cms/admin@1.57.0
  - @easy-cms/core@1.57.0

## 1.56.2

### Patch Changes

- cf0889d: Ready for the Nuxt modules list:
  
  - `@easy-cms/nuxt` and `@easy-cms/next` describe Easy CMS as the code-first CMS and app backend that runs inside your app (no longer "headless CMS").
  - When a Nuxt app has the module but no `easy-cms.config.ts` (as after `nuxi module add easy-cms`, which installs only the module), the warning lists the packages to install, a short config to start from and the `EASY_CMS_SECRET` to set.
- @easy-cms/admin@1.56.2
  - @easy-cms/core@1.56.2

## 1.56.1

### Patch Changes

- Updated dependencies [f3562ba]
  - @easy-cms/core@1.56.1
  - @easy-cms/admin@1.56.1

## 1.56.0

### Patch Changes

- Updated dependencies [c4103eb]
  - @easy-cms/core@1.56.0
  - @easy-cms/admin@1.56.0

## 1.55.0

### Patch Changes

- Updated dependencies [8f795b6]
  - @easy-cms/core@1.55.0
  - @easy-cms/admin@1.55.0

## 1.54.0

### Minor Changes

- 829084f: New experimental `@easy-cms/plugin-analytics`: Google Tag Manager on your pages, set up in Settings → Analytics & consent (ADR-0073).
  
  - One script, `<api>/analytics.js`: Consent Mode v2 defaults (everything denied until the visitor chooses), the consent banner, then Tag Manager. The Nuxt module adds it to every page when the plugin is installed; Next.js has `<EasyAnalytics />` from `@easy-cms/next/analytics`.
  - A consent banner in English and Thai: Accept all and Reject all side by side, Settings per category (analytics, marketing), remembered for 12 months, reopened from any `[data-easy-consent]` element. Turn it off to use your own consent tool with `gtag('consent', 'update', …)` or `easyConsent.set()`.
  - Consent records (random ID, choice, banner version, time; no IP address) as proof for PDPA and GDPR, deleted after the days you set.
  - Nothing loads in the admin's live preview or on `?preview=` pages.
  - `easyAnalytics.track(event, params)` pushes your own events to the `dataLayer`.

### Patch Changes

- @easy-cms/admin@1.54.0
  - @easy-cms/core@1.54.0

## 1.53.0

### Patch Changes

- @easy-cms/admin@1.53.0
  - @easy-cms/core@1.53.0

## 1.52.2

### Patch Changes

- Updated dependencies [dcd3c84]
  - @easy-cms/core@1.52.2
  - @easy-cms/admin@1.52.2

## 1.52.1

### Patch Changes

- @easy-cms/admin@1.52.1
  - @easy-cms/core@1.52.1

## 1.52.0

### Patch Changes

- Updated dependencies [c3ff9ab]
  - @easy-cms/core@1.52.0
  - @easy-cms/admin@1.52.0

## 1.51.0

### Minor Changes

- 4b45bee: `admin: { enabled: false }` turns the admin UI off in every adapter (#442), for a team with an admin app of its own. Next.js's admin route answers 404 (and logs that the file can go), the Nuxt module leaves the admin out of the build, `easy-cms serve` answers 404 at the admin and at `/`, and the Workers build leaves the admin app out. The API, auth and sessions work as before; the routes only the admin UI uses (`<api>/admin/ui/*`) answer 404. Password, invitation and verification emails link to `auth.members.pages` for everyone (warned at start when they aren't set), and provider sign-in ends on the site (the `redirect` given, when a path of the site, else `admin.siteURL` or `/`). `admin: false` is refused with this way to write it.

### Patch Changes

- Updated dependencies [4b45bee]
  - @easy-cms/core@1.51.0
  - @easy-cms/admin@1.51.0

## 1.50.0

### Patch Changes

- Updated dependencies [53cd63a]
- Updated dependencies [016188f]
  - @easy-cms/core@1.50.0
  - @easy-cms/admin@1.50.0

## 1.49.0

### Patch Changes

- Updated dependencies [5a1ae83]
  - @easy-cms/core@1.49.0
  - @easy-cms/admin@1.49.0

## 1.48.0

### Patch Changes

- Updated dependencies [4b8f02c]
  - @easy-cms/admin@1.48.0
  - @easy-cms/core@1.48.0

## 1.47.0

### Minor Changes

- 9e23a9e: Realtime: apps subscribe to changes in collections with `realtime: true` (ADR-0070). `GET <api>/realtime?s=posts` is a Server-Sent Events stream of `create`, `update`, `delete`, `publish` and `unpublish`, each with the document as the subscriber reads it over REST (access, field access, drafts), and `Last-Event-ID` resumes. `createClient()` gets `subscribe()` and `live()`, `@easy-cms/next/live` and `@easy-cms/nuxt` get `useLive()`, and the Local API gets `cms.subscribe()`. Saves on any instance reach every instance's subscribers within `realtime.pollMs`. Needs a migration for the `realtime-events` table. `easy-cms serve` no longer logs "Premature close" when a client leaves a stream.

### Patch Changes

- Updated dependencies [9e23a9e]
  - @easy-cms/core@1.47.0
  - @easy-cms/admin@1.47.0

## 1.46.1

### Patch Changes

- Updated dependencies [18777b0]
  - @easy-cms/admin@1.46.1
  - @easy-cms/core@1.46.1

## 1.46.0

### Patch Changes

- Updated dependencies [04e00e5]
  - @easy-cms/core@1.46.0
  - @easy-cms/admin@1.46.0

## 1.45.0

### Patch Changes

- Updated dependencies [a880162]
  - @easy-cms/admin@1.45.0
  - @easy-cms/core@1.45.0

## 1.44.0

### Patch Changes

- Updated dependencies [b765b61]
- Updated dependencies [fb5f6e9]
  - @easy-cms/core@1.44.0
  - @easy-cms/admin@1.44.0

## 1.43.1

### Patch Changes

- @easy-cms/admin@1.43.1
  - @easy-cms/core@1.43.1

## 1.43.0

### Patch Changes

- Updated dependencies [b1f8284]
  - @easy-cms/core@1.43.0
  - @easy-cms/admin@1.43.0

## 1.42.1

### Patch Changes

- eede511: Backups work on serverless hosts (Vercel, Netlify): a backup goes on after the admin's request has its answer, and was cut off when the function stopped (on Turso: "Failed query: select … from ecms_login_attempts"). The API handler now asks the host to keep the function running for work after the response, with Next.js's `after`, Nitro's `waitUntil`, or Vercel's and Netlify's own (`ApiHandlerOptions.waitUntil` to pass one), and a backup that never started is made by the next jobs run after two minutes instead of thirty. `cms.settle()` waits for such work, emails being sent included.
- Updated dependencies [eede511]
  - @easy-cms/core@1.42.1
  - @easy-cms/admin@1.42.1

## 1.42.0

### Patch Changes

- Updated dependencies [020e266]
  - @easy-cms/core@1.42.0
  - @easy-cms/admin@1.42.0

## 1.41.0

### Patch Changes

- Updated dependencies [5390273]
- Updated dependencies [45216de]
- Updated dependencies [6a3e15b]
- Updated dependencies [51c7646]
- Updated dependencies [d50e7b5]
  - @easy-cms/core@1.41.0
  - @easy-cms/admin@1.41.0

## 1.40.0

### Patch Changes

- Updated dependencies [1c56981]
  - @easy-cms/core@1.40.0
  - @easy-cms/admin@1.40.0

## 1.39.1

### Patch Changes

- Updated dependencies [2f7e8f6]
  - @easy-cms/core@1.39.1
  - @easy-cms/admin@1.39.1

## 1.39.0

### Patch Changes

- @easy-cms/admin@1.39.0
  - @easy-cms/core@1.39.0

## 1.38.0

### Patch Changes

- @easy-cms/admin@1.38.0
  - @easy-cms/core@1.38.0

## 1.37.0

### Patch Changes

- @easy-cms/admin@1.37.0
  - @easy-cms/core@1.37.0

## 1.36.0

### Patch Changes

- Updated dependencies [d5bdd31]
  - @easy-cms/core@1.36.0
  - @easy-cms/admin@1.36.0

## 1.35.1

### Patch Changes

- @easy-cms/admin@1.35.1
  - @easy-cms/core@1.35.1

## 1.35.0

### Patch Changes

- Updated dependencies [1b9b334]
- Updated dependencies [512a515]
  - @easy-cms/core@1.35.0
  - @easy-cms/admin@1.35.0

## 1.34.0

### Patch Changes

- Updated dependencies [a0a323f]
  - @easy-cms/core@1.34.0
  - @easy-cms/admin@1.34.0

## 1.33.0

### Patch Changes

- Updated dependencies [69417d3]
- Updated dependencies [6098969]
  - @easy-cms/core@1.33.0
  - @easy-cms/admin@1.33.0

## 1.32.0

### Patch Changes

- Updated dependencies [b87b819]
- Updated dependencies [4e7b5ac]
  - @easy-cms/core@1.32.0
  - @easy-cms/admin@1.32.0

## 1.31.0

### Patch Changes

- Updated dependencies [c1ef8a3]
- Updated dependencies [d526159]
  - @easy-cms/core@1.31.0
  - @easy-cms/admin@1.31.0

## 1.30.1

### Patch Changes

- Updated dependencies [4cee21d]
  - @easy-cms/core@1.30.1
  - @easy-cms/admin@1.30.1

## 1.30.0

### Patch Changes

- Updated dependencies [4144399]
  - @easy-cms/core@1.30.0
  - @easy-cms/admin@1.30.0

## 1.29.0

### Patch Changes

- Updated dependencies [644078b]
  - @easy-cms/core@1.29.0
  - @easy-cms/admin@1.29.0

## 1.28.0

### Patch Changes

- Updated dependencies [8a8bf1f]
  - @easy-cms/core@1.28.0
  - @easy-cms/admin@1.28.0

## 1.27.0

### Patch Changes

- Updated dependencies [f79a029]
  - @easy-cms/core@1.27.0
  - @easy-cms/admin@1.27.0

## 1.26.0

### Patch Changes

- Updated dependencies [eb5ed03]
- Updated dependencies [10641f1]
- Updated dependencies [dfd3ee1]
- Updated dependencies [47fd251]
  - @easy-cms/admin@1.26.0
  - @easy-cms/core@1.26.0

## 1.25.1

### Patch Changes

- Updated dependencies [9da03cc]
  - @easy-cms/admin@1.25.1
  - @easy-cms/core@1.25.1

## 1.25.0

### Patch Changes

- Updated dependencies [71eeb54]
- Updated dependencies [72b1b40]
- Updated dependencies [e1c0a5d]
  - @easy-cms/admin@1.25.0
  - @easy-cms/core@1.25.0

## 1.24.0

### Patch Changes

- Updated dependencies [4871aef]
  - @easy-cms/core@1.24.0
  - @easy-cms/admin@1.24.0

## 1.23.1

### Patch Changes

- Updated dependencies [f786615]
  - @easy-cms/admin@1.23.1
  - @easy-cms/core@1.23.1

## 1.23.0

### Patch Changes

- Updated dependencies [485b932]
- Updated dependencies [bc56e54]
- Updated dependencies [c2d9453]
- Updated dependencies [5e7e8ab]
- Updated dependencies [9ae9cf5]
  - @easy-cms/admin@1.23.0
  - @easy-cms/core@1.23.0

## 1.22.0

### Patch Changes

- Updated dependencies [ff94e96]
- Updated dependencies [c3447d9]
  - @easy-cms/admin@1.22.0
  - @easy-cms/core@1.22.0

## 1.21.0

### Patch Changes

- Updated dependencies [8138132]
  - @easy-cms/core@1.21.0
  - @easy-cms/admin@1.21.0

## 1.20.1

### Patch Changes

- @easy-cms/admin@1.20.1
  - @easy-cms/core@1.20.1

## 1.20.0

### Patch Changes

- Updated dependencies [58aeb46]
  - @easy-cms/core@1.20.0
  - @easy-cms/admin@1.20.0

## 1.19.0

### Patch Changes

- Updated dependencies [abeb6ff]
  - @easy-cms/core@1.19.0
  - @easy-cms/admin@1.19.0

## 1.18.0

### Patch Changes

- Updated dependencies [f1be781]
  - @easy-cms/core@1.18.0
  - @easy-cms/admin@1.18.0

## 1.17.0

### Patch Changes

- Updated dependencies [c52bb47]
  - @easy-cms/core@1.17.0
  - @easy-cms/admin@1.17.0

## 1.16.0

### Patch Changes

- Updated dependencies [2ce3b98]
- Updated dependencies [ac40820]
  - @easy-cms/core@1.16.0
  - @easy-cms/admin@1.16.0

## 1.15.1

### Patch Changes

- Updated dependencies [232d53f]
- Updated dependencies [d2e2d47]
  - @easy-cms/core@1.15.1
  - @easy-cms/admin@1.15.1

## 1.15.0

### Patch Changes

- Updated dependencies [fed09f5]
  - @easy-cms/core@1.15.0
  - @easy-cms/admin@1.15.0

## 1.14.0

### Patch Changes

- Updated dependencies [b6903e8]
  - @easy-cms/admin@1.14.0
  - @easy-cms/core@1.14.0

## 1.13.0

### Patch Changes

- @easy-cms/admin@1.13.0
  - @easy-cms/core@1.13.0

## 1.12.0

### Patch Changes

- Updated dependencies [6aaad95]
  - @easy-cms/core@1.12.0
  - @easy-cms/admin@1.12.0

## 1.11.0

### Patch Changes

- Updated dependencies [0cd7227]
  - @easy-cms/core@1.11.0
  - @easy-cms/admin@1.11.0

## 1.10.0

### Patch Changes

- Updated dependencies [4007cfe]
  - @easy-cms/core@1.10.0
  - @easy-cms/admin@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [15a201a]
  - @easy-cms/core@1.9.0
  - @easy-cms/admin@1.9.0

## 1.8.0

### Patch Changes

- Updated dependencies [26fa06b]
  - @easy-cms/core@1.8.0
  - @easy-cms/admin@1.8.0

## 1.7.1

### Patch Changes

- @easy-cms/admin@1.7.1
  - @easy-cms/core@1.7.1

## 1.7.0

### Patch Changes

- Updated dependencies [1bd5e2d]
  - @easy-cms/core@1.7.0
  - @easy-cms/admin@1.7.0

## 1.6.0

### Patch Changes

- Updated dependencies [35d25ea]
  - @easy-cms/core@1.6.0
  - @easy-cms/admin@1.6.0

## 1.5.0

### Patch Changes

- @easy-cms/admin@1.5.0
  - @easy-cms/core@1.5.0

## 1.4.3

### Patch Changes

- Updated dependencies [5475000]
  - @easy-cms/admin@1.4.3
  - @easy-cms/core@1.4.3

## 1.4.2

### Patch Changes

- e34f015: `useEasyCMS()` is typed in the app's TypeScript project too, not only the server's: typed `$fetch` and `useFetch` routes import server handlers, which `nuxi typecheck` then checked without the Easy CMS types (implicit `any` errors).
- Updated dependencies [e34f015]
  - @easy-cms/core@1.4.2
  - @easy-cms/admin@1.4.2

## 1.4.1

### Patch Changes

- Updated dependencies [2d3425d]
  - @easy-cms/core@1.4.1
  - @easy-cms/admin@1.4.1

## 1.4.0

### Patch Changes

- Updated dependencies [234a6ae]
  - @easy-cms/core@1.4.0
  - @easy-cms/admin@1.4.0

## 1.3.0

### Patch Changes

- Updated dependencies [c16df9c]
  - @easy-cms/core@1.3.0
  - @easy-cms/admin@1.3.0

## 1.2.1

### Patch Changes

- Updated dependencies [b7657fe]
- Updated dependencies [3ad78bf]
  - @easy-cms/core@1.2.1
  - @easy-cms/admin@1.2.1

## 1.2.0

### Patch Changes

- Updated dependencies [4b0217b]
- Updated dependencies [e9eae54]
- Updated dependencies [d9e2b19]
  - @easy-cms/admin@1.2.0
  - @easy-cms/core@1.2.0

## 1.1.0

### Patch Changes

- Updated dependencies [c3f02f4]
  - @easy-cms/admin@1.1.0
  - @easy-cms/core@1.1.0

## 1.0.1

### Patch Changes

- Updated dependencies [d7ce392]
  - @easy-cms/core@1.0.1
  - @easy-cms/admin@1.0.1

## 1.0.0

### Patch Changes

- Updated dependencies [0e7d00a]
  - @easy-cms/core@1.0.0
  - @easy-cms/admin@1.0.0

## 1.0.0-rc.0

### Patch Changes

- Updated dependencies [0e7d00a]
  - @easy-cms/core@1.0.0-rc.0
  - @easy-cms/admin@1.0.0-rc.0

## 0.68.5

### Patch Changes

- Updated dependencies [a4fbaeb]
  - @easy-cms/admin@0.68.5
  - @easy-cms/core@0.68.5

## 0.68.4

### Patch Changes

- @easy-cms/admin@0.68.4
  - @easy-cms/core@0.68.4

## 0.68.3

### Patch Changes

- @easy-cms/admin@0.68.3
  - @easy-cms/core@0.68.3

## 0.68.2

### Patch Changes

- @easy-cms/admin@0.68.2
  - @easy-cms/core@0.68.2

## 0.68.1

### Patch Changes

- @easy-cms/admin@0.68.1
  - @easy-cms/core@0.68.1

## 0.68.0

### Patch Changes

- @easy-cms/admin@0.68.0
  - @easy-cms/core@0.68.0

## 0.67.2

### Patch Changes

- @easy-cms/admin@0.67.2
  - @easy-cms/core@0.67.2

## 0.67.1

### Patch Changes

- @easy-cms/admin@0.67.1
  - @easy-cms/core@0.67.1

## 0.67.0

### Patch Changes

- 5742428: Direct uploads of large files work from the admin in a real browser (#68). Tested with real Vercel Blob stores, public and private.
  
  - The admin's Content-Security-Policy allowed requests to its own origin only, so the browser blocked sending files to the storage. Storage adapters now name where browsers send files (`uploadOrigins`: the bucket for S3, `https://vercel.com` for Blob), and the admin allows them in `connect-src` (`securityHeaders(connectSrc)`; `adminHandlerFor` and Nuxt fill it in from the config).
  - Vercel Blob: the upload no longer sends `x-add-random-suffix`, which the Blob API's CORS doesn't allow from browsers (the client token already disables the suffix).
- Updated dependencies [5742428]
  - @easy-cms/core@0.67.0
  - @easy-cms/admin@0.67.0

## 0.66.1

### Patch Changes

- Updated dependencies [f6df483]
  - @easy-cms/admin@0.66.1
  - @easy-cms/core@0.66.1

## 0.66.0

### Patch Changes

- Updated dependencies [b5390b6]
  - @easy-cms/core@0.66.0
  - @easy-cms/admin@0.66.0

## 0.65.0

### Patch Changes

- Updated dependencies [eb1dd41]
  - @easy-cms/core@0.65.0
  - @easy-cms/admin@0.65.0

## 0.64.0

### Minor Changes

- 42b3c86: Browser and transport (#99):
  
  - Over HTTPS (and in production) the session, CSRF and SSO cookies are named `__Host-…`; the old names are still read, so nobody is signed out. Logging out clears both and sends `Clear-Site-Data: "cache"`, and the admin forgets drafts and recent documents it kept in the browser.
  - The REST API and the admin send HSTS (`max-age=31536000`) in production.
  - Uploaded text files are stored and served with `charset=utf-8`.
  - The CSRF origin check uses `X-Forwarded-Host` only with trust-proxy (`trustProxy`, `--trust-proxy`) or on Vercel and Netlify; `createRestHandler` takes `trustProxy`.
  - The SEO plugin's sitemap and robots.txt build their own addresses from `serverURL`, not the request's host.
  - The admin's switcher cookie is `Secure` over HTTPS.

### Patch Changes

- Updated dependencies [42b3c86]
  - @easy-cms/core@0.64.0
  - @easy-cms/admin@0.64.0

## 0.63.0

### Patch Changes

- Updated dependencies [1ea78b2]
  - @easy-cms/core@0.63.0
  - @easy-cms/admin@0.63.0

## 0.62.0

### Patch Changes

- Updated dependencies [3530913]
  - @easy-cms/core@0.62.0
  - @easy-cms/admin@0.62.0

## 0.61.0

### Patch Changes

- Updated dependencies [3a8422c]
  - @easy-cms/core@0.61.0
  - @easy-cms/admin@0.61.0

## 0.60.0

The same code as 0.49.0, released as 0.60.0 to match the [roadmap](https://github.com/maritonx/easy-cms/blob/main/docs/ROADMAP.md):
the names and shapes for 1.0. See the [upgrade guide](https://easy-cms-website.vercel.app/docs/upgrading).

## 0.49.0

### Patch Changes

- Updated dependencies [ee496b4]
  - @easy-cms/core@0.49.0
  - @easy-cms/admin@0.49.0

## 0.48.0

### Minor Changes

- db47c50: Security changes that may need a step when you upgrade:
  
  - **SVG is no longer included in `image/*`** (it can carry scripts). To keep allowing it, list it: `upload.mimeTypes: ['image/*', 'image/svg+xml']`. After a direct upload, the type the storage serves the file with must be the one checked (S3 reports it).
  - **Users changing their own password or email send their current password** (`currentPassword`); the account page asks for it. Admins changing other users don't. Accounts without a password can't change their own email.
  - **Single sign-on no longer signs existing staff in by email** until they link the provider from their account page, unless the provider has `linkByEmail: true` (for providers whose emails your organization controls). Site members are still matched by email. `microsoft()` no longer uses the user principal name as an email.
  - **`trustProxy` takes the last `X-Forwarded-For` address** (the one your proxy added), not the first, which the client can write. On Vercel and Netlify the client IP is found without it; Nuxt uses the connection's address otherwise. A warning is logged in production when logins have no client IP.
  - **In production, a `secret` that looks like an example or a repeated pattern is refused.** The Next.js starter no longer falls back to a fixed secret in production: without `EASY_CMS_SECRET` (and without a database URL) it uses a random one per process and says so.
  - **Multi-tenant: the people of a tenant, its admins included, no longer change shared collections and globals** (those not listed in `collections`/`globals`). List the ones they may change in `editShared`. The deliveries page is for system admins only.

### Patch Changes

- Updated dependencies [db47c50]
  - @easy-cms/core@0.48.0
  - @easy-cms/admin@0.48.0

## 0.47.4

### Patch Changes

- Updated dependencies [76e22e3]
  - @easy-cms/core@0.47.4
  - @easy-cms/admin@0.47.4

## 0.47.3

### Patch Changes

- @easy-cms/admin@0.47.3
  - @easy-cms/core@0.47.3

## 0.47.2

### Patch Changes

- Updated dependencies [43833ab]
  - @easy-cms/core@0.47.2
  - @easy-cms/admin@0.47.2

## 0.47.1

### Patch Changes

- @easy-cms/admin@0.47.1
  - @easy-cms/core@0.47.1

## 0.47.0

### Patch Changes

- Updated dependencies [203e359]
  - @easy-cms/core@0.47.0
  - @easy-cms/admin@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [6938928]
  - @easy-cms/core@0.46.0
  - @easy-cms/admin@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [56a926b]
  - @easy-cms/core@0.45.0
  - @easy-cms/admin@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [40bd4bc]
  - @easy-cms/core@0.44.0
  - @easy-cms/admin@0.44.0

## 0.43.0

### Patch Changes

- @easy-cms/admin@0.43.0
  - @easy-cms/core@0.43.0

## 0.42.0

### Patch Changes

- 4afac22: A kit for running Easy CMS inside any framework that handles Web `Request`s: `sharedEasyCMS(config)` (one instance per server, compared by structure, kept across hot reloads), `createApiHandler(config, { trustProxy })` (the REST API on it), `cms.auth.userFromHeaders(headers)`, and `adminHandlerFor(resolvedConfig)` in `@easy-cms/admin`. The Next.js and Nuxt packages and the standalone server now use it; Nuxt compares configs by structure like Next.js. New guide: Other frameworks.
- Updated dependencies [4afac22]
  - @easy-cms/core@0.42.0
  - @easy-cms/admin@0.42.0

## 0.41.0

### Patch Changes

- Updated dependencies [7a43c55]
  - @easy-cms/core@0.41.0
  - @easy-cms/admin@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [e24dbd1]
  - @easy-cms/core@0.40.0
  - @easy-cms/admin@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [72758f0]
  - @easy-cms/core@0.39.0
  - @easy-cms/admin@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [5a71c12]
  - @easy-cms/core@0.38.0
  - @easy-cms/admin@0.38.0

## 0.37.2

### Patch Changes

- Updated dependencies [63f0116]
  - @easy-cms/core@0.37.2
  - @easy-cms/admin@0.37.2

## 0.37.1

### Patch Changes

- @easy-cms/admin@0.37.1
  - @easy-cms/core@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies [cbf800c]
  - @easy-cms/core@0.37.0
  - @easy-cms/admin@0.37.0

## 0.36.1

### Patch Changes

- Updated dependencies [4885cc2]
  - @easy-cms/admin@0.36.1
  - @easy-cms/core@0.36.1

## 0.36.0

### Patch Changes

- Updated dependencies [7fbd37e]
  - @easy-cms/core@0.36.0
  - @easy-cms/admin@0.36.0

## 0.35.0

### Patch Changes

- Updated dependencies [892f6cf]
  - @easy-cms/core@0.35.0
  - @easy-cms/admin@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [f3c65cd]
- Updated dependencies [3e33a26]
  - @easy-cms/core@0.34.0
  - @easy-cms/admin@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies [a26533e]
  - @easy-cms/core@0.33.0
  - @easy-cms/admin@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [281435f]
  - @easy-cms/core@0.32.0
  - @easy-cms/admin@0.32.0

## 0.31.0

### Patch Changes

- Updated dependencies [36fc19b]
  - @easy-cms/core@0.31.0
  - @easy-cms/admin@0.31.0

## 0.30.0

### Patch Changes

- Updated dependencies [f9d5512]
  - @easy-cms/core@0.30.0
  - @easy-cms/admin@0.30.0

## 0.29.0

### Minor Changes

- 5e92063: The dashboard tells admins what needs attention, and what the system is.
  
  - **Needs attention** (admins only, shown only when something is wrong): webhook deliveries that failed in the last 7 days, emails waiting over an hour or failed, scheduled publishing over 10 minutes late (nothing calls `jobs/run`), no `email`, and no `serverURL` in production. Each links to the new Health checks guide.
  - **System** (admins only): the Easy CMS version, database, file storage, email adapter, plugins with their versions, and field types.
  - Both come from the new `GET <api>/admin/status`, for admins only. Easy CMS doesn't check for new versions.
  - **`definePlugin(plugin, { name, version })`** names a plugin for the dashboard; the official plugins name themselves. `EmailAdapter` gets an optional `name` (`smtp`, `console`). Core exports `VERSION`.
  - In development, the admin's HTML is read on each request, so a rebuilt admin shows up without a restart.

### Patch Changes

- Updated dependencies [5e92063]
  - @easy-cms/core@0.29.0
  - @easy-cms/admin@0.29.0

## 0.28.0

### Patch Changes

- Updated dependencies [479e17a]
  - @easy-cms/core@0.28.0
  - @easy-cms/admin@0.28.0

## 0.27.0

### Patch Changes

- Updated dependencies [ffa2f84]
  - @easy-cms/core@0.27.0
  - @easy-cms/admin@0.27.0

## 0.26.0

### Patch Changes

- Updated dependencies [bcf3c0c]
  - @easy-cms/core@0.26.0
  - @easy-cms/admin@0.26.0

## 0.25.0

### Patch Changes

- Updated dependencies [434599a]
  - @easy-cms/core@0.25.0
  - @easy-cms/admin@0.25.0

## 0.24.0

### Patch Changes

- Updated dependencies [230a347]
  - @easy-cms/core@0.24.0
  - @easy-cms/admin@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [0107902]
  - @easy-cms/core@0.23.0
  - @easy-cms/admin@0.23.0

## 0.22.2

### Patch Changes

- @easy-cms/admin@0.22.2
  - @easy-cms/core@0.22.2

## 0.22.1

### Patch Changes

- d742afc: Package READMEs: what each package does, how to install it with npm, pnpm, Yarn or Bun, a short example and links to its guide.
- Updated dependencies [d742afc]
  - @easy-cms/admin@0.22.1
  - @easy-cms/core@0.22.1

## 0.22.0

### Minor Changes

- 63995c6: npm, pnpm, Yarn and Bun.
  
  - `create-easy-cms --pm npm|pnpm|yarn|bun` picks the package manager; without it, the project's `packageManager` field, then its lockfile, then the one you ran it with (`pnpm create easy-cms`, `bun create easy-cms`…).
  - The next steps it prints use that package manager: `pnpm exec easy-cms migrate`, `yarn easy-cms migrate`, `bunx easy-cms migrate`, `bun run dev`.
  - With Yarn 2 or later it writes `.yarnrc.yml` with `nodeLinker: node-modules` (Plug'n'Play isn't supported).
  - When the package manager isn't installed it says how to get it, and prints the install commands.
  - Messages from core and the Nuxt module no longer assume npx.
  - The docs show every command for npm, pnpm, Yarn and Bun, and keep the one you pick.

### Patch Changes

- Updated dependencies [63995c6]
  - @easy-cms/core@0.22.0
  - @easy-cms/admin@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies [0e69436]
  - @easy-cms/core@0.21.0
  - @easy-cms/admin@0.21.0

## 0.20.1

### Patch Changes

- @easy-cms/admin@0.20.1
  - @easy-cms/core@0.20.1

## 0.20.0

### Patch Changes

- Updated dependencies [b7564cb]
  - @easy-cms/core@0.20.0
  - @easy-cms/admin@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [34d5e66]
  - @easy-cms/core@0.19.0
  - @easy-cms/admin@0.19.0

## 0.18.0

### Patch Changes

- @easy-cms/admin@0.18.0
  - @easy-cms/core@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [0507a14]
  - @easy-cms/core@0.17.0
  - @easy-cms/admin@0.17.0

## 0.16.1

### Patch Changes

- Updated dependencies [8b14b83]
  - @easy-cms/core@0.16.1
  - @easy-cms/admin@0.16.1

## 0.16.0

### Patch Changes

- @easy-cms/admin@0.16.0
  - @easy-cms/core@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies [fdb3985]
  - @easy-cms/core@0.15.0
  - @easy-cms/admin@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [6c7eb74]
  - @easy-cms/core@0.14.0
  - @easy-cms/admin@0.14.0

## 0.13.1

### Patch Changes

- @easy-cms/admin@0.13.1
  - @easy-cms/core@0.13.1

## 0.13.0

### Minor Changes

- bf9fa90: Plugins can now add REST endpoints and admin UI, and the first official plugin is here.
  
  - `endpoints: [{ path, method, handler }]` adds routes under the REST API, with the same auth, CSRF and error format.
  - Admin components: Web Components from `admin.modules` can replace a field's input (`admin.component`), sit below a field (`admin.after`) or add panels to the edit page's side column (`admin.sidebar`). The admin passes the form's state as properties and listens for `change` and `set-field` events.
  - `@easy-cms/plugin-seo`: meta title, description and share image with length meters, a search result preview and Generate buttons in the admin, and `seoMeta()` for Nuxt's `useSeoMeta` and Next.js `generateMetadata`.

### Patch Changes

- Updated dependencies [bf9fa90]
  - @easy-cms/core@0.13.0
  - @easy-cms/admin@0.13.0

## 0.12.0

### Minor Changes

- 070d710: The admin now follows its design more closely: counts in the menu, a greeting and "View site" on the dashboard (`admin.siteUrl`), breadcrumbs and row menus in lists, and an edit page with a page-wide header, a large title input with the slug beneath it, a split Publish button, a save bar pinned to the bottom, and a side panel for fields with `position: 'sidebar'`. Icons replace the text buttons in the rich-text and blocks editors. The menu lists user accounts under Settings and the media library last; `admin.menu` sets the order of collections.

### Patch Changes

- Updated dependencies [070d710]
- Updated dependencies [070d710]
- Updated dependencies [070d710]
- Updated dependencies [070d710]
  - @easy-cms/admin@0.12.0
  - @easy-cms/core@0.12.0

## 0.11.0

### Minor Changes

- a035bce: A refreshed admin look: new color tokens, the Anuphan typeface (Thai and Latin), Lucide icons, a menu that works on phones, and a light / dark / system theme switch. Brand the admin for a client with `admin.brand` (`name`, `logo`, `color`; shades are derived and text stays readable), and give collections and globals a menu `icon`.

### Patch Changes

- Updated dependencies [a035bce]
- Updated dependencies [2a5a18d]
  - @easy-cms/admin@0.11.0
  - @easy-cms/core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [cab02f9]
  - @easy-cms/core@0.10.0
  - @easy-cms/admin@0.10.0

## 0.9.1

### Patch Changes

- @easy-cms/admin@0.9.1
  - @easy-cms/core@0.9.1

## 0.9.0

### Patch Changes

- @easy-cms/admin@0.9.0
  - @easy-cms/core@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [e032e1c]
  - @easy-cms/core@0.8.0
  - @easy-cms/admin@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [da85424]
- Updated dependencies [da85424]
  - @easy-cms/core@0.7.0
  - @easy-cms/admin@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [a76cf49]
- Updated dependencies [a76cf49]
- Updated dependencies [a76cf49]
- Updated dependencies [a76cf49]
  - @easy-cms/core@0.6.0
  - @easy-cms/admin@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [df8b783]
- Updated dependencies [df8b783]
  - @easy-cms/core@0.5.0
  - @easy-cms/admin@0.5.0

## 0.4.0

### Minor Changes

- b6f8aa3: Live preview: `preview: ({ doc }) => url` on a collection or global adds a Preview pane to the admin that shows the real page and updates it as you type, without saving. The server builds the preview document like a normal read (`cms.preview`, `POST /:collection/:id/preview`); pages receive it through `useLivePreview` (auto-imported in Nuxt, `@easy-cms/next/live-preview` in Next.js) or `subscribeLivePreview` from `@easy-cms/core/live-preview`.

### Patch Changes

- Updated dependencies [b6f8aa3]
  - @easy-cms/core@0.4.0
  - @easy-cms/admin@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [8dd12a8]
  - @easy-cms/core@0.3.0
  - @easy-cms/admin@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [d626995]
  - @easy-cms/core@0.2.0
  - @easy-cms/admin@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [01f3816]
  - @easy-cms/core@0.1.1
  - @easy-cms/admin@0.1.1

## 0.1.0

### Minor Changes

- 312df64: First release of Easy CMS: an embedded, code-first headless CMS for Nuxt and Next.js with an admin UI,
  typed Local API, REST API, SQLite and Postgres adapters, uploads, drafts, hooks and access control.

### Patch Changes

- Updated dependencies [312df64]
  - @easy-cms/core@0.1.0
  - @easy-cms/admin@0.1.0
