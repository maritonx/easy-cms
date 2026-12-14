---
"@easy-cms/core": minor
"@easy-cms/admin": minor
"@easy-cms/plugin-mcp": minor
---

A `join` field lists, on a document's page, the documents of another collection whose relationship points at it: a deal's activities, an order's lines (ADR-0082).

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
