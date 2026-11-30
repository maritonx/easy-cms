---
'@easy-cms/admin': patch
'@easy-cms/core': patch
---

Settings → Jobs is easier to work with: a **Needs attention** bar links to each tab with failures and the page opens on the first one; tab numbers count only failures; tabs scroll and tables turn into labelled cards on small screens; the page loads again every 15 seconds while in view, with **Refresh** and when it was updated; failed tasks are grouped by error, with **Retry all failed** for tasks and workflow runs (`POST <api>/admin/jobs/tasks|workflows/retry-failed`); a task's payload and a run's input and output can be shown; failed runs open with their error; cancelling a task or a run is asked first; a page that couldn't load offers to try again. The Scheduled publishing tab no longer shows when nothing uses `schedule`.
