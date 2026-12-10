---
'@easy-cms/plugin-analytics': minor
'@easy-cms/next': minor
---

Views of your content, counted by the CMS without cookies (ADR-0079, experimental).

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
- `views.timeZone` (e.g. `Asia/Bangkok`, default UTC) says where days start, for the counts and
  the salt; set it before the first views.
- Run `easy-cms migrate:create` and `migrate` after turning it on: three hidden collections and the
  field.
