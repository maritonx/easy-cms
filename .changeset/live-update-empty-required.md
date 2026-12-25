---
"@easy-cms/core": patch
---

Upkeep of a published document (`update(…, { live: true })`, used by the nested docs, multi-tenant and social plugins, and by state machine transitions) no longer fails with "is required" because of a required field that was empty already: one filled only in another locale than the default, or added to the config after the document was published. Emptying a required field is still refused, and so is any other save that leaves one empty.
