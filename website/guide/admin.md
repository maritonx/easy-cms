# The admin

::: info What you'll learn
How to shape the admin for your editors: the menu's groups, badges and pins, the command palette
(⌘K) and shortcuts, and edit pages with tabs, sections that fold, rows and fields that show only
when they apply.

**Before this page:** [Configuration](./configuration) and [Fields](./fields).
:::

Everything here is set in the config: the admin needs no setup of its own. Each person can still
fold groups, pin items and collapse the menu; those choices stay in their browser.

## The menu

<Screenshot name="dashboard" alt="The admin with its menu in groups: Content, the media library, Forms and Settings" />

The menu has groups that fold, two levels deep:

```
Dashboard
Content          posts, pages… (collections without a group)
Media library
Shop             a group of a plugin, e.g. the shop's
  Catalog          products, variants…
  Sales            orders, payments…
Settings
  Site             globals, redirects
  Users & access   users, roles, API keys, single sign-on
  System           backups, email, deliveries, jobs, audit log
```

Collections, globals and pages name their group in `admin.group`; groups of your own are declared
in `admin.nav`:

```ts
export default defineConfig({
  admin: {
    nav: [
      {
        id: 'library',
        label: { en: 'Library', th: 'ห้องสมุด' },
        icon: 'book-open',
        children: [{ id: 'authors', label: { en: 'Authors', th: 'ผู้เขียน' } }],
      },
    ],
  },
  collections: [
    { slug: 'books', admin: { group: 'library' }, fields: [/* … */] },
    { slug: 'people', admin: { group: 'library.authors' }, fields: [/* … */] },
  ],
  globals: [{ slug: 'footer', admin: { group: 'content' }, fields: [/* … */] }],
})
```

- Without `group`, a collection is under **Content** and a global under **Settings › Site**.
  `group: 'settings'` also means Settings › Site.
- A label instead of an id (`group: 'Library'`) makes a group of that name, as before.
- `group: false` leaves a collection, global or page out of the menu; links still reach it.
- The media library has a place of its own. A `media` collection in your config gives it a group:
  `{ slug: 'media', admin: { group: 'settings' }, fields: [] }` puts it under Settings, and
  `group: false` leaves it out of the menu for a system that rarely opens it. Fields still upload
  to it.
- `order` places a group: Content is 0, the media library 10, plugins' groups about 100–200,
  Settings 1000. Within a group, `admin.order` on a collection, global or page places it (lower
  first); those without one come after, in config order.
- Declaring a group a plugin or Easy CMS has (`{ id: 'shop', label: 'Store' }`, or `content`)
  changes its label, icon or order.
- People only see what they may open, and groups with nothing in them are left out.

### Numbers and badges

Each collection shows how many documents it has; `admin.count: false` hides it. Past 10,000 it
reads "10k+": the count stops there, so a large collection doesn't slow the menu. The numbers are
counted when the admin opens, after you create or delete, and every minute; the server keeps them
30 seconds per user. A **badge** shows what needs attention instead, counted for each user from
what they may read:

```ts
{
  slug: 'orders',
  admin: {
    badge: { where: { status: { equals: 'paid' } }, label: { en: 'to send', th: 'รอจัดส่ง' } },
  },
}
```

A folded group shows the sum of its badges. `tone` is `accent` (default), `warning` or `danger`.

### What each person changes

- **Folding**: groups stay as they were left; the group of the open page always unfolds.
- **Pins**: the pin button beside a collection's title puts it at the top of the menu.
- **Collapse**: on wide screens the menu becomes icons (the button at its foot, or `[`); a group's
  icon opens its items beside it.
- **Create**: hover an item (or tab to it) for a **+** that creates a document there.

Arrow keys move through the menu; left and right fold and unfold groups.

## Search and commands (⌘K)

<Screenshot name="command-palette" alt="The command palette: places, documents and commands found as you type" />

`⌘K` (`Ctrl+K`), `/` or the search box at the top of the menu opens the command palette:

- **Go to** any collection, global, page or setting, by name or group.
- **Create** a document of any collection you may create in.
- **Documents**: titles in every collection you may read and ids, a few per collection, with
  **See all in …** to open its list searched for the same words. A [localized](./localization)
  title matches in any language.
