---
"@easy-cms/core": minor
"@easy-cms/admin": minor
---

Scheduling a document that can't be published yet says so at once. The admin lists the required fields still empty under the schedule, each a link to it, and updates the list with every save. In code, `cms.schedule()`, `cms.findSchedule()` and those of globals (and the REST API's `/schedule`) return them as `missing` on a `publish` job. It can still be scheduled, and filled in before the time comes.
