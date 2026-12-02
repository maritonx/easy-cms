---
'@easy-cms/nuxt': patch
---

Production builds on Nuxt 4.7 start again with packages that have a `module-sync` export (such as graphql 17, used by `@easy-cms/plugin-graphql`). Nitro 2.14 traced only their `node` file, while Node loads the `module-sync` one, so the server could not start. The module now adds `module-sync` to Nitro's export conditions.
