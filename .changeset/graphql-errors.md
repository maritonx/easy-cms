---
'@easy-cms/plugin-graphql': patch
'@easy-cms/core': patch
---

Fixes for the GraphQL plugin:

- With graphql 17, types made in `easy-cms.config.ts` for `extend` broke the whole API ("multiple types named Int") under `easy-cms serve` and in `easy-cms generate:graphql`: the config file and the plugin got two copies of graphql.
- A mistake in a request (syntax, an unknown field, a wrong or missing variable) has the code `BAD_USER_INPUT` and says what is wrong. Wrong variables were answered as `INTERNAL_SERVER_ERROR`, hidden in production and logged as an error of the server.
- `updateUser` takes `currentPassword` and `currentCode`, so people can change their own password or email.
- A group whose fields are all hidden is left out; it made every request fail.
- A null in `where`, such as `AND: null`, is refused by name.
