---
'@easy-cms/core': minor
'@easy-cms/admin': minor
---

List actions and components in the admin's headers (#508).

- `listActions` on a collection: buttons beside **New** that run your code once with the list's filter (`run({ where, input, user, cms })`), e.g. **Sync now**.
  - `fields`, `confirm`, `primary`, `when` and `access` work as for actions. After two buttons the rest go in **More**, and on small screens all of them do.
  - By default, whoever may update the collection may press them. With `auth.rbac`, `default: 'admins'` list actions are rights of their own in Settings → Roles.
  - Also `POST <api>/<collection>/list-actions/<name>` and `cms.runListAction()`. Each run is in the audit log.
- `admin.list.header`: components above a list's table. They get the list's `query` and send `query` events.
  - A `where` they send replaces the list's filter and shows in it, so users see it, can remove it and can save it in a saved view.
- `admin.edit.header` on collections and globals: components beside Save and Publish, with the usual element properties and `set-field`.
- New hooks `data-ecms="list-header"` and `data-ecms="edit-header"` join the CSS contract.
- In Studio, components from your own admin modules say they show once the project is exported, instead of "not available".
