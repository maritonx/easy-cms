---
"@easy-cms/admin": patch
---

A `join` field's list reads its documents again when the page reloads the document, e.g. after an action that adds one of them (the CRM template's **Send quote** logs an activity): it no longer shows the list from before until the page is opened again.
