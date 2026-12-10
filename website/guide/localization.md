# Localization

::: info What you'll learn
Content in several languages: which fields to translate, how editors switch languages, and how pages read a locale.

**Before this page:** [Fields](./fields).
:::

<Screenshot name="translate" alt="Editing the other language of a post" />

Content in several languages: localized fields hold one value per locale, other fields are
shared.

```ts
export default defineConfig({
  localization: { locales: ['th', 'en'], defaultLocale: 'th' },
  collections: [
    {
      slug: 'posts',
      fields: [
        { name: 'title', type: 'text', required: true, localized: true },
        { name: 'body', type: 'richText', localized: true },
        { name: 'cover', type: 'upload' }, // the same in every language
      ],
    },
  ],
})
```

| Option | Default | |
|---|---|---|
| `locales` | required | Locale codes, e.g. `['th', 'en']` or `['en', 'en-GB']` |
| `defaultLocale` | the first | Used when no locale is given; its values fill empty ones |
| `fallback` | `true` | Reads return the default locale's value when a locale's value is empty |

`localized: true` works on text, textarea, email, slug, rich text, number, boolean, date, JSON,
select, upload, relationship (also `hasMany`), array and blocks fields. A localized array or blocks
field holds a whole list per locale; otherwise localize the fields inside it. Groups can't be
localized: localize their fields. Fields inside a localized list can't be localized again.

## Reading and writing

```ts
await cms.find('posts') // default locale
await cms.find('posts', { locale: 'en' }) // English, falling back to Thai when empty
await cms.findById('posts', id, { locale: 'en', fallbackLocale: false }) // empty stays null
await cms.findById('posts', id, { locale: 'all' }) // title: { th: '…', en: '…' }

await cms.update('posts', id, { title: 'Hello' }, { locale: 'en' }) // Thai title kept
```

- Writes set the given locale's values (the default locale when none is given) and keep the other
  locales. `locale: 'all'` writes `{ [locale]: value }` maps directly.
- Reads with `locale: 'all'` are typed that way too: `title` is `{ th?: string | null; en?: …}`
  ([TypeScript](./typescript#every-locale-at-once)).
- `required` and custom `validate` apply to the locale being written ([Limits](#limits)).
- `where` and `sort` use the locale being read: `{ locale: 'en', where: { title: { like: 'x' } } }`
  matches English titles. Name a locale explicitly with `title.en`. They see stored values, not
  fallbacks ([Limits](#limits)).
- Localized slugs are generated and kept unique per locale; so are `unique` values.
- Versions keep every locale, and restoring brings them all back.

Over REST add `?locale=en` (or `all`) and `?fallbackLocale=false`, on reads and writes.

## Admin

The edit page of a collection or global with localized fields has a **content language**
switcher; localized fields show the language being edited, and languages a document still needs
are marked with a dot. Editing shows empty values for untranslated fields instead of the
fallback. Live preview follows the chosen language; `preview` receives it as `locale`:

```ts
preview: ({ doc, locale }) => `/${locale}/posts/${doc.slug}`
```

Lists show the default language, or the first language with a value, with a **Translations**
column: a language still needs translating when a localized field has a value in another language
but none in it. That includes the default language: a post written only in Thai, on a site whose
default is English, lists English as not translated. The list's search finds a localized title in
any language, so a post shown by its Thai title is found by that title. The command palette
(⌘K) finds titles the same way, and shows them in the content language being edited, or the first
language that has one.

The admin's own interface language (English or Thai) is separate: each user switches it at the
bottom of the menu or on their Account page.

## Adding a language

Languages are part of the schema (each localized field gets a column per language), so they are
added in the config and deployed with a migration, not from the admin:

1. Add the locale code: `localization: { locales: ['th', 'en', 'ja'], defaultLocale: 'th' }`.
2. Run `npx easy-cms migrate:create add-japanese` and review the new `*__ja` columns.
3. Deploy and run `easy-cms migrate`.

The admin then shows the new language everywhere, named in the user's interface language
(日本語 / Japanese / ญี่ปุ่น); existing documents list it as not translated yet. Removing a
language drops its columns and their text: back up first.

## Storage

Each localized field gets one column per locale. The default locale keeps the plain column
(`title`), the others add columns (`title__en`). So:

- Turning `localized` on for an existing field keeps its values as the default locale's.
- Localized arrays and `hasMany` fields keep their rows in the child table with a `_locale`
  column; existing rows become the default locale's.
- Adding a locale adds columns: create a migration as for any config change.
- Changing `defaultLocale` later moves the values between columns, so every locale keeps its
  own: the generated migration (and development push) adds the new columns, copies the values
  with `UPDATE` statements, then drops the old ones. Review it before deploying. Migrations
  created before 0.7 don't record the locales, so for the first change after upgrading, create
  a migration (`easy-cms migrate:create`) before changing `defaultLocale`.

## Limits

- **`where` and `sort` see stored values, not fallbacks**
  ([#586](https://github.com/maritonx/easy-cms/issues/586)). Reading a post written only in Thai
  with `locale: 'en'` shows its Thai values, but a query in English looks at its English values,
  which are empty: an English `slug` lookup doesn't find it, and sorting English by `title` treats
  it as untitled. Query the locale that has the value (`locale: 'th'`, or the path `slug.th`), or
  give every locale a slug.
- **`required` checks only the locale being written**
  ([#587](https://github.com/maritonx/easy-cms/issues/587)). A localized `required` field must
  have a value in the locale the save writes: the one given, else the default locale (also with
  `locale: 'all'`). Other locales, the default included, may stay empty: a post saved with
  `locale: 'th'` passes with `title.en` empty, and can be published. The list's **Translations**
  column shows the missing locale. To require one before publishing, check it in a `beforeChange`
  hook, where localized fields are `{ th, en }` maps:

  ```ts
  import { ValidationError } from '@easy-cms/core'

  hooks: {
    beforeChange: [
      ({ data }) => {
        const title = data.title as { en?: string | null } | undefined
        if (data.status === 'published' && !title?.en)
          throw new ValidationError('posts', [{ field: 'title', message: 'needs English to publish' }])
      },
    ],
  },
  ```

- **No publishing per locale** ([#588](https://github.com/maritonx/easy-cms/issues/588)). `status`,
  scheduled publishing and versions belong to the whole document: publishing it publishes every
  locale, an unfinished translation included. Finish translations in a [draft](./drafts) and
  publish when all are ready, or add a localized field of your own, such as a `ready` checkbox, and
  have the site read only `{ locale: 'en', where: { ready: { equals: true } } }`.

## Next steps

- [REST API](./rest-api): the locale parameters of the API.
- [Migrations & deployment](./deployment): migrations when locales change.
