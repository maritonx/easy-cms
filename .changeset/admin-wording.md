---
'@easy-cms/core': minor
'@easy-cms/admin': minor
---

The admin's words fit any system (ADR-0078, #525): the dashboard's tiles are headed by their menu groups instead of "Content", a list's create button says "New {singular}" ("New Deal") instead of "Create new", and the dashboard's subtitle no longer mentions content. `admin.messages` replaces any admin text by language (keys outside semver; unknown ones are skipped with a console warning). With `admin.brand.name`, the page's `<title>` is the brand's from the first paint, the Jobs page and System panel no longer say "Easy CMS" except beside the version, and the brand and texts also come with the admin schema (Studio shows them). The media library takes `admin.group` from a `media` collection in the config, and `admin.group: false` passes validation as documented. Tests or scripts that look for "Create new" need the new label.
