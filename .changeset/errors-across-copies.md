---
"@easy-cms/core": patch
---

Fixed: the REST API answered 500 instead of the error's own status (401, 400, 404, 429) when the server's bundle had more than one copy of `@easy-cms/core`, e.g. a Next.js app in the same monorepo as the package. Pages and route handlers each got a copy but share one CMS, so an error from one wasn't recognized by the other. `instanceof` with Easy CMS's error classes (`EasyCMSError`, `ValidationError`, `NonRetryableError`, …) now works across copies, in your code too.
