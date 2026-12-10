---
'@easy-cms/plugin-analytics': minor
---

`views.timeZone` says where a day starts for views (ADR-0079), e.g. `Asia/Bangkok`; default UTC.
It cuts the daily counts, the admin's days and the change of the visitor hash's salt; a name that
isn't a time zone fails when the config loads. Set it before the first views: days already counted
keep their start.
