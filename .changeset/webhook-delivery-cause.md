---
"@easy-cms/core": patch
---

A failed webhook delivery now records why it failed, not just `fetch failed`.

- When the receiver is down, the delivery row and the "will retry later" warning say `fetch failed → connect ECONNREFUSED 127.0.0.1:3001`. 1.64.2 gave every logged error its cause, but this stored error was missed.
- The same goes for other errors that are stored or shown: outbox rows, tasks, workflow steps and runs, transition effects, bulk operations, backups, AI calls, integration and email connection tests. Long text is shortened the same way, so the reason at the end stays.
- Easy CMS's own error codes (`VALIDATION_ERROR`, …) are no longer appended to an error's text.