- **Recently opened** documents, before you type.
- **Commands**: theme, language, collapsing the menu, shortcuts, logging out, and your own:

```ts
admin: {
  commands: [{ label: 'Drafts to review', href: '/collections/posts?status=draft', icon: 'file-text' }],
}
```

| Shortcut | |
|---|---|
| `⌘K`, `/` | Search and commands |
| `⌘S` | Save (without publishing a draft, or taking a page off the site) |
| `⌘⇧P` | Publish |
| `[` | Collapse or expand the menu |
| `g` then `d` | The dashboard |
| `?` | All shortcuts |

## Edit pages

`admin.layout` arranges the edit page by field name: tabs, sections that fold, and rows. It only
changes how the page looks; the data stays as the fields say.

```ts
{
  slug: 'products',
  admin: {
    layout: [
      { tab: 'Product', fields: ['title', 'slug', { row: ['brand', 'category'] }, 'description'] },
      {
        tab: 'Shipping',
        fields: [
          { row: ['weight', 'width', 'height'] },
          { collapsible: 'Customs', collapsed: true, fields: ['hsCode', 'origin'] },
        ],
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'brand', type: 'text', admin: { width: '1/3' } },
    { name: 'category', type: 'relationship', to: 'categories', admin: { width: '2/3' } },
    { name: 'hsCode', type: 'text', admin: { description: 'The customs tariff code' } },
    // …
  ],
}
```

- Top-level fields, each placed once. Fields not placed follow at the end, in the first tab;
  fields with `admin: { position: 'sidebar' }` stay in the side column.
- With tabs, every entry at the top is a tab. A tab shows how many of its fields have errors.
- `row` puts fields side by side, an equal share each or their `admin.width` (`'1/4'`…`'full'`);
  on narrow screens they stack.
- `collapsible` sections fold; `collapsed: true` starts folded.
- `admin.description` on a field adds help below it.
- The [SEO plugin](./seo) puts its fields in an **SEO** tab of their own (`tab: false` to keep them
  below the other fields).

