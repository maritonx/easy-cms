# Fields

::: info What you'll learn
Every field type, its options, what it looks like in the admin, and how it is stored.

**Before this page:** [Configuration](./configuration).
:::

Every field has a `name` and a `type`. Common options:

| Option | |
|---|---|
| `label` | String or `{ en, th }`. Defaults to the humanized name. |
| `required` | Must have a value (skipped while saving a [draft](./drafts)). |
| `defaultValue` | Used when creating a document without this field. |
| `unique` | No two documents may share the value. Top-level fields only: inside a group, array or block it is ignored, and the config check warns. |
| `index` | Create a database index. |
| `validate` | `(value, { data, operation }) => true \| 'error message'`, may be async. |
| `access` | `{ read, create, update }` field-level [access](./access-control#field-access). |
| `hidden` | Stored, but never returned by the API nor accepted as input. |
| `localized` | One value per locale; see [Localization](./localization). |
| `admin` | How the admin shows it: `{ position: 'sidebar' }` puts it in the edit page's side panel (for top-level fields such as a category, tags or a date); `{ component, after }` are [admin components](./plugins#admin-components) instead of the input, and below the field. |

## Types

| Type | Value | Options |
|---|---|---|
| `text` | `string` | `minLength`, `maxLength` |
| `textarea` | `string` | `minLength`, `maxLength` |
| `email` | `string`, stored lowercase | |
| `number` | `number` | `min`, `max` |
| `boolean` | `boolean` | |
| `date` | ISO 8601 `string` (accepts `Date`) | |
| `select` | one of the options, or an array with `hasMany` | `options`, `hasMany` |
| `slug` | URL-safe `string`, unique in the collection | `from` |
| `json` | any JSON value | |
| `richText` | Tiptap JSON document | see [Rich text](./rich-text) |
| `upload` | id of a `media` document, or an array with `hasMany` | `hasMany`, `mimeTypes`: see [Uploads](./uploads#several-files-galleries) |
| `relationship` | id(s) of documents in another collection, or `{ relationTo, value }` for several | `to`, `hasMany`, `minRows`, `maxRows` |
| `array` | list of rows, each with an `id` and sub-fields | `fields`, `minRows`, `maxRows` |
| `group` | nested object | `fields` |
| `blocks` | list of rows of different kinds, each with `id` and `blockType` | `blocks`, `minRows`, `maxRows` |
| `ui` | none: a component in the edit form | `admin.component` (required), see [ui](#ui) |
| `join` | on single reads: the documents of another collection pointing here | `collection`, `on`, `sort`, `limit`, see [join](#join) |

### select

```ts
{ name: 'kind', type: 'select', options: ['news', { label: { en: 'Blog', th: 'บล็อก' }, value: 'blog' }] }
{ name: 'tags', type: 'select', options: ['vue', 'react'], hasMany: true }
```

### slug

```ts
{ name: 'slug', type: 'slug', from: 'title' }
```

Filled from `title` when empty. Letters of any script are kept (`สวัสดี ชาวโลก` →
`สวัสดี-ชาวโลก`); duplicates get `-2`, `-3`. Changing the title later does not change the slug.

`uniqueWithin: 'parent'` makes slugs unique only among documents with the same value of another
field, e.g. pages under the same parent (as the [nested pages](./nested-docs) plugin does).

### relationship

```ts
{ name: 'author', type: 'relationship', to: 'users' }
{ name: 'related', type: 'relationship', to: 'posts', hasMany: true }
```

In the admin the field searches the other collection as you type, 10 results at a time with
**Show more** for the next 10; with nothing typed, the documents you picked recently in that
collection come first (kept in the browser; not for fields with `filterOptions`).

Ids are checked to exist when saving. Reads populate related documents to `depth` levels
(default 1, max 3); at depth 0 you get ids. Deleted or unreadable documents become `null`, or
are dropped from `hasMany` lists.

`filterOptions` limits which documents a relationship may point to. It runs on the server with
the document's id (`undefined` while creating) and the user, and returns a `where` on the target
collection, or `true` for any. The admin's picker offers only those, and saving checks them:

```ts
{
  name: 'manager',
  type: 'relationship',
  to: 'users',
  filterOptions: ({ id }) => ({ role: { equals: 'admin' } }),
}
```

#### Several collections

With a list in `to`, a relationship points to documents of any of them: a menu item that links
to a post or a page. Each value is `{ relationTo, value }`, the collection and the document's id
(the document itself once populated):

```ts
{ name: 'link', type: 'relationship', to: ['posts', 'pages'] }
{ name: 'featured', type: 'relationship', to: ['posts', 'pages'], hasMany: true }
```

```ts
await cms.create('menu-items', { link: { relationTo: 'pages', value: 3 } })
const item = await cms.findById('menu-items', 1) // link: { relationTo: 'pages', value: { id: 3, … } }
if (item.link?.relationTo === 'pages') item.link.value // typed as a page (or its id)
```

Each value is populated from its own collection, with that collection's access. Saving accepts
the value as it was read, populated or not. A `relationTo` that isn't in `to` is refused.

Ids repeat across collections, so filters name the collection:

| Filter | Matches |
|---|---|
| `'link.pages': { in: [3, 4] }` | links to page 3 or 4 |
| `'link.pages': { exists: true }` | links to any page |
| `'link.relationTo': { equals: 'pages' }` | the same, by the collection alone |
| `'link.value': { equals: 3 }` | id 3 in any of the collections |
| `link: { exists: false }` | no link |

In a `hasMany` list, `'featured.pages': { equals: 3 }` matches a value that is page 3; separate
`featured.relationTo` and `featured.value` conditions may match two different values. Inside
blocks, use `.relationTo` and `.value`. `link: { equals: 3 }` is refused: it doesn't say which
collection.

In the admin, the picker has the collections beside the search, chips and list columns show
"Page · About", and the filter panel offers each collection ("Link › Page"). `filterOptions`
gets `relationTo`, the collection whose choices it filters, and returns a `where` on that one.

A relationship that gets more collections keeps its links: the migration moves the ids to the
first collection in `to`, so list the one it had first (`to: 'posts'` → `to: ['posts', 'pages']`).
Back to one collection, links to the others are removed (`migrate:create` says so). In
GraphQL each value is `{ relationTo id value }`, with `value` a union of the collections' types.

### array and group

```ts
{
  name: 'links',
  type: 'array',
  maxRows: 5,
  fields: [
    { name: 'label', type: 'text', required: true },
    { name: 'url', type: 'text' },
  ],
}
{ name: 'seo', type: 'group', fields: [{ name: 'title', type: 'text' }] }
```

Updating an array replaces all its rows; keep a row's `id` to keep its identity.

### blocks

Rows of different kinds, for pages editors lay out themselves:

```ts
{
  name: 'layout',
  type: 'blocks',
  blocks: [
    {
      slug: 'hero',
      labels: { singular: 'Hero' },
      fields: [
        { name: 'heading', type: 'text', required: true },
        { name: 'image', type: 'upload' },
      ],
    },
    { slug: 'text', fields: [{ name: 'body', type: 'richText' }] },
  ],
}
```

Each row is `{ id, blockType, ...fields }`; `blockType` picks the block. Rows are validated,
relationships and uploads inside them populated, and the generated types are a union of the
block kinds.

Blocks are stored as JSON. `where` can look inside them: a field name means that field in
whichever block has it, and a document matches when some block does.

```ts
await cms.find('pages', { where: { 'layout.blockType': { equals: 'hero' } } })
await cms.find('pages', { where: { 'layout.heading': { like: 'sale' } } })
await cms.find('pages', { where: { 'layout.heading.en': { equals: 'Hello' } } }) // a locale
await cms.find('pages', { where: { layout: { exists: false } } }) // no blocks at all
```

Lists inside blocks work the same way: some row must match.

```ts
await cms.find('pages', { where: { 'layout.meta.tone': { equals: 'warm' } } }) // a group
await cms.find('pages', { where: { 'layout.items.title': { equals: 'One' } } }) // an array
await cms.find('pages', { where: { 'layout.tags': { in: ['sale'] } } }) // hasMany values
await cms.find('pages', { where: { 'layout.content.blockType': { equals: 'quote' } } }) // blocks
```

`sort` uses the first value found, going through the blocks (and the rows of lists in them) in
order: `sort: '-layout.columns'`, `sort: 'layout.items.title'`. These queries read the JSON of each document,
so they suit filters more than large, hot lists.

#### Queries inside blocks on large collections

Postgres has to read the JSON of every document to find a block. On a large collection, copy
what you filter by to a field of its own, which an index can find. A
[stored computed field](./computed-fields) works it out on every save:

```ts
{
  slug: 'posts',
  drafts: true,
  fields: [
    // ...
    {
      name: 'hasHero',
      type: 'boolean',
      index: true,
      computed: {
        mode: 'stored',
        deps: ['layout'],
        compute: ({ data }) =>
          Array.isArray(data.layout) && data.layout.some((b) => b.blockType === 'hero'),
      },
    },
  ],
}
```

Then filter by `where: { hasHero: { equals: true } }`. At 1,000,000 posts on Postgres, counting
them went from 1.2 s to 2 ms. After the migration that adds the field (`easy-cms migrate:create`,
then `migrate`), work it out for the documents saved before:
[`easy-cms recompute posts`](./computed-fields#recompute).

In a collection with drafts, the field is indexed together with `status`, and on Postgres it gets
statistics on the two columns, as every indexed field does. When hardly any posts with a hero are
published, Postgres then knows, instead of guessing there are many and looking through the whole
list for them, and the query takes under a millisecond. You write no SQL for either.

Easy CMS puts no index on the blocks themselves. At 1,000,000 posts a GIN index on their JSON took
about 280 MB, helped counting a little and didn't help reading a page; a field of its own is
small and helps both.

### ui

A field that stores nothing: a component in the edit form, such as a calculator, a preview or a
button.

```ts
{ name: 'readingTime', type: 'ui', label: 'Reading time', admin: { component: 'acme-reading-time', position: 'sidebar' } }
```

It has no column, isn't in the API or the generated types, and is never validated. It goes
wherever a field goes: in `admin.layout`, in a group, an array row or a block, beside the side
panel's fields, with `admin.condition`. Its [component](./plugins#admin-components) gets the edit
page's state (the document as it is being typed) and can set other fields. Without a `label`,
the component shows alone. Value options (`required`, `defaultValue`, `access`…) are refused, and a
group or array needs a field that stores a value beside it.

### join

The documents of another collection whose relationship points at this one, on this one's page:
a deal's activities, an order's lines, a project's tasks. It stores nothing; the other
collection's relationship holds the link.

```ts
// deals
{ name: 'activities', type: 'join', collection: 'activities', on: 'deal' }
// activities
{ name: 'deal', type: 'relationship', to: 'deals', index: true }
```

- `collection`: the collection whose documents point here. `on`: its relationship to this
  collection, top-level and not localized, single or `hasMany`. It must point at this collection
  only, not [several](#several-collections).
- `sort`: their order, as in `find`. Default `-createdAt`, newest first.
- `limit`: how many, 1 to 100. Default 10.

Single reads at depth 1 or more fill it: `findById` and `GET <api>/<collection>/<id>`.

```ts
const deal = await cms.findById('deals', 1)
deal.activities // { docs: [...], hasNextPage: true, totalDocs: 14 }
```

- Its documents are read as the caller, with the other collection's `read` access, so `totalDocs`
  counts only what the caller may read. Someone who can't read activities gets
  `{ docs: [], hasNextPage: false, totalDocs: 0 }`. The documents come at depth 0.
- `find`, lists and depth 0 don't fill it: a list of 50 deals would make 50 more queries. For more
  than `limit`, filter the other collection: `find('activities', { where: { deal: { equals: 1 } } })`.
- Values sent for it are dropped, and it can't be filtered or sorted by. GraphQL and MCP don't
  have it yet.
- Put `index: true` on the relationship `on` names: each read filters by it.

In the admin it is a list where it is placed in the form. Each row is the document's title and
when it was made, and links to it. **Create** opens the other collection in a panel with `on` set to
this document; it isn't there for collections with drafts, versions or preview, as for a
relationship's **Create**. **See all** opens the other collection's list filtered to this
document (`?where[deal][equals]=1`). A link of that form filters any list.

Only a collection's top-level fields can be joins: not in groups, arrays or blocks, nor on a
global.

## How fields are stored

Each collection is a table; fields are columns (group fields are flattened: `seo.title` →
`seo_title`; a relationship to several collections is `link_relation_to` and `link_value`). Arrays and `hasMany` values live in child tables; blocks are a JSON column. Two fields that would map to the
same column are reported as a config error.

## Next steps

- [Custom field types](./field-types): more types from packages, such as `color`, or your own.
- [Access control](./access-control): field-level access.
- [Rich text](./rich-text): show rich text on your pages.
