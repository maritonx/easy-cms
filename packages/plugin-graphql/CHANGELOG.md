# @easy-cms/plugin-graphql

## 1.74.2

### Patch Changes

- @easy-cms/core@1.74.2

## 1.74.1

### Patch Changes

- Updated dependencies [63a3e36]
  - @easy-cms/core@1.74.1

## 1.74.0

### Minor Changes

- 5f691f2: Breaking changes to the experimental GraphQL plugin, before its names become stable ([upgrade guide](https://easycms.dev/docs/upgrading#v1-74)):
  
  - A list the reader may not see is null and leaves the rest of the answer: `posts` is `PostList`, was `PostList!`.
  - A relationship to several collections has a type, `{ relationTo id value }` with `value` a union, and an input. Both were `JSON`.
  - `transition<Type>` takes the transition's name as an enum.
  - Adding a collection never renames a type: a name in use stops the app, where it got a number.
  - The app doesn't start with a slug or option that doesn't exist, or with a mistake in `extend`, which may no longer replace a field.

### Patch Changes

- 0d78f3b: Fixes for the GraphQL plugin:
  
  - With graphql 17, types made in `easy-cms.config.ts` for `extend` broke the whole API ("multiple types named Int") under `easy-cms serve` and in `easy-cms generate:graphql`: the config file and the plugin got two copies of graphql.
  - A mistake in a request (syntax, an unknown field, a wrong or missing variable) has the code `BAD_USER_INPUT` and says what is wrong. Wrong variables were answered as `INTERNAL_SERVER_ERROR`, hidden in production and logged as an error of the server.
  - `updateUser` takes `currentPassword` and `currentCode`, so people can change their own password or email.
  - A group whose fields are all hidden is left out; it made every request fail.
  - A null in `where`, such as `AND: null`, is refused by name.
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

### Patch Changes

- Updated dependencies [677416a]
- Updated dependencies [a5e039c]
  - @easy-cms/core@1.69.0

## 1.68.0

### Patch Changes

- da3c8a6: Security hardening from a review against OWASP ASVS 5.0: update when you can. What you may notice:
  
  - An API key needs **update** on a collection to run its state transitions and actions, also those with an `access` of their own.
  - A transition with its own `access` works only on documents its user may read. Its answer leaves out fields they may not read, and `transitionHistory` tells visitors and site members no names or form values.
  - `create` access of media fields applies to uploads too.
  - Failed sign-ins are also counted per network and per account, and an IPv6 /64 counts as one client.
  - A connection in Integrations asks for its secrets again when its address changes. Integrations mark such fields with `destination: true` (the default for `type: 'url'`).
  - A GraphQL list counts for at least 10 documents towards `limits.documents`.
  - Password links stop working when the account's email changes, and logs leave out the values of failed queries.
- Updated dependencies [f09e747]
- Updated dependencies [179e9b1]
- Updated dependencies [da3c8a6]
- Updated dependencies [0217035]
  - @easy-cms/core@1.68.0

## 1.67.0

### Patch Changes

- 21410a9: Security fixes: update as soon as you can. A security advisory with the details follows this release. What you may notice: only staff can read form submissions, not site members (`auth.members`); GraphQL queries of more than 10,000 tokens are refused; bulk operations still running during the update stop and have to be started again; and the first time single sign-on matches a site member by email, the password the account had is removed.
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

### Patch Changes

- @easy-cms/core@1.64.0

## 1.63.0

### Patch Changes

- @easy-cms/core@1.63.0

## 1.62.0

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

### Minor Changes

- f55572a: Computed fields (ADR-0075, #510): `computed: { mode, deps, compute }` on a field works its value out from the fields beside it. `stored` values are worked out on every save and written to a column (filter, sort and index them); `virtual` ones are worked out when read and can't be filtered or sorted by. Values sent for them are dropped. The admin shows them read-only and updates them while editors type, from `POST …/compute` (`cms.compute`, `cms.computeGlobal`). `easy-cms recompute <collection>` (`cms.recompute`) works stored values out again after a formula changes, and `migrate:create` reminds you when a migration adds one. GraphQL inputs and MCP tools leave computed fields out.
- 8bba1f1: State machines (ADR-0076, #511): `stateMachine: { initial, states, transitions }` on a collection adds a state field and one action per transition. `cms.transition()` (also `POST …/<id>/transitions/<name>`, GraphQL `transition<Type>` and an MCP tool) checks the state it starts from, `access`, `requires` and `guard`, runs `before`, and writes with compare and set, so of two concurrent transitions one wins (409). States can `lock` fields; the state changes only through transitions. Each transition is recorded (`cms.transitionHistory`, shown in the edit page's side panel), and its `effect` runs after commit, retried by `runJobs` until it succeeds. Actions get `disabled`: a button greyed out with a reason.
- 8901930: `$me`, `$now`, `$today`, `$startOfWeek` and `$startOfMonth` in a `where` (ADR-0078, #526): the server puts in the user who asks and the start of the day, week (Monday) or month in `timeZone`, wherever a `where` goes (Local API, REST, GraphQL, realtime, `read` access that returns a `where`, the admin's views). One saved view, such as "Mine, closing from today", shows each user their own documents. Without a user, `equals`/`in` on `$me` match nothing. GraphQL's `DateTime` takes the time names in filters (writing one to a document still fails as an invalid date). In the admin, such conditions read in words on their chips ("Owner is me", "Close date from today") and the filter panel keeps them as they are.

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

### Patch Changes

- Updated dependencies [8f795b6]
  - @easy-cms/core@1.55.0

## 1.54.0

### Patch Changes

- @easy-cms/core@1.54.0

## 1.53.0

### Patch Changes

- @easy-cms/core@1.53.0

## 1.52.2

### Patch Changes

- Updated dependencies [dcd3c84]
  - @easy-cms/core@1.52.2

## 1.52.1

### Patch Changes

- @easy-cms/core@1.52.1

## 1.52.0

### Patch Changes

- Updated dependencies [c3ff9ab]
  - @easy-cms/core@1.52.0

## 1.51.0

### Patch Changes

- Updated dependencies [4b45bee]
  - @easy-cms/core@1.51.0

## 1.50.0

### Patch Changes

- Updated dependencies [53cd63a]
- Updated dependencies [016188f]
  - @easy-cms/core@1.50.0

## 1.49.0

### Patch Changes

- Updated dependencies [5a1ae83]
  - @easy-cms/core@1.49.0

## 1.48.0

### Patch Changes

- Updated dependencies [4b8f02c]
  - @easy-cms/core@1.48.0

## 1.47.0

### Patch Changes

- Updated dependencies [9e23a9e]
  - @easy-cms/core@1.47.0

## 1.46.1

### Patch Changes

- @easy-cms/core@1.46.1

## 1.46.0

### Patch Changes

- Updated dependencies [04e00e5]
  - @easy-cms/core@1.46.0

## 1.45.0

### Patch Changes

- @easy-cms/core@1.45.0

## 1.44.0

### Patch Changes

- Updated dependencies [b765b61]
- Updated dependencies [fb5f6e9]
  - @easy-cms/core@1.44.0

## 1.43.1

### Patch Changes

- @easy-cms/core@1.43.1

## 1.43.0

### Patch Changes

- Updated dependencies [b1f8284]
  - @easy-cms/core@1.43.0

## 1.42.1

### Patch Changes

- Updated dependencies [eede511]
  - @easy-cms/core@1.42.1

## 1.42.0

### Patch Changes

- Updated dependencies [020e266]
  - @easy-cms/core@1.42.0

## 1.41.0

### Patch Changes

- Updated dependencies [5390273]
- Updated dependencies [45216de]
- Updated dependencies [51c7646]
- Updated dependencies [d50e7b5]
  - @easy-cms/core@1.41.0

## 1.40.0

### Patch Changes

- Updated dependencies [1c56981]
  - @easy-cms/core@1.40.0

## 1.39.1

### Patch Changes

- Updated dependencies [2f7e8f6]
  - @easy-cms/core@1.39.1

## 1.39.0

### Patch Changes

- @easy-cms/core@1.39.0

## 1.38.0

### Patch Changes

- @easy-cms/core@1.38.0

## 1.37.0

### Patch Changes

- @easy-cms/core@1.37.0

## 1.36.0

### Patch Changes

- Updated dependencies [d5bdd31]
  - @easy-cms/core@1.36.0

## 1.35.1

### Patch Changes

- @easy-cms/core@1.35.1

## 1.35.0

### Patch Changes

- Updated dependencies [1b9b334]
- Updated dependencies [512a515]
  - @easy-cms/core@1.35.0

## 1.34.0

### Patch Changes

- Updated dependencies [a0a323f]
  - @easy-cms/core@1.34.0

## 1.33.0

### Patch Changes

- Updated dependencies [69417d3]
- Updated dependencies [6098969]
  - @easy-cms/core@1.33.0

## 1.32.0

### Patch Changes

- Updated dependencies [b87b819]
- Updated dependencies [4e7b5ac]
  - @easy-cms/core@1.32.0

## 1.31.0

### Patch Changes

- Updated dependencies [c1ef8a3]
- Updated dependencies [d526159]
  - @easy-cms/core@1.31.0

## 1.30.1

### Patch Changes

- Updated dependencies [4cee21d]
  - @easy-cms/core@1.30.1

## 1.30.0

### Patch Changes

- Updated dependencies [4144399]
  - @easy-cms/core@1.30.0

## 1.29.0

### Patch Changes

- 644078b: Relationships to several collections: `{ name: 'link', type: 'relationship', to: ['posts', 'pages'] }` stores `{ relationTo, value }` (a list with `hasMany`), populates each value from its own collection with its access, and types it as a union told apart by `relationTo`. Filter with `'link.pages': { in: [3] }`, `link.relationTo` or `link.value`. In the admin, the picker switches collections beside the search, chips and columns show "Page · About", and the filter panel offers each collection. `filterOptions` gets `relationTo`. A relationship that gets more collections keeps its links: the migration assigns them to the first collection in `to` (#327).
- Updated dependencies [644078b]
  - @easy-cms/core@1.29.0

## 1.28.0

### Patch Changes

- Updated dependencies [8a8bf1f]
  - @easy-cms/core@1.28.0

## 1.27.0

### Patch Changes

- Updated dependencies [f79a029]
  - @easy-cms/core@1.27.0

## 1.26.0

### Patch Changes

- Updated dependencies [dfd3ee1]
- Updated dependencies [47fd251]
  - @easy-cms/core@1.26.0

## 1.25.1

### Patch Changes

- @easy-cms/core@1.25.1

## 1.25.0

### Patch Changes

- Updated dependencies [72b1b40]
  - @easy-cms/core@1.25.0

## 1.24.0

### Patch Changes

- Updated dependencies [4871aef]
  - @easy-cms/core@1.24.0

## 1.23.1

### Patch Changes

- @easy-cms/core@1.23.1

## 1.23.0

### Patch Changes

- Updated dependencies [bc56e54]
- Updated dependencies [5e7e8ab]
  - @easy-cms/core@1.23.0

## 1.22.0

### Patch Changes

- Updated dependencies [c3447d9]
  - @easy-cms/core@1.22.0

## 1.21.0

### Patch Changes

- Updated dependencies [8138132]
  - @easy-cms/core@1.21.0

## 1.20.1

### Patch Changes

- @easy-cms/core@1.20.1

## 1.20.0

### Patch Changes

- Updated dependencies [58aeb46]
  - @easy-cms/core@1.20.0

## 1.19.0

### Patch Changes

- Updated dependencies [abeb6ff]
  - @easy-cms/core@1.19.0

## 1.18.0

### Patch Changes

- Updated dependencies [f1be781]
  - @easy-cms/core@1.18.0

## 1.17.0

### Patch Changes

- Updated dependencies [c52bb47]
  - @easy-cms/core@1.17.0

## 1.16.0

### Patch Changes

- Updated dependencies [2ce3b98]
- Updated dependencies [ac40820]
  - @easy-cms/core@1.16.0

## 1.15.1

### Patch Changes

- Updated dependencies [232d53f]
- Updated dependencies [d2e2d47]
  - @easy-cms/core@1.15.1

## 1.15.0

### Patch Changes

- Updated dependencies [fed09f5]
  - @easy-cms/core@1.15.0

## 1.14.0

### Patch Changes

- @easy-cms/core@1.14.0

## 1.13.0

### Patch Changes

- @easy-cms/core@1.13.0

## 1.12.0

### Patch Changes

- Updated dependencies [6aaad95]
  - @easy-cms/core@1.12.0

## 1.11.0

### Patch Changes

- Updated dependencies [0cd7227]
  - @easy-cms/core@1.11.0

## 1.10.0

### Patch Changes

- Updated dependencies [4007cfe]
  - @easy-cms/core@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [15a201a]
  - @easy-cms/core@1.9.0

## 1.8.0

### Patch Changes

- Updated dependencies [26fa06b]
  - @easy-cms/core@1.8.0

## 1.7.1

### Patch Changes

- @easy-cms/core@1.7.1

## 1.7.0

### Patch Changes

- Updated dependencies [1bd5e2d]
  - @easy-cms/core@1.7.0

## 1.6.0

### Patch Changes

- 35d25ea: JSON logs and request ids. `logs: { format: 'json' }` (or `EASY_CMS_LOG_FORMAT=json`) writes one JSON object per line: `time`, `level`, `message`, the `requestId`, and `error` with its stack. Every API response has an `X-Request-Id` header, keeping a plain one from the load balancer, and with JSON logs every request gets a line with method, path, status and duration (`logs.requests: false` turns that off). Each run of the background jobs logs with its own `runId`. `easy-cms serve` follows the setting. The `Logger` methods take optional details, and `jsonLogger()` is exported; the readable default prints an error's stack under its line.
- Updated dependencies [35d25ea]
  - @easy-cms/core@1.6.0

## 1.5.0

### Patch Changes

- @easy-cms/core@1.5.0

## 1.4.3

### Patch Changes

- @easy-cms/core@1.4.3

## 1.4.2

### Patch Changes

- Updated dependencies [e34f015]
  - @easy-cms/core@1.4.2

## 1.4.1

### Patch Changes

- Updated dependencies [2d3425d]
  - @easy-cms/core@1.4.1

## 1.4.0

### Patch Changes

- Updated dependencies [234a6ae]
  - @easy-cms/core@1.4.0

## 1.3.0

### Patch Changes

- Updated dependencies [c16df9c]
  - @easy-cms/core@1.3.0

## 1.2.1

### Patch Changes

- Updated dependencies [b7657fe]
  - @easy-cms/core@1.2.1

## 1.2.0

### Patch Changes

- @easy-cms/core@1.2.0

## 1.1.0

### Minor Changes

- 063a540: Required fields inside groups and array rows are now non-null in create inputs, as at the top level, so generated types match what the server accepts. Where a group or row has required fields, its create input is a new type named `…CreateInput` (e.g. `PostLinksRowCreateInput`); update and global inputs keep their names and stay optional, since drafts may leave required fields empty.

### Patch Changes

- @easy-cms/core@1.1.0

## 1.0.1

### Patch Changes

- Updated dependencies [d7ce392]
  - @easy-cms/core@1.0.1

## 1.0.0

### Patch Changes

- Updated dependencies [0e7d00a]
  - @easy-cms/core@1.0.0

## 1.0.0-rc.0

### Patch Changes

- Updated dependencies [0e7d00a]
  - @easy-cms/core@1.0.0-rc.0

## 0.68.5

### Patch Changes

- @easy-cms/core@0.68.5

## 0.68.4

### Patch Changes

- @easy-cms/core@0.68.4

## 0.68.3

### Patch Changes

- @easy-cms/core@0.68.3

## 0.68.2

### Patch Changes

- @easy-cms/core@0.68.2

## 0.68.1

### Patch Changes

- @easy-cms/core@0.68.1

## 0.68.0

### Minor Changes

- 4045fe8: `graphql` is now a peer dependency (16 or 17) instead of a dependency, so the plugin and the graphql-js objects you pass to `extend` are always the same copy; with two copies graphql-js refuses the schema. npm, pnpm and Bun install it for you; with Yarn, run `yarn add graphql`. The tests now run with graphql 16 and with 17.

### Patch Changes

- @easy-cms/core@0.68.0

## 0.67.2

### Patch Changes

- @easy-cms/core@0.67.2

## 0.67.1

### Patch Changes

- @easy-cms/core@0.67.1

## 0.67.0

### Patch Changes

- Updated dependencies [5742428]
  - @easy-cms/core@0.67.0

## 0.66.1

### Patch Changes

- @easy-cms/core@0.66.1

## 0.66.0

### Patch Changes

- Updated dependencies [b5390b6]
  - @easy-cms/core@0.66.0

## 0.65.0

### Minor Changes

- eb1dd41: Operations (#101):
  
  - GraphQL introspection is off in production by default (`introspection: true` to keep it); `easy-cms generate:graphql` still writes the schema.
  - `backups.encryptionKey` encrypts backup files (AES-256-GCM, `.db.gz.enc`); admin downloads are decrypted and `easy-cms backup:decrypt <file>` decrypts one by hand. A backup storage with public URLs logs a warning; `create-easy-cms` adds `backups/` to `.gitignore`.
  - SMTP on port 587 requires STARTTLS (`requireTLS`, shown in the admin's Email settings).
  - Without the audit log, failed sign-ins are written to the server log; each audit check logs its last id there too.
  - Forms without a client IP share one rate limit of ten times `max`, instead of none.

### Patch Changes

- Updated dependencies [eb1dd41]
  - @easy-cms/core@0.65.0

## 0.64.0

### Patch Changes

- Updated dependencies [42b3c86]
  - @easy-cms/core@0.64.0

## 0.63.0

### Patch Changes

- Updated dependencies [1ea78b2]
  - @easy-cms/core@0.63.0

## 0.62.0

### Patch Changes

- Updated dependencies [3530913]
  - @easy-cms/core@0.62.0

## 0.61.0

### Patch Changes

- Updated dependencies [3a8422c]
  - @easy-cms/core@0.61.0

## 0.60.0

The same code as 0.49.0, released as 0.60.0 to match the [roadmap](https://github.com/maritonx/easy-cms/blob/main/docs/ROADMAP.md):
the names and shapes for 1.0. See the [upgrade guide](https://easy-cms-website.vercel.app/docs/upgrading).

## 0.49.0

### Patch Changes

- Updated dependencies [ee496b4]
  - @easy-cms/core@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [db47c50]
  - @easy-cms/core@0.48.0

## 0.47.4

### Patch Changes

- 76e22e3: Security fixes:
  
  - Site members never read drafts, through any API (the Local API now applies the rule REST already had).
  - A sign-up for an account still waiting for its email takes the new password and sends a new link; signing in with a provider confirms such an account and drops the password set before. Email confirmation links work once.
  - Only system admins unlink someone else's single sign-on account.
  - Request bodies sent without a length are refused once past the limit, instead of being read whole first. Endpoints get `req.text()` for raw bodies (at most 1 MB).
  - Upload from URL also refuses IPv4 addresses inside IPv6 (NAT64, `::a.b.c.d`) that are private.
  - Shop: changing an order's status (paid, sent, cancelled, refunded) needs update access to the order.
  - Multi-tenant: a tenant's admins can't add site members or people with access to all tenants to it; adding someone who already has an account answers as for someone new and emails them.
- Updated dependencies [76e22e3]
  - @easy-cms/core@0.47.4

## 0.47.3

### Patch Changes

- @easy-cms/core@0.47.3

## 0.47.2

### Patch Changes

- Updated dependencies [43833ab]
  - @easy-cms/core@0.47.2

## 0.47.1

### Patch Changes

- @easy-cms/core@0.47.1

## 0.47.0

### Patch Changes

- Updated dependencies [203e359]
  - @easy-cms/core@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [6938928]
  - @easy-cms/core@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [56a926b]
  - @easy-cms/core@0.45.0

## 0.44.0

### Patch Changes

- 40bd4bc: New plugin: `@easy-cms/plugin-multi-tenant`, several sites or clients in one CMS. A `tenants` collection, a `tenant` on the documents of the collections you name, members with a role in each tenant (Settings → Members), globals with a value per tenant, a tenant switcher in the admin, frontends that name their tenant by header, `?tenant=` or domain, API keys that keep their tenant, and `easy-cms tenants:assign`. New guide: Multi-tenant.
  
  The core gains what it is built on, for other uses too: `onRequest` in the config gives each request a `context` (and may change its user), which access rules, hooks, `filterOptions` and the Local API (`context`, `cms.forRequest(request)`) receive; `scoped` users and `isSystemAdmin()`; globals with a value per `scope`; `uniqueWithin` on any unique field, with a unique index per scope; and `admin.switcher`.
  
  The SEO plugin's sitemap and llms.txt read in the request's context (e.g. the tenant of the domain); `sitemap()`, `sitemapXml()`, `llmsTxt()` and `llmsFullTxt()` take a `context`.
  
  Projects with the nested-docs plugin get a unique index on `(parent, slug)`: create a migration (`easy-cms migrate:create`) before deploying.
- Updated dependencies [40bd4bc]
  - @easy-cms/core@0.44.0

## 0.43.0

### Minor Changes

- 425ce7c: New plugin: a GraphQL API at `/api/cms/graphql`. A type, queries and mutations for every collection and global, through the Local API with the same access rules as REST (sessions, Bearer tokens, API keys); typed `where` and `sort`, locales and drafts; relationships loaded in batches; limits on depth (7) and documents per request (2000); `extend` for your own queries, mutations and fields; `easy-cms generate:graphql` for codegen; GraphiQL outside production. New guide: GraphQL.

### Patch Changes

- @easy-cms/core@0.43.0
