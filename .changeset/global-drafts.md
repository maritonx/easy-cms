---
'@easy-cms/core': patch
'@easy-cms/plugin-multi-tenant': patch
---

Security fix: a global with `drafts: true` that was never published, or was unpublished, could be read by everyone its `read` access allows, over the REST API, GraphQL and `findGlobal`. Drafts of globals are now hidden like those of collections: reads get the global empty (its default values) unless staff or your own code ask with `draft: true`.

Before you upgrade, publish the globals with `drafts: true` that your site shows: one that was only ever saved as a draft, for example by a seed script without `status: 'published'`, is empty on the site until you do. The log names each global that is hidden. Globals without `drafts` don't change. See the [upgrade guide](https://easycms.dev/docs/upgrading#v1-74-1).