To draw the form yourself instead, e.g. as a wizard, set `admin.edit.component`:
[in place of the form](./plugins#edit-component).

### Conditions

`admin.condition` shows a field only when the fields beside it match:

```ts
fields: [
  { name: 'linkType', type: 'select', options: ['internal', 'external'] },
  { name: 'page', type: 'relationship', to: 'pages', admin: { condition: { field: 'linkType', equals: 'internal' } } },
  {
    name: 'url',
    type: 'text',
    required: true,
    admin: { condition: { field: 'linkType', equals: 'external' } },
  },
]
```

`equals`, `not_equals`, `in: [...]`, `not_in: [...]` and `exists: true | false` (named as in
`where`), combined with `and`, `or` and `not`.
`field` names a sibling (in a group or an array row, the fields beside it), or a path inside one
(`link.type`). The server reads the same condition: a hidden field isn't required, and keeps its
value.

### Saving

- A save that fails lists every field to fix at the top of the form, opens the tab or section of
  the first, and moves focus there.
- Unsaved changes are kept in the browser while you type; opening the document again offers them
  back.
- `⌘S` saves, `⌘⇧P` publishes.

### The side column

Plugins' panels (`admin.sidebar`) come below the side fields; `position: 'top'` puts one right
below publishing, e.g. an order's actions:

```ts
admin: { sidebar: [{ tag: 'ecms-order-actions', position: 'top' }] }
```

## Lists

- Going back from a document returns to the list as it was: search, filters, page and scroll.
- The table scrolls in its own box, so its column names and its pages stay in view. **Compact**
  rows (beside **Columns**) fit more on the screen; the choice is remembered in the browser. A list
  that fails to load says why, with **Retry**.
- **Rows per page** (20, 50 or 100) is remembered in the browser. The page links show the first
  page, the ones around the current page and the last, and **Go to page** takes a number; the
  page is in the address (`?page=`).
- The rows show first and the total after them. Past 10,000 matches it reads **10,000+**: the page
  links stop there and **Next** keeps going (sort the other way to reach the oldest).
- **Next** and **Previous** go by cursor, so they stay fast however deep the list goes. A page link
  or **Go to page** far into a large list is slower: the database steps over the rows before it.
- Selected documents can be published, unpublished, moved to a folder (media) or deleted in one
  go. Documents the user may not change are skipped, and the message says how many.
- With the whole page selected, **Select all N matching** takes every document the filters match,
  up to 10,000 (filter more past that; not in a tree, nor for users with roles). The work runs on
  the server, 100 documents at a time, with its progress in the corner of every admin page and a
  summary at the end (what was skipped and why). Closing the page doesn't stop it; **Cancel**
  stops it after the current 100.
- Deleting more than 100 documents asks for their number to be typed first.
- Buttons beside **New** run your code on the collection, with the list's filter
  ([list actions](./actions#list-actions)). Your own components can sit above the table, e.g. a
  filter of your own ([above a list](./plugins#list-header)), and the list can be shown your way
  instead of the table, e.g. as cards ([a layout of the list](./plugins#list-layouts)).
- `admin.empty` says what a collection is for before it has documents:

```ts
admin: {
  empty: {
    description: 'Add the first product: a name, a price, then publish it.',
    link: { label: 'Shop guide', href: 'https://example.com/docs/shop' },
  },
}
```

### Filters

**Filter** opens a panel of conditions, all of which a document must meet: a title that contains a
word, a number between two values, a day before, after, on or between dates, a select option or a
related document that is any of several, a field that is empty. Each condition shows above the list
as a chip: click it to change the conditions, × to remove it.

- Days are whole days in `timeZone` (see [Configuration](../reference/config)), wherever the
  admin is opened. **Today**, **Last 7 days** and **Last 30 days** fill in the day when chosen.
- The conditions are in the address, in the form the [REST API](./rest-api) reads, so a link
  shows the same list to anyone who opens it:
  `/admin/collections/posts?where[and][0][category][in]=3&where[and][1][publishedAt][gte]=…`.
  Older links (`?status=draft`, `?f_form=3`) still work.
- The status menu, **Mine** and the menus of up to three select fields add their condition to the
  others.
- Fields in an array or blocks, rich text and JSON aren't offered. To leave out another field, set
  `admin: { filter: false }` on it.
- On a large collection, give a field people filter by often an index (`index: true`).

### Saved views

A list's filters, search, sort, columns, rows per page and row height can be saved as a **view**,
a tab above the list. Change the list, then **Save view** and give it a name; **Share with
everyone** shows it to all who may read the collection. When the list differs from the view shown,
**Update view** saves the change. The menu beside the tabs opens the list with a view by default,
renames, shares or deletes it. A link to a view (`?view=<id>`) opens it; changes added to the link
stay. Only the owner, or an admin for a shared view, changes a view; each user keeps up to 50 of
their own per list.

Views from the config come first, for everyone, and can't be changed in the admin:

```ts
admin: {
  views: [
    { id: 'to-review', label: 'To review', where: { status: { equals: 'draft' } }, sort: '-updatedAt' },
    { id: 'mine', label: 'Mine', where: { author: { equals: '$me' } }, columns: ['author', 'category'] },
    { id: 'this-week', label: 'This week', where: { createdAt: { gte: '$startOfWeek' } } },
  ],
}
```

`'$me'`, `'$today'` and the other [names](./local-api#where-values) make one view show each user
their own documents, today. Their chips read "Author is me" and "Created from this week"; the
filter panel leaves them as they are.

Views are kept in the internal `saved-views` table: after upgrading to this version, run
`easy-cms migrate:create` and deploy the migration.

### Export to CSV

**Export CSV** downloads the list as a spreadsheet: every document matching its filters and search
(or the ones selected), in its order, with the columns shown or every field. Fields you may not
read are left out. Relationships are their titles ("Page · About" for several collections), lists
joined with `; `, rich text plain text and dates in `timeZone`. The file is UTF-8 with a byte
order mark, so Excel reads Thai; at most 100,000 rows. Each export is recorded in the
[audit log](./audit-log). `admin.export: false` on a collection turns it off. Scripts use
[`GET /:collection/export.csv`](./rest-api) with an API key.

### Calendar

<Screenshot name="calendar" alt="Posts on a month calendar, coloured by category, with today's posts and their status in the card beside it" />

A collection with `admin.calendar` gets a **List | Calendar** switch above its list:


```ts
admin: {
  calendar: { start: 'startsAt', end: 'endsAt', color: 'category' },
}
```

- Month, week, day and agenda views, in the admin's time zone (named above the calendar). The
  view and the day shown are in the address, so a link opens the same calendar.
- The list's filters and search apply. A range with more than 500 documents shows the first 500
  and asks to filter more.
- Click a document to open it. Click a day (or its number, from the keyboard) to see it in the card
  beside the calendar: its documents by time, whole days first, with their status. **New on this
  day** there creates one starting then, as does selecting time in the week or day view (with
  `drafts`, as a draft). The day picked is in the address too (`&day=`).
- A document starting at midnight with no end (or ending at midnight) fills whole days. Without
  `end`, the others take an hour.
- `color` gives each value of a select or relationship field, or each state of a
  [state machine](./state-machines), its own colour.
- Drag a document to another day or time, or the end of one in the week and day views (with
  `end`). **Move to…** in the day card does the same from the keyboard, keeping its length. A
  message offers **Undo** for 8 seconds; a save the server refuses puts it back with the reason.
  It saves like the edit page: with drafts and versions, a document that has a pending draft moves
  in that draft, and the site changes when it is published. Moving needs permission to update.

The calendar loads only when someone opens it.

### Board

A collection with `admin.board` gets **Board** in the same switch: a column per value of a field,
each document a card (Kanban).

```ts
admin: {
  board: { groupBy: 'priority', fields: ['owner', 'dueAt'] },
}
```

- `groupBy` is a top-level select field (one value, not localized): a column per option, in their
  order, and one for documents without a value when it isn't required. Or the state field of the
  collection's [state machine](./state-machines): a column per state.
- `fields`: up to four more fields shown on each card, below its title.
- The list's filters, search and order apply, and saved views remember Board mode
  (`views: [{ id, label, board: true }]` opens a config view in it). A list with more than 500
  matches shows the first 500 and asks to filter more.
- Drag a card to another column, or press its **Move to…** button from the keyboard: a dialog lists
  every column, and says why a card can't go to one.
- With a select, a move saves the field like the edit page; it needs permission to update, and a
  field the document's state locks doesn't move.
- With a state machine, a card moves only along a transition: a column with no transition from its
  state, or one the user may not make, doesn't take it (greyed out while dragging). A transition
  whose `guard` or `requires` isn't met shows its reason; one with `fields` or `confirm` asks
  first. Each move is the transition itself, so its history, `before` and `effect` run as from the
  edit page, and a move someone else made first is refused (409).
- With `realtime: true`, cards others move move on open boards too.

### The Calendar page

When a collection has `admin.calendar` or `schedule`, the menu gets **Calendar**, right after
Content. It shows every such collection's documents, each in its own colour, and what is scheduled
to publish or unpublish (outlined), across the site. The **Show** card beside it hides some of
them (remembered in each person's browser); the day card lists the day picked, today at first.
Dragging a scheduled publish (or **Move to…**) schedules it again for the new time, for those
who may publish. Clicking opens the document; to create one from a date, use the
collection's own Calendar mode.

Everyone signed in sees it, with only what they may read (scheduled publishes: what they may
edit). With `auth.rbac`, roles get it in Settings → Roles (`calendar`); admins always do.

## Words on the screen {#words}

The admin's own words fit any system, not only a website's content: the dashboard's tiles are
headed by the menu groups they're in ("Sales", "Bookings"), a list's button says **New** and the
collection's singular label ("New Deal"), and nothing calls everything "content". Publish and
Drafts show only for collections with `drafts`. With `admin.brand.name`, the brand's name is the
one in the browser tab, from the first paint.

For the rest, `admin.messages` replaces any of the admin's texts, by language:

```ts
export default defineConfig({
  admin: {
    messages: {
      en: { 'dashboard.subtitle': "Today's sales, at a glance." },
      th: { 'dashboard.subtitle': 'งานของทีมขายวันนี้' },
    },
  },
})
```

- A language you leave out keeps its own texts; `{label}`-style parameters work as in the
  built-in ones.
- The keys are the admin's own (in `packages/admin/app/src/lib/i18n.ts`). They may change in any
  release, outside semver, like the admin's UI endpoints. A key the admin doesn't have is left
  out, with a warning in the browser's console.

## The dashboard {#dashboard}

Without `admin.dashboard`, the dashboard greets, says what is wrong (to admins), counts each
collection under its menu group, and lists drafts, recent edits and what is scheduled. A config
makes its own from numbers and lists of its collections:

```ts
admin: {
  dashboard: [
    { type: 'stat', label: 'My open deals', collection: 'deals',
      where: { owner: { equals: '$me' }, stage: { not_in: ['won', 'lost'] } } },
    { type: 'stat', label: 'Pipeline', collection: 'deals', sum: 'value', roles: ['manager'] },
    { type: 'list', label: 'Closing from today', collection: 'deals',
      where: { closeDate: { gte: '$today' } }, sort: 'closeDate', fields: ['company', 'closeDate'] },
    { panel: 'recent', roles: ['manager'] },
    'collections',
  ],
  home: ({ user }) => (user.role === 'sales' ? '/collections/deals?board=1' : undefined),
}
```

- **`stat`** counts the documents matching `where`, or adds up (`sum`) or averages (`avg`) a
  top-level number field, in the database. Stats stand side by side; a click opens the list,
  filtered alike (or `href`).
- **`list`** shows a few documents by title (`limit`, 1–20), with `fields` beside each.
- Numbers and lists count only what the user may read: a salesperson who reads only their own
  deals sees their own total. `'$me'` and `'$today'` work as [anywhere in a where](./local-api#where-values).
- **The built-in panels by name:** `attention`, `collections`, `drafts`, `recent`, `scheduled` and
  `system`. Name any of them and the list is the whole page, in its order; widgets alone come
  after the page as it always was. `attention` shows to admins wherever it is.
- **Per role:** `roles` on any entry (`{ panel: 'recent', roles: ['manager'] }` for a built-in one)
  and `access` on widgets, so each role sees a page of its own.
- **`admin.home`** opens the admin on another page after login, for everyone or per user; the
  menu's Home still opens the dashboard.

## Time zone

With `timeZone` in the config (see [Configuration](../reference/config)), the admin shows every date
and time in it, and date inputs, scheduled publishing and the list's day filters read what people
type in it too. A post scheduled for 09:00 is 09:00 for everyone, wherever their browser is. Someone
in another zone sees it named next to date inputs ("Time zone: Indochina Time (GMT+7)"). Without
`timeZone`, the admin uses each browser's zone.

## Turning the admin off {#turning-it-off}

A team with an admin app of its own (a company dashboard, a mobile app) can leave this one out:

```ts
export default defineConfig({
  admin: { enabled: false },
  // …
})
```

- Next.js, Nuxt and `easy-cms serve` serve nothing at `admin.path`; in Next.js the admin route
  file answers 404 and can go. The REST and GraphQL APIs, sign-in and sessions work as before.
- The routes only this admin uses (`<api>/admin/ui/*`) answer 404. The others under
  `<api>/admin/` (sign-in settings, audit log, backups, roles…) stay for your app.
- Password, invitation and verification emails link to your site's pages for everyone: set
  `auth.members.pages` (`resetPassword`, `verifyEmail`). Without them, the server warns at start.
- Signing in with a provider ends on your site: the `redirect` given to
  `<api>/auth/<id>/login` when it is a path of this site, else `admin.siteURL` (or `/`).
- Settings made in the admin (sign-in providers, email, backups) are made over the API or in the
  config instead.

`admin: false` is refused, with this way to write it: plugins spread `config.admin`, which keeps
`enabled: false`.

## Next steps

- [Admin theme](./admin-theme): a font, a favicon and a stylesheet of your own.
- [Plugins](./plugins): give a plugin's collections and pages their own group.
- [Fields](./fields): the fields these layouts arrange.
- [Roles](./roles): what each person sees in the menu.
