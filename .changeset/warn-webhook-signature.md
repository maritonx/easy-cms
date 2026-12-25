---
"@easy-cms/core": minor
---

`EASY_CMS_DEP009`, once when the server starts: a webhook with a `secret` still gets the deprecated `x-easy-cms-signature` header, which 2.0 stops sending. Check `x-easy-cms-signature-v2` in the receiver (`verifyWebhook()`), then set the new `legacySignature: false` on the webhook: the old header is no longer sent, and the warning ends. Without it, 1.x sends both, as before.
