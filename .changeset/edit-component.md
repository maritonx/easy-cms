---
'@easy-cms/core': minor
'@easy-cms/admin': minor
---

A form of your own in place of the edit page's (#390): `admin.edit.component` on a collection or a global draws the title, the fields and the tabs, when creating, editing, in the drawer and for globals. Fields in the side column, side panels and Save stay the admin's. The component gets the form as `doc` and the save's `errors` by path, and sets fields with `set-field`; the error summary still lists every error and links to inputs with `id="field-<path>"`. Setting it with `admin.layout` is a config error.
