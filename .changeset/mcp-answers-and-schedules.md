---
'@easy-cms/plugin-mcp': minor
---

Breaking for the experimental MCP plugin: `schedule_` answers with the document's id as `id` and the job's as `job` (`id` was the job's).

New tools `list_schedule_` and `cancel_schedule_` show and cancel the times set for a document, for keys that may publish. Next to its answer, `update_` on a published document says that the published version is still on the site, and `transition_` says what it saved in the document's history.
