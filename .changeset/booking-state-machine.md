---
"@easy-cms/core": patch
---

A state machine whose field is `status` now changes state. On a collection without drafts, each transition kept the old status: the update that writes the state dropped `status`, which only means something with drafts. `admin.calendar.color` may now name a state machine's field, as `admin.board.groupBy` already could.
