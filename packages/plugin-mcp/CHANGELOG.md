# @easy-cms/plugin-mcp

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

- b0bc664: The MCP server's built-in notes ask the assistant not to make up facts: when a tool needs one it wasn't given, such as the reason for closing a ticket, it should ask first.
- @easy-cms/core@1.73.1

## 1.73.0

### Minor Changes

- 4a2c6e9: Breaking for the experimental MCP plugin: `schedule_` answers with the document's id as `id` and the job's as `job` (`id` was the job's).
  
  New tools `list_schedule_` and `cancel_schedule_` show and cancel the times set for a document, for keys that may publish. Next to its answer, `update_` on a published document says that the published version is still on the site, and `transition_` says what it saved in the document's history.
- 06f9f10: Breaking for the experimental MCP plugin: `schedule_` refuses a time without its time zone, which was read in the server's. The tools also say more: which fields have a value per language, the fields each transition takes and which are required, and the file types `upload_media` accepts.
- 62070a4: Breaking changes to the experimental MCP plugin, before its names become stable:
  
  - An argument or field that a tool doesn't have is refused by name; it was ignored, and the call answered as if it had worked. `status` is refused too, saying that `publish_` sets it.
  - `upload_media` takes the file as `base64` (was `data`) and the media document's fields in `data` (`alt` was an argument of its own), with `locale`.
  - The app doesn't start when `collections` or `globals` names one that doesn't exist, or when two tools would share a name. List `mcpPlugin()` after the plugins that add collections or globals.
  - `buildTools`, `Tool` and `ToolOptions` are no longer exported.
  
  New: each tool tells the client whether it only reads, and whether it may change what visitors see or lose something (`readOnlyHint`, `destructiveHint`).

### Patch Changes

- 133a608: An error of the server itself in an MCP tool (a database that doesn't answer, a bug in a hook) is logged, and in production the assistant no longer sees its text, which could hold addresses or credentials. `upload_media` takes files up to `upload.maxFileSize`, as its description says: anything over about 3 MB was refused. The server tells clients the plugin's version, not `1.0.0`.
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

- Updated dependencies [f09e747]
- Updated dependencies [179e9b1]
- Updated dependencies [da3c8a6]
- Updated dependencies [0217035]
  - @easy-cms/core@1.68.0

## 1.67.0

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

### Minor Changes

- 969e38c: A `join` field lists, on a document's page, the documents of another collection whose relationship points at it: a deal's activities, an order's lines (ADR-0082).
  
  ```ts
  { name: 'activities', type: 'join', collection: 'activities', on: 'deal' }
  ```
  
  - **Reads:** `findById` and `GET <api>/<collection>/<id>` at depth ≥ 1 give `{ docs, hasNextPage, totalDocs }`.
    - The documents are newest first (`sort`, default `-createdAt`) and up to `limit` (default 10).
    - They are read as the caller, with the other collection's `read` access, so `totalDocs` counts only what the caller may see.
    - `find` and lists don't fill it.
  - **Writes and queries:** it stores nothing. Values sent for it are dropped, and filtering or sorting by it is refused.
  - **Config check:** only a collection's top-level fields can be joins. `on` must be a top-level, unlocalized relationship of `collection` that points at this collection only.
  - **Admin:** it shows as a list in the form, with **Create** (`on` filled in) and **See all**.
  - **Lists:** the list page now reads `?where[<field>][<op>]=` from the URL as filters, as the REST API does.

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

- 4144399: Blocks between paragraphs of rich text: `richText.blocks` (a card, a callout, a video) are stored as `{ type: 'block', attrs: { blockType, id, fields } }`. Their fields are validated with errors at `body.<id>.<field>`, field access applies, and relationships in them populate to `depth`. In the editor, "Insert block" or `/` on an empty line adds one; it shows as a card edited in a side panel, whose text `admin.summary` can set (a server function or a custom element). `renderRichText` and `renderMarkdown` take `blocks` renderers, typed with `RichTextBlocks<typeof config, 'posts', 'body'>`; `generate:types` writes `PostBodyBlock` (#328).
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

### Minor Changes

- 47fd251: A `ui` field (#325): a component in the edit form that stores nothing, such as a calculator, a
  preview or a button. `{ name: 'readingTime', type: 'ui', admin: { component: 'acme-reading-time' } }`
  has no column and is left out of the API, validation, MCP and the generated types; it is placed
  like any field (in `admin.layout`, groups, array rows, blocks and the side panel, with
  `admin.condition`) and its component gets the edit page's state. Without a `label` the component
  shows alone. Value options on it are refused, and a group or array needs a stored field beside it.
  The standalone example shows a post's reading time with one.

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

- bc819b3: In a collection or global with drafts but without versions, `update_*` now tells the assistant that changing a published document takes it off the site until it is published again (it said the live version stays, which is only true with `versions`). Every tool is now tested through the MCP SDK client, along with clients on protocol versions back to 2024-11-05; `@modelcontextprotocol/sdk` 1.32.1 or later is required.
- @easy-cms/core@0.68.1

## 0.68.0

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

- Updated dependencies [76e22e3]
  - @easy-cms/core@0.47.4

## 0.47.3

### Patch Changes

- @easy-cms/core@0.47.3

## 0.47.2

### Patch Changes

- 73a2ef0: Needs `@modelcontextprotocol/sdk` 1.31.0 or newer, which fixes an advisory where the OAuth client could send credentials to an authorization server chosen by the MCP server (GHSA-6qxp-vccf-f47h). The Next.js starter template now asks for Next.js 16.3.8 or newer.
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

### Patch Changes

- @easy-cms/core@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [4afac22]
  - @easy-cms/core@0.42.0

## 0.41.0

### Patch Changes

- Updated dependencies [7a43c55]
  - @easy-cms/core@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [e24dbd1]
  - @easy-cms/core@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [72758f0]
  - @easy-cms/core@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [5a71c12]
  - @easy-cms/core@0.38.0

## 0.37.2

### Patch Changes

- Updated dependencies [63f0116]
  - @easy-cms/core@0.37.2

## 0.37.1

### Patch Changes

- @easy-cms/core@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies [cbf800c]
  - @easy-cms/core@0.37.0

## 0.36.1

### Patch Changes

- @easy-cms/core@0.36.1

## 0.36.0

### Patch Changes

- Updated dependencies [7fbd37e]
  - @easy-cms/core@0.36.0

## 0.35.0

### Patch Changes

- Updated dependencies [892f6cf]
  - @easy-cms/core@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [f3c65cd]
- Updated dependencies [3e33a26]
  - @easy-cms/core@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies [a26533e]
  - @easy-cms/core@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [281435f]
  - @easy-cms/core@0.32.0

## 0.31.0

### Patch Changes

- Updated dependencies [36fc19b]
  - @easy-cms/core@0.31.0

## 0.30.0

### Patch Changes

- Updated dependencies [f9d5512]
  - @easy-cms/core@0.30.0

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

## 0.28.0

### Patch Changes

- Updated dependencies [479e17a]
  - @easy-cms/core@0.28.0

## 0.27.0

### Patch Changes

- Updated dependencies [ffa2f84]
  - @easy-cms/core@0.27.0

## 0.26.0

### Patch Changes

- Updated dependencies [bcf3c0c]
  - @easy-cms/core@0.26.0

## 0.25.0

### Patch Changes

- Updated dependencies [434599a]
  - @easy-cms/core@0.25.0

## 0.24.0

### Patch Changes

- Updated dependencies [230a347]
  - @easy-cms/core@0.24.0

## 0.23.0

### Minor Changes

- 0107902: Image galleries: upload fields with several files.
  
  - **`upload` with `hasMany: true`** keeps several files in the order editors arrange them, e.g. a gallery on a post. In the admin editors drop several files at once, pick several from the media library, drag them into order (or use the arrow buttons) and remove them. Reads return the media documents in order; it can be `localized`, and queries like `where: { gallery: { in: [id] } }` work. Needs a migration for the new field.
  - **`mimeTypes`** on upload fields, e.g. `['image/*']`: the media picker offers only those files, and saving refuses others ("must be an image").
  - **`minRows` / `maxRows`** on upload and relationship fields with `hasMany`.
  - An empty list now counts as fewer than `minRows` (arrays and blocks too); drafts may still be incomplete.

### Patch Changes

- Updated dependencies [0107902]
  - @easy-cms/core@0.23.0

## 0.22.2

### Patch Changes

- @easy-cms/core@0.22.2

## 0.22.1

### Patch Changes

- d742afc: Package READMEs: what each package does, how to install it with npm, pnpm, Yarn or Bun, a short example and links to its guide.
- Updated dependencies [d742afc]
  - @easy-cms/core@0.22.1

## 0.22.0

### Patch Changes

- Updated dependencies [63995c6]
  - @easy-cms/core@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies [0e69436]
  - @easy-cms/core@0.21.0

## 0.20.1

### Patch Changes

- @easy-cms/core@0.20.1

## 0.20.0

### Patch Changes

- Updated dependencies [b7564cb]
  - @easy-cms/core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [34d5e66]
  - @easy-cms/core@0.19.0

## 0.18.0

### Patch Changes

- @easy-cms/core@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [0507a14]
  - @easy-cms/core@0.17.0

## 0.16.1

### Patch Changes

- Updated dependencies [8b14b83]
  - @easy-cms/core@0.16.1

## 0.16.0

### Minor Changes

- e6e4abb: New: `@easy-cms/plugin-mcp`, an MCP server (Streamable HTTP, stateless) at `<api>/mcp` for AI assistants such as Claude, Cursor and VS Code. Assistants connect with an API key and get tools for exactly what it allows: find, get, create, update, delete, publish, schedule and upload for each collection, and read, update and publish for globals. Collections with drafts are always saved as drafts; only the publish tool puts them live. Rich text accepts plain text, and uploads come as base64.

### Patch Changes

- @easy-cms/core@0.16.0
