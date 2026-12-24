---
"@easy-cms/core": patch
---

Signing in to one account more than `auth.maxLoginAttempts` times at once (tests, scripts, a shared account) no longer locks it for that network when the passwords are right. An attempt refused before its password is checked isn't counted any more; wrong passwords still are.
