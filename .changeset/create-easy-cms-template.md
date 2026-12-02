---
'create-easy-cms': minor
---

`--template <name>` starts a project from one of Studio's templates (`crm`, `booking`, `shop`, `blog`…) with its sample data: `npm create easy-cms@latest -- my-crm --template crm`. Besides the template's `easy-cms.config.ts`, it writes `easy-cms/seed.ts` and a `seed` script. `npm run seed` adds a user for each role (`admin@example.com`, `sales@example.com`…) and the template's sample documents to the collections that are empty. An unknown name lists the templates.
