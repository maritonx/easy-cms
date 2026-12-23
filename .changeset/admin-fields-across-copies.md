---
"@easy-cms/core": patch
---

Fixed: `ui` and `join` fields were missing from the admin, and a state machine's actions didn't say which transition they make, when the server's bundle had more than one copy of `@easy-cms/core`, e.g. a Next.js app in the same monorepo as the package.
