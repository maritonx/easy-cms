---
'@easy-cms/core': patch
---

Workflows: an event goes to one `step.waitForEvent` of a run. A run that waited twice for the same event (and `match`) was let through both waits by a single `sendEvent`; now the second wait takes another event, the oldest first, and an event sent after the run started but before it got to its wait still counts.

Workflows: a run no longer misses an event sent while it was stopping to wait. An event that arrived after the run looked for it, but before the run was saved as waiting, woke no one, and a wait without a timeout could hang until another event of that name came; the run now looks again after it stops and goes on.
