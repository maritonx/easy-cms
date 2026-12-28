---
'@easy-cms/plugin-graphql': minor
---

Breaking changes to the experimental GraphQL plugin, before its names become stable ([upgrade guide](https://easycms.dev/docs/upgrading#v1-74)):

- A list the reader may not see is null and leaves the rest of the answer: `posts` is `PostList`, was `PostList!`.
- A relationship to several collections has a type, `{ relationTo id value }` with `value` a union, and an input. Both were `JSON`.
- `transition<Type>` takes the transition's name as an enum.
- Adding a collection never renames a type: a name in use stops the app, where it got a number.
- The app doesn't start with a slug or option that doesn't exist, or with a mistake in `extend`, which may no longer replace a field.
