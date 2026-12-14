# Plugins

::: info What you'll learn
How to use plugins, and how to write your own with fields, REST endpoints and admin components.

**Before this page:** [Configuration](./configuration), [Hooks](./hooks).
:::

A plugin is a function that receives your config and returns a new one. It can add fields,
collections, hooks, [REST endpoints](#endpoints) and [admin components](#admin-components).

```ts
import { seoPlugin } from '@easy-cms/plugin-seo'

export default defineConfig({
  // …
  plugins: [seoPlugin({ collections: ['posts'] })],
})
```

Plugins run in order, before the config is validated, so a plugin's mistakes are reported like
your own.

## Official plugins

| Package | |
|---|---|
| [`@easy-cms/plugin-seo`](./seo) | Meta title, description and share image, with length meters, a search preview and Generate buttons in the admin, and page metadata for Nuxt and Next.js. |
| [`@easy-cms/plugin-mcp`](./mcp) | An MCP server, so AI assistants (Claude, Cursor, VS Code) read and write content with an API key. |

Plugins from others are named `easy-cms-plugin-*` and have the npm keyword `easy-cms-plugin`.

## Writing a plugin

Take options, return `(config) => config`, and add to what is there instead of replacing it:

```ts
import type { Field, Plugin } from '@easy-cms/core'

const minutes = (text: unknown) => Math.ceil(String(text ?? '').split(/\s+/).length / 200)

export function readingTime(options: { collections: string[] }): Plugin {
  const field: Field = { name: 'readingTime', type: 'number', admin: { position: 'sidebar' } }
  return (config) => ({
    ...config,
    collections: config.collections?.map((c) =>
      options.collections.includes(c.slug)
        ? {
            ...c,
            fields: [...c.fields, field],
            hooks: {
              ...c.hooks,
              beforeChange: [
                ...(c.hooks?.beforeChange ?? []),
                ({ data }) => ({ ...data, readingTime: minutes(data.excerpt) }),
              ],
            },
          }
        : c,
    ),
  })
}
```

Throw an `Error` for wrong options (an unknown slug, a field name that is taken): it stops
startup with your message.

### Naming your plugin

Give `definePlugin` your package's name and version, and admins see them on the dashboard
(System), which helps when someone reports a problem:

```ts
import { definePlugin } from '@easy-cms/core'
import pkg from '../package.json' with { type: 'json' }

export const readingTime = (options: { collections: string[] }) =>
  definePlugin((config) => ({ /* … */ ...config }), {
    name: pkg.name,
    version: pkg.version,
    apiVersion: 1,
  })
```

Plugins without a name are counted there as "without a name". The official plugins name
themselves.

`apiVersion` (optional) is the plugin API your plugin is written for: `PLUGIN_API_VERSION`,
exported from `@easy-cms/core` and `@easy-cms/core/plugin`. A plugin for another version stops
startup with a `ConfigError` that says what to upgrade: Easy CMS or the plugin. Leave it out to
skip the check.

Adapters (database, storage, email, auth providers) can do the same: set `apiVersion: 1` on the
adapter object to check it against `ADAPTER_API_VERSION` from `@easy-cms/core`.

### Typing your plugin

Document types are inferred from the config, and a plain `Plugin` is invisible to them:
`post.readingTime` wouldn't exist for TypeScript. `definePlugin` tells the types what the plugin
adds, written like config fields. A `const` type parameter keeps the collection names the user
passes:

```ts
import { definePlugin } from '@easy-cms/core'

type ReadingTimeField = { readonly name: 'readingTime'; readonly type: 'number' }

export function readingTime<const S extends string>(options: { collections: readonly S[] }) {
  return definePlugin<{ fields: { [K in S]: readonly [ReadingTimeField] } }>((config) => ({
    // … as above
  }))
}

// readingTime({ collections: ['posts'] }) → `post.readingTime: number | null | undefined`
```

`definePlugin<T>` returns the plugin unchanged; `T` has up to three parts:

| | |
|---|---|
| `fields` | Fields added to collections, by slug. |
| `globalFields` | Fields added to globals, by slug. |
| `collections` | Whole collections the plugin adds, e.g. `[{ readonly slug: 'redirects'; readonly fields: readonly [...] }]`. |

The official plugins do the same, so `post.meta` (SEO), `page.path` and `page.breadcrumbs`
(nested pages) and the `redirects` and `forms` collections are typed. When the options aren't
literals (a `string[]` variable), the plugin's fields are left out rather than added everywhere.

If your package also has code for browsers (like `seoMeta`), keep core out of it: instead of
importing `definePlugin`, write the type only, `return plugin as TypedPlugin<…>`.

## Endpoints

`endpoints` adds routes to the REST API, under `routes.api` (`/api/cms`):

```ts
import { UnauthorizedError } from '@easy-cms/core'

// in the config, or added by a plugin
endpoints: [
  {
    path: '/stats/:collection',
    method: 'get',
    handler: async ({ params, user, cms }) => {
      if (!user) throw new UnauthorizedError()
      const totalDocs = await cms.count(params.collection, { user, overrideAccess: false })
      return { totalDocs }
    },
  },
],
```

The handler receives:

| | |
|---|---|
| `request`, `url` | The Web `Request` and its URL. |
| `params` | Values of `:name` segments. |
| `user` | The logged-in user (session cookie or Bearer token), or `null`. |
| `cms` | The [Local API](./local-api). Pass `{ user, overrideAccess: false }` to apply the user's access rules. |
| `json()` | The JSON body; it must be an object of at most 1 MB. |

Return a value to send it as JSON, or a `Response` for anything else. Throw `UnauthorizedError`,
`ForbiddenError`, `NotFoundError` or `ValidationError` from `@easy-cms/core` for error responses in the
API's format.

- `access` says who may call it, before the handler runs: `false` answers `401` without a user and
  `403` with one. It gets `{ user, context, request, url, params, cms }`:

  ```ts
  { path: '/reports/sales', method: 'get', access: ({ user }) => user?.role === 'admin', handler }
  ```

- Writes from the browser pass the same [CSRF check](./security) as the built-in API.
- The first segment can't be a collection slug or one the built-in API uses: `users`, `globals`,
  `admin`, `jobs`, `media`, `api-keys`, `auth`, and `system`, `health`, `internal` (kept free for
  later versions). Such a path is an error at start. Start with your plugin's name: `/seo/generate`.
- A fixed segment wins over a parameter: `/stats/summary` before `/stats/:collection`.
- A request whose path matches but whose method doesn't falls through to the built-in API; when
  that has no such route either, it gets `405` with an `Allow` header.
- `root: true` serves the path from the site's root instead, e.g. `/robots.txt`. Only the
  [standalone server](./standalone) serves these: a Nuxt or Next.js app owns its root, so a
  plugin with a root endpoint should also offer a helper for the app's own route (as the
  [SEO plugin](./seo#robots-txt) does). Root paths can't be under `routes.api`, the admin,
  `/healthz` or `/readyz`.

## Admin components

The admin is a prebuilt app, so plugins extend it with **Web Components**: custom elements the
admin creates and passes the edit page's state to. They work with any framework (or none) and
keep working when the admin's own code changes.

Use them in fields and edit pages:

```ts
fields: [
  // Instead of the input; the admin keeps the label and error messages.
  { name: 'color', type: 'text', admin: { component: 'ecms-color-picker' } },
  // Below the field.
  { name: 'summary', type: 'textarea', admin: { after: [{ tag: 'ecms-word-count', props: { max: 80 } }] } },
],
admin: {
  // Panels in the edit page's side column (collections and globals).
  sidebar: ['ecms-checklist'],
  // Beside Save and Publish (collections and globals).
  edit: { header: ['ecms-translate-button'] },
  // Above a collection's list, e.g. a filter of your own.
  list: { header: ['ecms-region-filter'] },
},
```

A component is a custom element name (lowercase, with a `-`, e.g. `acme-color-picker`), or
`{ tag, props }`. `props` must be plain JSON;
the element receives them as `options`.

### Pages and dashboard panels

<Screenshot name="forms-overview" alt="The form builder's Form overview page: submissions per day and per form" />

A plugin can also have **pages of its own** and **panels on the dashboard**, e.g. a report:

```ts
admin: {
  pages: [
    {
      path: 'site-stats',                         // /admin/p/site-stats
      label: { en: 'Site stats', th: 'สถิติเว็บไซต์' },
      icon: 'chart-column',
      component: 'ecms-site-stats',
      group: 'content',                           // or 'settings', or false: not in the menu
      access: ({ user }) => user.role === 'admin', // default: every logged-in user
    },
  ],
  dashboard: [
    { component: 'ecms-visits-widget', width: 'half' }, // the side column; 'full': below
  ],
},
```

A dashboard panel can have an `id`. [Roles](./roles#setting-it-up) are given panels by it
(`widget:<id>`), so a panel keeps its permissions when its tag changes. Default: the tag.

- The admin draws a page's header (its `label` as the title, also in the browser tab); the
  element draws the rest. Dashboard panels follow the built-in ones in config order: `half`
  (the default) in the side column, beside drafts to review and recent edits; `full` below
  both columns. On phones everything is one column.
- `access` is checked on the server: pages and panels a user may not see are left out of their
  admin. It only hides them: check access again in the endpoints that give them data.
- Page paths are lowercase letters, digits and `-`, and unique.
- A page gets `route`: what follows its path (`/admin/p/site-stats/2026` → `subpath: '2026'`)
  and the query. To change them, or to open another admin page, send `navigate`:
  `this.dispatchEvent(new CustomEvent('navigate', { detail: '/p/site-stats?range=30' }))`.
  Keep state such as tabs or a date range in the address, so it survives a reload and can be
  shared.

### The module

Put the elements in one self-contained ES module (no imports) and list it in `admin.modules`, by
package export or by path from the project root:

```ts
admin: { modules: ['./admin/color-picker.js'] }            // your own
admin: { modules: ['@acme/easy-cms-plugin-color/admin'] }  // from a package
```

A plugin adds its module itself:
`admin: { ...config.admin, modules: [...(config.admin?.modules ?? []), '@acme/easy-cms-plugin-color/admin'] }`.

The server finds the file (a package export needs the `default` condition) and serves it to
logged-in users at `<api>/admin/ui/modules/<n>.js`; the admin imports every module after login.
URLs of other sites are not allowed. If a module fails to load, the admin works without it and
shows which component is missing.

```js
// admin/color-picker.js
class ColorPicker extends HTMLElement {
  #input = document.createElement('input')

  constructor() {
    super()
    this.#input.type = 'color'
    // `change` with the new value as `detail` sets the field.
    this.#input.addEventListener('input', () =>
      this.dispatchEvent(new CustomEvent('change', { detail: this.#input.value })),
    )
    this.attachShadow({ mode: 'open' }).append(this.#input)
  }

  set value(value) {
    this.#input.value = value ?? '#000000'
  }

  set readOnly(readOnly) {
    this.#input.disabled = readOnly
  }
}
customElements.define('ecms-color-picker', ColorPicker)
```

### What the element receives

The admin sets these properties, and sets them again whenever the form changes:

| Property | |
|---|---|
| `apiVersion` | `1`. Raised only for changes that break components. |
| `value` | The field's value (field components). |
| `path` | The field's path, e.g. `meta.title` (field components). |
| `field` | The field as the admin sees it: `name`, `type`, `label`, `maxLength`… |
| `label` | The field's label in the admin's language. |
| `doc` | The whole form as edited, not saved yet (a copy). |
| `collection` / `global` | Slug of what is being edited. |
| `id` | The document's id; `null` while creating one. |
| `locale` | The content locale being edited, or `null` without localization. |
| `uiLocale` | The admin's language: `en` or `th`. |
| `readOnly` | The user may not change it. |
| `options` | The component's `props`. |
| `api(method, path, body?)` | Calls the REST API as the logged-in user (cookies and CSRF included), e.g. your plugin's endpoint. |
| `user` | The logged-in user: `id`, `email`, `role`. |
| `route` | On a page: `{ subpath, query }` after its path. Otherwise `undefined`. |
| `query` | Above a list (`list.header`) and in its layouts: `{ where, sort, search, page, limit }`. Otherwise `undefined`. |
| `docs`, `total`, `totalMore`, `page`, `totalPages`, `selection`, `loading` | In a layout of a list (`list.layouts`): see [A layout of the list](#list-layouts). Otherwise `undefined`. |
| `errors` | In place of the form (`edit.component`): a field's path → its error after a save. Otherwise `undefined`. |

And listens for these events:

| Event | `detail` | |
|---|---|---|
| `change` | the new value | Sets the field (field components). |
| `set-field` | `{ path, value }` | Sets any field of the form, e.g. `meta.title` from a Generate button. |
| `navigate` | a path in the admin | Opens it, e.g. `/collections/posts` or `/p/site-stats?range=30`. |
| `query` | `{ where?, sort?, search?, page? }` | Above a list and in its layouts: loads it, and the address follows. |
| `select` | ids | In a layout: the documents chosen, for the bar of actions on them. |
| `open` | an id | In a layout: opens the document, as a row of the table does. |

Changes are not saved until the editor saves.

### Above a list {#list-header}

A component in `list.header` gets the list's `query`, and sends `query` to change it. `where` is
the list's filter as its filter panel shows it: fields with their operators, joined in `and`
(`{}` for none). The `where` you send **replaces** the filter and shows in the panel, so users see
what filters the list and can remove it, and a saved view keeps it. Keep the user's conditions by
adding yours to them:

```js
// A region filter: the user's conditions, without the old region, plus the new one.
const others = (this.query.where.and ?? []).filter((c) => !('region' in c))
this.dispatchEvent(
  new CustomEvent('query', {
    detail: { where: { and: [...others, { region: { equals: 'north' } }] } },
  }),
)
```

`or` can't be shown in the panel, so it is left out. Changing the filter, sort or search goes back
to the first page unless you send `page`.

### A layout of the list {#list-layouts}

`list.layouts` adds ways of showing a collection's documents beside the table, Calendar and Board:
cards, a map, a gallery. Each is a button in the list's **Show as** switcher, and your component
draws the documents in place of the table and its pages. The search, filters, saved views, list
actions and the bar of selected documents stay the admin's.

```ts
admin: {
  list: {
    layouts: [
      {
        name: 'cards', // ?show=cards
        label: { en: 'Cards', th: 'การ์ด' },
        icon: 'layout-grid',
        component: 'ecms-product-cards',
        limit: 48, // documents at a time; default: the list's page size
      },
    ],
  },
},
```

| Option | |
|---|---|
| `name` | **Required**. In the address, `?show=<name>`: lowercase letters, digits and `-`. Not `list`, `calendar` or `board`. |
| `label` | **Required**. The switcher's button. |
| `icon` | Its icon. Default `layout-grid`. |
| `component` | **Required**. A Web Component from `admin.modules`. |
| `default` | The list opens in it, not the table. One layout at most. |
| `limit` | Documents it gets at a time, up to 1000. Default: the page size the user chose. |

`list.table: false` leaves the table out: the list opens in the `default` layout, else the first.

The component gets the list's `query` and:

| Property | |
|---|---|
| `docs` | The documents of the page, as the table would list them (drafts included). |
| `total` | How many match; `null` while counting. Counted up to 10,000: `totalMore` is `true` past it. |
| `page`, `totalPages` | The page, and how many there are (`null` while counting). |
| `selection` | The ids chosen. |
| `loading` | `true` while the list loads. |

It sends `query` to change the filter, sort, search or page (e.g. `{ page: 2 }`), `select` with
the ids chosen, and `open` with an id. A layout that isn't in the config any more, from an old
link or saved view, shows the table. With no documents, `docs` is empty: say so the way the layout
does. The standalone example has a cards layout for posts, in
[`examples/standalone/admin/list-tools.js`](https://github.com/maritonx/easy-cms/blob/main/examples/standalone/admin/list-tools.js).

### In place of the form {#edit-component}

`admin.edit.component` draws the edit page's form yourself, for a collection or a global: a
booking that reads as a wizard, a form laid out like the document it makes. Your component takes
the place of the title, the fields and the tabs; fields with `position: 'sidebar'`, side panels,
Save and Publish, versions and the rest of the page stay the admin's. It is used when creating,
editing, in the drawer (`editIn: 'drawer'`) and for globals.

```ts
admin: {
  edit: { component: 'ecms-booking-form' },
},
```

The component gets the [usual properties](#what-the-element-receives) (`doc` is the form as
edited) and `errors`: after a save, a field's path (`email`, `meta.title`) → its message; `{}`
when nothing is wrong. It changes fields with `set-field`, and the admin saves them as it saves
its own form. Give an input `id="field-<path>"` (dots as `-`, e.g. `field-meta-title`): the
error summary above the form, which lists every error, then links to it and focuses it.

Draw the inputs once and update their values when `doc` changes, but not the one being typed in,
so it keeps its focus. You draw the whole form, so its validation and accessibility are yours:
labels, `aria-invalid`, and the errors beside their inputs. `admin.layout` would not show, so
setting both is an error. The standalone example's **Contact** global has such a form, in
[`examples/standalone/admin/contact-form.js`](https://github.com/maritonx/easy-cms/blob/main/examples/standalone/admin/contact-form.js).

### Vue, React or Svelte {#frameworks}

Write the component in your framework and let `easy-cms build:admin` turn it into the module: it
builds `.vue`, `.tsx`/`.jsx` and `.svelte` files with Vite, each wrapped in a custom element named
after its file.

```bash [pm]
npm install -D @easy-cms/admin-build @vitejs/plugin-vue   # Vue (3.5 or later)
npm install -D @easy-cms/admin-build @vitejs/plugin-react # React (18 or later)
npm install -D @easy-cms/admin-build @sveltejs/vite-plugin-svelte svelte # Svelte 5
```

```text
admin/components/
  acme-word-count.vue      → <acme-word-count>
  acme-color-picker.tsx    → <acme-color-picker>
```

Each component gets the [properties above](#what-the-element-receives) as props with the same
names, plus three functions that send the events: `change(value)`, `setField(path, value)` and
`navigate(path)`. Type them with `AdminComponentProps<Value, Options>` from `@easy-cms/core`:

::: code-group

```vue [Vue]
<script setup lang="ts">
import type { AdminComponentProps } from '@easy-cms/core'

const props = defineProps<AdminComponentProps<string, { max: number }>>()
</script>

<template>
  <input :value="props.value" :disabled="props.readOnly" @input="props.change(($event.target as HTMLInputElement).value)" />
  <span>{{ props.value?.length ?? 0 }} / {{ props.options.max }}</span>
</template>
```

```tsx [React]
import type { AdminComponentProps } from '@easy-cms/core'

export default function WordCount({ value, readOnly, options, change }: AdminComponentProps<string, { max: number }>) {
  return (
    <>
      <input value={value ?? ''} disabled={readOnly} onChange={(e) => change(e.target.value)} />
      <span>{value?.length ?? 0} / {options.max}</span>
    </>
  )
}
```

```svelte [Svelte]
<script lang="ts">
  import type { AdminComponentProps } from '@easy-cms/core'

  let { value, readOnly, options, change }: AdminComponentProps<string, { max: number }> = $props()
</script>

<input value={value ?? ''} disabled={readOnly} oninput={(e) => change(e.currentTarget.value)} />
<span>{value?.length ?? 0} / {options.max}</span>
```

:::

Then build, list the module, and build it before the app on every deploy:

```bash [pm]
npx easy-cms build:admin            # → admin/dist/components.js
npx easy-cms build:admin --watch    # while you work: reload the admin to see changes
```

```ts
admin: { modules: ['./admin/dist/components.js'] }
```

```json
"build": "easy-cms build:admin && next build"
```

- Every component of `admin/components/` goes into one module, so the framework is in it once.
  The module still has no imports: each module carries its framework (React adds about 45 KB
  gzipped). Name files to build them as modules of their own: `easy-cms build:admin
  admin/components/acme-word-count.vue`.
- The component's styles (`<style>`, `.css` files it imports) go into the element's shadow root,
  with the [admin's CSS variables](#styling): one stylesheet for all the elements of a module.
- Tailwind CSS v4 works too, with the admin's theme: [Tailwind CSS](./admin-theme#tailwind).
- Vue gets only the props it declares (`defineProps`); reading the type from `@easy-cms/core`
  needs TypeScript in the project.
- The build doesn't check types: run `vue-tsc`, `tsc` or `svelte-check` as you do for the rest of
  your code.
- Nuxt: the project's `tsconfig.json` points to files in `.nuxt/`, so run `nuxi prepare` first:
  `"build": "nuxi prepare && easy-cms build:admin && nuxi build"`.
- Add `admin/dist/` to `.gitignore`. A plugin builds its module before publishing and ships it in
  its package.

The examples have one each: Vue in `examples/nuxt-blog`, React in `examples/next-blog`, Svelte in
`examples/standalone` (`admin/components/example-excerpt-tools`).

### Styling

Styles inside a shadow root don't leak in or out, and CSS variables pass through, so use the
admin's to match its light and dark themes: `--text`, `--text-muted`, `--surface`, `--surface-2`,
`--border`, `--border-strong`, `--brand`, `--accent-soft`, `--danger`, `--ok`, `--warning-text`,
`--info`, `--focus`, `--radius`, `--radius-sm`. With Tailwind CSS v4 they are classes:
`bg-surface`, `text-muted`, `rounded-ecms` ([Tailwind CSS](./admin-theme#tailwind-components)).

### Security and deployment

- Admin modules run with the rights of whoever is logged in. Install plugins you trust, as you
  would any dependency.
- The Nuxt module and `withEasyCMS()` for Next.js include the module files in the server build
  (since 0.13.1 for Next.js), so they load on Vercel and in standalone output too.

## Next steps

- [Custom field types](./field-types): add a `type` with its own input, e.g. for your plugin.
- [SEO](./seo): the SEO plugin.
- [REST API](./rest-api): how endpoints fit the API.
