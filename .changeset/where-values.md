---
'@easy-cms/core': minor
'@easy-cms/admin': minor
'@easy-cms/plugin-graphql': minor
---

`$me`, `$now`, `$today`, `$startOfWeek` and `$startOfMonth` in a `where` (ADR-0078, #526): the server puts in the user who asks and the start of the day, week (Monday) or month in `timeZone`, wherever a `where` goes (Local API, REST, GraphQL, realtime, `read` access that returns a `where`, the admin's views). One saved view, such as "Mine, closing from today", shows each user their own documents. Without a user, `equals`/`in` on `$me` match nothing. GraphQL's `DateTime` takes the time names in filters (writing one to a document still fails as an invalid date). In the admin, such conditions read in words on their chips ("Owner is me", "Close date from today") and the filter panel keeps them as they are.
