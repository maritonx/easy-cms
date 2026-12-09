---
'@easy-cms/core': patch
'@easy-cms/admin': patch
---

Site members, translations and telemetry fixes.

- Members: the admin has a `/verify-email` page, so the default confirmation link works without
  `auth.members.pages`. The admin login says "Confirm your email first" instead of "Invalid email or
  password", and signs a member out again instead of leaving them signed in. A member who resets
  their password through the admin sees that it changed instead of being sent into the admin. Too
  many sign-ups answer with their own message.
- Translations: the list's Translations column counts the default language as missing when it is
  empty and another language has a value. The list search matches a localized field in any
  language, as the rows show the first language that has one. Thai labels no longer run into the
  Thai text around them.
- Telemetry: `http.route` and span names are route templates only: a custom endpoint's `path`
  (`/u/:name`), a built-in route (`/api/cms/:collection/:id`), else `other`. Values from the path
  no longer reach spans or metrics. The outbox run after a save is a trace of its own
  (`easy-cms outbox.run`), linked to the save's span. `examples/otel` passes `metricReaders`.
