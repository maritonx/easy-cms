# @easy-cms/richtext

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

No changes in this release.

## 1.70.0

No changes in this release.

## 1.69.1

No changes in this release.

## 1.69.0

No changes in this release.

## 1.68.0

No changes in this release.

## 1.67.0

No changes in this release.

## 1.66.0

No changes in this release.

## 1.65.0

No changes in this release.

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

No changes in this release.

## 1.58.0

No changes in this release.

## 1.57.3

No changes in this release.

## 1.57.2

No changes in this release.

## 1.57.1

No changes in this release.

## 1.57.0

No changes in this release.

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

### Minor Changes

- 4144399: Blocks between paragraphs of rich text: `richText.blocks` (a card, a callout, a video) are stored as `{ type: 'block', attrs: { blockType, id, fields } }`. Their fields are validated with errors at `body.<id>.<field>`, field access applies, and relationships in them populate to `depth`. In the editor, "Insert block" or `/` on an empty line adds one; it shows as a card edited in a side panel, whose text `admin.summary` can set (a server function or a custom element). `renderRichText` and `renderMarkdown` take `blocks` renderers, typed with `RichTextBlocks<typeof config, 'posts', 'body'>`; `generate:types` writes `PostBodyBlock` (#328).

## 1.29.0

No changes in this release.

## 1.28.0

No changes in this release.

## 1.27.0

No changes in this release.

## 1.26.0

### Patch Changes

- dfd3ee1: Rich text links to documents, kept by id (#326). The editor's link button links to a web address
  or to a document of a collection with a `preview` URL; the link mark stores
  `doc: { relationTo, value }` and no URL. Reads at `depth` 1 or more fill in `href` with the
  document's URL as it is now, so links follow a document whose slug or path changes, and a deleted
  or unreadable document leaves plain text. Saving checks the document exists and its collection
  has a `preview`.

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

No changes in this release.

## 1.18.0

No changes in this release.

## 1.17.0

No changes in this release.

## 1.16.0

No changes in this release.

## 1.15.1

No changes in this release.

## 1.15.0

No changes in this release.

## 1.14.0

### Minor Changes

- b6903e8: Tables in rich text. The admin's editor inserts a table with a header row, and while the cursor is in one, adds and deletes rows and columns (cells can't be merged). `renderRichText` renders tables with their header rows in `<thead>`, `renderMarkdown` writes GFM tables (a cell's paragraphs joined with `<br>`), and `richTextToPlainText` puts each cell on a line of its own. Search adapters index the text in tables.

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

No changes in this release.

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

No changes in this release.

## 0.21.0

No changes in this release.

## 0.20.1

No changes in this release.

## 0.20.0

No changes in this release.

## 0.19.0

No changes in this release.

## 0.18.0

### Minor Changes

- b0bfcad: SEO for AI search and assistants.
  
  - **AI crawlers:** `robotsTxt({ ai: { training: false } })` keeps AI training crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot…) out while AI search (OAI-SearchBot, Claude-SearchBot, PerplexityBot) and assistants opening a page for someone may still read and cite your pages. Each group (`training`, `search`, `user`) can be set; all are allowed by default. `rules` adds other crawlers, and `AI_CRAWLERS` lists the known ones.
  - **llms.txt:** `llmsTxt(cms)` writes a short Markdown index of the site (llmstxt.org) from the same pages as the sitemap, and `llmsFullTxt(cms)` the Markdown of every page in one file. Set the title, summary and links to Markdown pages with the plugin's `llms` option.
  - **Markdown pages:** `docMarkdown(cms, { collection, doc })` renders a document as Markdown (title, description, dates, rich text, long text and the text in blocks), for routes like `/posts/hello.md`; `markdown` in the plugin's options writes your own per collection. `@easy-cms/richtext` has `renderMarkdown()`.
  - **IndexNow:** `indexNow: { key }` tells Bing and other IndexNow search engines about pages as they are published, changed, unpublished or deleted, in batches and only for public https addresses. `indexNowKeyFile()` serves the key file in Nuxt and Next.js apps.
  - The standalone server also serves `/llms.txt`, `/llms-full.txt` and the IndexNow key file.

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

No changes in this release.

## 0.1.1

No changes in this release.

## 0.1.0

### Minor Changes

- 312df64: First release of Easy CMS: an embedded, code-first headless CMS for Nuxt and Next.js with an admin UI,
  typed Local API, REST API, SQLite and Postgres adapters, uploads, drafts, hooks and access control.
