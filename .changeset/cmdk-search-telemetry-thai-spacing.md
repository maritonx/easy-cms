---
'@easy-cms/core': patch
'@easy-cms/admin': patch
---

Search in every language, an honest telemetry status, and Thai spacing.

- Admin: ⌘K search finds a localized title in any language, as the list's search does since 1.61.5,
  and shows it in the language being edited first.
- Search: each locale's index entry holds that locale's own values only, not fallbacks, so an
  English search no longer finds a post that has only Thai text. Indexes of a search engine heal on
  each document's next save; run `easy-cms search:reindex` to fix them all at once.
- Admin: the dashboard says when telemetry is on but no OpenTelemetry SDK takes its traces or
  metrics, instead of "OpenTelemetry".
- Admin: in Thai, a space around a label is kept only next to a label that isn't Thai: "เพิ่ม Post"
  but "เพิ่มดีล" (1.61.5 spaced Thai labels too).
- Docs: localization's limits (#586, #587, #588); spans without a request in observability; a
  hook's `data` on an update is the whole merged document, not only the changed fields.
