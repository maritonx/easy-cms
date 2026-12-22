---
"@easy-cms/core": minor
"@easy-cms/drizzle": minor
"@easy-cms/db-postgres": minor
"@easy-cms/plugin-analytics": minor
"easy-cms": minor
---

`postgres({ schema: 'easy_cms' })` keeps every table in a Postgres schema of its own: queries name it, whatever the role's `search_path`. Migration files don't, so the ones you have stay as they are. `easy-cms migrate:schema` moves an existing install's tables there in one transaction; the Database isolation guide shows how to do it with the site up. In your own `cms.sql`, name the schema: `easy_cms.ecms_posts`.
