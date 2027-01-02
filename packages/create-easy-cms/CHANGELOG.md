# create-easy-cms

## 1.74.2

No changes in this release.

## 1.74.1

No changes in this release.

## 1.74.0

No changes in this release.

## 1.73.1

No changes in this release.

## 1.73.0

No changes in this release.

## 1.72.0

No changes in this release.

## 1.71.0

### Patch Changes

- 7aef463: Two warnings about what 2.0 changes, once when the server starts:
  
  - `EASY_CMS_DEP007`: your project has after hooks (your own or a plugin's), webhooks or `httpCache.purge`, and the config doesn't set `outbox`. 2.0 turns the outbox on by default, so they will run after the response, and may run more than once when one fails. Set `outbox: true` to have that now, or `outbox: false` to keep them as they are; either ends the warning.
  - `EASY_CMS_DEP008`: the server runs on Node.js older than 24.11, the oldest version 2.0 supports.
  
  Nothing else changes in 1.x. The Booking and Multi-tenant SaaS templates now set `outbox: false`.

## 1.70.0

No changes in this release.

## 1.69.1

No changes in this release.

## 1.69.0

### Minor Changes

- 677416a: Accounts are harder to take over:
  
  - **Sessions of staff end after 24 hours without use** (`auth.idleTimeout`, `false` to turn it off). Account lists where you are signed in, to end one session or all others.
  - **A setup code is always asked for the first admin in production**: without `EASY_CMS_SETUP_CODE` the server makes one and writes it to its log. `auth.setupCode: false` asks for none. Sites with an admin aren't affected.
  - **`auth.breachedPasswords`** refuses new passwords known from data breaches. Only 5 characters of the password's hash leave the server.
  - **Linking or unlinking a provider, setting a first password and ending sessions** need a sign-in of the last 10 minutes, or `POST /auth/confirm`; the API answers `403` with `CONFIRM_REQUIRED`. Changing your own password or email needs the authenticator app's code too (`currentCode`), counts as a login attempt when it is wrong, and the owner gets an email.
  - `auth.totp.requiredRoles` counts roles in a tenant, and providers can say whether they ask for a second factor (`mfa`). The dashboard names admins who sign in with a password alone.
  - New projects ask admins for an authenticator app in production, refuse breached passwords and keep an audit log.
  - Deactivating a user ends their sessions for good, and unlinking a provider ends those started with it.
  
  **Create a migration** (`easy-cms migrate:create session-activity`): it adds three columns to `sessions`.
- a5e039c: Safer connections (#170):
  
  - `integrationHosts` lists the private network hosts that addresses typed on the Integrations page may use, e.g. `['localhost']` for Ollama. New projects start with `[]`; without the option they keep working, with a warning in production, and only admins may enter them. `cms.outgoing.fetch` checks addresses in your own integrations.
  - Sign-in with OpenID Connect checks the ID token's signature, and reads groups from a claim that is an object.
  - `smtp()` needs STARTTLS for a server elsewhere on any port, not only 587. **If your server has no TLS, set `requireTLS: false`.**
  - `postgres({ ssl })`, and a warning in production when the database is on another network without encryption or a checked certificate.
  - A warning when requests come through a proxy that isn't trusted. `EASY_CMS_TRUST_PROXY` does what `--trust-proxy` does; `false` turns it off in the Docker image.
  - The shop limits guests' checkouts per IP and orders waiting for a manual payment per customer (`checkout.rateLimit`, `checkout.maxUnpaidOrders`); consent records are limited per IP.
  - The sitemap and `llms.txt` are kept for a minute, and read again after a change.

## 1.68.0

No changes in this release.

## 1.67.0

No changes in this release.

## 1.66.0

No changes in this release.

## 1.65.0

### Minor Changes

- 1d69280: The Booking template (`--template booking`, and in Studio) moves bookings from requested to confirmed to done, or cancelled, with a state machine, and a staff member's time can't be booked twice.
  
  - Confirming holds the booking's time in a hidden `slot-holds` collection, a row per 15 minutes, unique per staff member. It runs in the transition's transaction, so of two overlapping confirms one wins and the other stays a request, with "This time is already booked for this staff member". Cancelling or deleting a booking gives the time back.
  - A request for a staff member's time that is held already is refused when it is saved.
  - `endsAt` is worked out from the service's minutes and is the calendar's end. Bookings start on the quarter hour, and services last a multiple of 15 minutes.
  - Only the front desk (`reception`) and admins confirm, complete and cancel. A confirmed booking's time, staff member and service are locked: to move it, cancel it and book again.
  
  The guide [Build a booking system](https://easycms.dev/guide/build-a-booking-system) walks through it.
- 302c8bd: The CRM template (`--template crm`, and in Studio) keeps the calls, meetings, notes and emails on each deal and contact, and a deal in proposal emails its quote.
  
  - `activities`: a call, meeting, note or email on a deal, a contact or both (one of them at least). A deal's page and a contact's page list theirs, newest first, with a `join` field, and **Create Activity** adds one with the deal or contact filled in. An activity on a deal is its contact's too.
  - **Send quote** on a deal in proposal asks for a message, emails it to the deal's contact and logs it as an email activity. It can be sent again. Without a contact, or when the contact has no email address, the button is greyed out and says why.
  - The template sets `email: consoleEmail()`, which prints emails in the server's log. The guide shows how to send them with SMTP.
  
  The guide [Build a CRM](https://easycms.dev/guide/build-a-crm) adds a step for each.

## 1.64.4

No changes in this release.

## 1.64.3

No changes in this release.

## 1.64.2

No changes in this release.

## 1.64.1

No changes in this release.

## 1.64.0

No changes in this release.

## 1.63.0

No changes in this release.

## 1.62.0

No changes in this release.

## 1.61.6

No changes in this release.

## 1.61.5

No changes in this release.

## 1.61.4

No changes in this release.

## 1.61.3

No changes in this release.

## 1.61.2

No changes in this release.

## 1.61.1

No changes in this release.

## 1.61.0

No changes in this release.

## 1.60.0

No changes in this release.

## 1.59.0

### Minor Changes

- 538886b: `--template <name>` starts a project from one of Studio's templates (`crm`, `booking`, `shop`, `blog`…) with its sample data: `npm create easy-cms@latest -- my-crm --template crm`. Besides the template's `easy-cms.config.ts`, it writes `easy-cms/seed.ts` and a `seed` script. `npm run seed` adds a user for each role (`admin@example.com`, `sales@example.com`…) and the template's sample documents to the collections that are empty. An unknown name lists the templates.

## 1.58.0

No changes in this release.

## 1.57.3

No changes in this release.

## 1.57.2

### Patch Changes

- 6ad9efd: `create-easy-cms --from <link>` installs at least the Easy CMS version the Studio link was made with (`^1.58.0` for a `v=1.58.0` link) when it is newer than create-easy-cms in the same major, so a config using something new gets it. An older link of the same major installs create-easy-cms's own version, which runs it; another major, its own version and a note, as before.

## 1.57.1

No changes in this release.

## 1.57.0

### Minor Changes

- be86262: `create-easy-cms --from <link>` sets up a project from a config made in Studio (ADR-0074): it writes `easy-cms.config.ts` from the link (beside an existing one, as `easy-cms.config.studio.ts`), takes the database from the config's adapter, and installs every `@easy-cms` package it imports. The config travels in the link's hash, deflated; `create-easy-cms/studio-link` reads and writes such links.

## 1.56.2

No changes in this release.

## 1.56.1

No changes in this release.

## 1.56.0

No changes in this release.

## 1.55.0

No changes in this release.

## 1.54.0

No changes in this release.

## 1.53.0

No changes in this release.

## 1.52.2

No changes in this release.

## 1.52.1

No changes in this release.

## 1.52.0

No changes in this release.

## 1.51.0

No changes in this release.

## 1.50.0

No changes in this release.

## 1.49.0

No changes in this release.

## 1.48.0

No changes in this release.

## 1.47.0

No changes in this release.

## 1.46.1

No changes in this release.

## 1.46.0

No changes in this release.

## 1.45.0

No changes in this release.

## 1.44.0

No changes in this release.

## 1.43.1

No changes in this release.

## 1.43.0

No changes in this release.

## 1.42.1

No changes in this release.

## 1.42.0

No changes in this release.

## 1.41.0

No changes in this release.

## 1.40.0

No changes in this release.

## 1.39.1

No changes in this release.

## 1.39.0

No changes in this release.

## 1.38.0

No changes in this release.

## 1.37.0

No changes in this release.

## 1.36.0

No changes in this release.

## 1.35.1

No changes in this release.

## 1.35.0

No changes in this release.

## 1.34.0

No changes in this release.

## 1.33.0

No changes in this release.

## 1.32.0

No changes in this release.

## 1.31.0

No changes in this release.

## 1.30.1

No changes in this release.

## 1.30.0

No changes in this release.

## 1.29.0

No changes in this release.

## 1.28.0

No changes in this release.

## 1.27.0

No changes in this release.

## 1.26.0

No changes in this release.

## 1.25.1

No changes in this release.

## 1.25.0

No changes in this release.

## 1.24.0

No changes in this release.

## 1.23.1

No changes in this release.

## 1.23.0

No changes in this release.

## 1.22.0

No changes in this release.

## 1.21.0

No changes in this release.

## 1.20.1

No changes in this release.

## 1.20.0

No changes in this release.

## 1.19.0

### Minor Changes

- abeb6ff: `rateLimit` limits requests to the API per client and minute (#168): 300 from each IP of visitors who are not signed in, 1,200 per signed-in user and per API key by default (`{ window, anonymous, users, apiKeys }`; `false` lifts one). Over the limit the API answers `429` with `Retry-After`. Counts are kept in memory and added to the new `rate-limits` table every few seconds, so instances share them without a write per request; no IP is stored, only an HMAC of it. Health checks and `jobs/run` aren't counted. Off by default, and needs a migration when turned on; new projects have it on. The Security guide explains it.

## 1.18.0

### Minor Changes

- f1be781: Rotate `EASY_CMS_SECRET` without logging everyone out (#167). `previousSecrets` lists secrets used before `secret`: sessions, CSRF tokens, password and invitation links, preview tokens, links to private files, single sign-on, form tokens and audit log entries signed with them still verify, while everything new is signed with `secret`. `easy-cms audit:resign` signs the audit log entries made with an old secret with the current one, and reports entries no secret verifies. New projects read `EASY_CMS_PREVIOUS_SECRETS` (comma-separated). The Security guide has the steps.

## 1.17.0

No changes in this release.

## 1.16.0

No changes in this release.

## 1.15.1

No changes in this release.

## 1.15.0

No changes in this release.

## 1.14.0

No changes in this release.

## 1.13.0

No changes in this release.

## 1.12.0

No changes in this release.

## 1.11.0

No changes in this release.

## 1.10.0

No changes in this release.

## 1.9.0

No changes in this release.

## 1.8.0

No changes in this release.

## 1.7.1

No changes in this release.

## 1.7.0

No changes in this release.

## 1.6.0

No changes in this release.

## 1.5.0

No changes in this release.

## 1.4.3

No changes in this release.

## 1.4.2

No changes in this release.

## 1.4.1

No changes in this release.

## 1.4.0

No changes in this release.

## 1.3.0

No changes in this release.

## 1.2.1

No changes in this release.

## 1.2.0

No changes in this release.

## 1.1.0

No changes in this release.

## 1.0.1

No changes in this release.

## 1.0.0

No changes in this release.

## 1.0.0-rc.0

No changes in this release.

## 0.68.5

No changes in this release.

## 0.68.4

No changes in this release.

## 0.68.3

No changes in this release.

## 0.68.2

No changes in this release.

## 0.68.1

No changes in this release.

## 0.68.0

No changes in this release.

## 0.67.2

No changes in this release.

## 0.67.1

No changes in this release.

## 0.67.0

No changes in this release.

## 0.66.1

No changes in this release.

## 0.66.0

No changes in this release.

## 0.65.0

### Minor Changes

- eb1dd41: Operations (#101):
  
  - GraphQL introspection is off in production by default (`introspection: true` to keep it); `easy-cms generate:graphql` still writes the schema.
  - `backups.encryptionKey` encrypts backup files (AES-256-GCM, `.db.gz.enc`); admin downloads are decrypted and `easy-cms backup:decrypt <file>` decrypts one by hand. A backup storage with public URLs logs a warning; `create-easy-cms` adds `backups/` to `.gitignore`.
  - SMTP on port 587 requires STARTTLS (`requireTLS`, shown in the admin's Email settings).
  - Without the audit log, failed sign-ins are written to the server log; each audit check logs its last id there too.
  - Forms without a client IP share one rate limit of ten times `max`, instead of none.

## 0.64.0

No changes in this release.

## 0.63.0

No changes in this release.

## 0.62.0

No changes in this release.

## 0.61.0

No changes in this release.

## 0.60.0

The same code as 0.49.0, released as 0.60.0 to match the [roadmap](https://github.com/maritonx/easy-cms/blob/main/docs/ROADMAP.md):
the names and shapes for 1.0. See the [upgrade guide](https://easy-cms-website.vercel.app/docs/upgrading).

## 0.49.0

No changes in this release.

## 0.48.0

No changes in this release.

## 0.47.4

No changes in this release.

## 0.47.3

No changes in this release.

## 0.47.2

No changes in this release.

## 0.47.1

No changes in this release.

## 0.47.0

No changes in this release.

## 0.46.0

No changes in this release.

## 0.45.0

No changes in this release.

## 0.44.0

No changes in this release.

## 0.43.0

No changes in this release.

## 0.42.0

No changes in this release.

## 0.41.0

No changes in this release.

## 0.40.0

No changes in this release.

## 0.39.0

No changes in this release.

## 0.38.0

No changes in this release.

## 0.37.2

No changes in this release.

## 0.37.1

No changes in this release.

## 0.37.0

No changes in this release.

## 0.36.1

No changes in this release.

## 0.36.0

No changes in this release.

## 0.35.0

No changes in this release.

## 0.34.0

No changes in this release.

## 0.33.0

No changes in this release.

## 0.32.0

No changes in this release.

## 0.31.0

No changes in this release.

## 0.30.0

No changes in this release.

## 0.29.0

No changes in this release.

## 0.28.0

No changes in this release.

## 0.27.0

No changes in this release.

## 0.26.0

No changes in this release.

## 0.25.0

No changes in this release.

## 0.24.0

No changes in this release.

## 0.23.0

No changes in this release.

## 0.22.2

No changes in this release.

## 0.22.1

### Patch Changes

- d742afc: Package READMEs: what each package does, how to install it with npm, pnpm, Yarn or Bun, a short example and links to its guide.

## 0.22.0

### Minor Changes

- 63995c6: npm, pnpm, Yarn and Bun.
  
  - `create-easy-cms --pm npm|pnpm|yarn|bun` picks the package manager; without it, the project's `packageManager` field, then its lockfile, then the one you ran it with (`pnpm create easy-cms`, `bun create easy-cms`…).
  - The next steps it prints use that package manager: `pnpm exec easy-cms migrate`, `yarn easy-cms migrate`, `bunx easy-cms migrate`, `bun run dev`.
  - With Yarn 2 or later it writes `.yarnrc.yml` with `nodeLinker: node-modules` (Plug'n'Play isn't supported).
  - When the package manager isn't installed it says how to get it, and prints the install commands.
  - Messages from core and the Nuxt module no longer assume npx.
  - The docs show every command for npm, pnpm, Yarn and Bun, and keep the one you pick.

## 0.21.0

No changes in this release.

## 0.20.1

No changes in this release.

## 0.20.0

No changes in this release.

## 0.19.0

No changes in this release.

## 0.18.0

No changes in this release.

## 0.17.0

No changes in this release.

## 0.16.1

No changes in this release.

## 0.16.0

No changes in this release.

## 0.15.0

No changes in this release.

## 0.14.0

No changes in this release.

## 0.13.1

No changes in this release.

## 0.13.0

No changes in this release.

## 0.12.0

No changes in this release.

## 0.11.0

No changes in this release.

## 0.10.0

No changes in this release.

## 0.9.1

No changes in this release.

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

## 0.2.0

### Minor Changes

- d626995: Standalone mode: `easy-cms serve` runs the admin and REST API as their own server (with `--watch` for development and `/healthz`), so Vite, React, Vue or static frontends can use Easy CMS as a backend. `create-easy-cms` sets one up in a new or empty directory, or with `--standalone`. The REST API supports CORS through the new `cors` config option; `createStandaloneHandler` is exported for Bun, Deno or Hono servers.

## 0.1.1

### Patch Changes

- 01f3816: - Next.js builds no longer trace the whole project into the server output: the config lookup and local upload storage mark their runtime paths with `turbopackIgnore`.
  - `create-easy-cms` and the "secret is required" error now say that the secret must be set in the production environment (Nuxt's production server does not read `.env`).

## 0.1.0

### Minor Changes

- 312df64: First release of Easy CMS: an embedded, code-first headless CMS for Nuxt and Next.js with an admin UI,
  typed Local API, REST API, SQLite and Postgres adapters, uploads, drafts, hooks and access control.
