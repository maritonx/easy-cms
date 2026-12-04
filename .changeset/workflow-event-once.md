---
'@easy-cms/core': patch
---

Workflows: an event goes to one `step.waitForEvent` of a run. A run that waited twice for the same event (and `match`) was let through both waits by a single `sendEvent`; now the second wait takes another event, the oldest first, and an event sent after the run started but before it got to its wait still counts.
