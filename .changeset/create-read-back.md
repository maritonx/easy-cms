---
"@easy-cms/drizzle": patch
---

A sign-in, or a link from an email, no longer answers 500 when another request from the same network succeeds at the same moment. Creating a document that another request deletes right away now returns it as it was saved, instead of `null`.
