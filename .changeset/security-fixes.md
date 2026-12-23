---
"@easy-cms/core": patch
"@easy-cms/plugin-form-builder": patch
"@easy-cms/plugin-graphql": patch
---

Security fixes: update as soon as you can. A security advisory with the details follows this release. What you may notice: only staff can read form submissions, not site members (`auth.members`); GraphQL queries of more than 10,000 tokens are refused; bulk operations still running during the update stop and have to be started again; and the first time single sign-on matches a site member by email, the password the account had is removed.
