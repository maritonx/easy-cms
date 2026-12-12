---
"@easy-cms/core": patch
---

The test email sent when choosing an email provider in the admin now says why it failed, not just `fetch failed`. When the provider can't be reached, the error reads `The test email to … wasn't sent, so nothing changed: fetch failed → connect ECONNREFUSED 127.0.0.1:4399`, like the key check since 1.64.3.
