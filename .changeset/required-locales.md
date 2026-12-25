---
"@easy-cms/core": minor
"@easy-cms/admin": minor
---

`localization.requiredLocales`: the locales in which a localized `required` field must have a value before a document is published. `'default'` asks for the default locale, `'all'` for every locale, `'written'` for the locale the save writes (how 1.x works). `requiredLocales` on a collection or global overrides it. Drafts may still be incomplete.

`EASY_CMS_DEP010`, once for each collection and global: without the option, a document was published with a required field empty in the default locale. 2.0 refuses that. Set `requiredLocales: 'default'` to have it now, or `'written'` to keep the 1.x behaviour; either ends the warning.

The admin names the language of an error in another one ("Title (Thai)"), and its link switches to that language.
