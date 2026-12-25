import type {
  AuthUser,
  CollectionAccess,
  GlobalAccess,
  ID,
  RequestContext,
  Where,
} from './access.js'
import type { AiConfig, AiFeatureConfig } from './ai.js'
import type { AuditConfig } from './audit.js'
import type { PasswordEmailFn } from './auth/emails.js'
import type { ProviderRoleRule } from './auth/provider-roles.js'
import type { AuthProvider } from './auth/providers.js'
import type { DatabaseAdapter } from './database.js'
import type { EmailAdapter } from './email.js'
import type { ConfigIssue } from './errors.js'
import type { FieldTypeDefinition } from './field-types.js'
import type { AdminComponent, Field, Label } from './fields.js'
import type { IntegrationConfig } from './integrations.js'
import type { EasyCMS, EventMessage } from './local-api.js'
import type { Localization } from './localization.js'
import type { LogsConfig } from './logger.js'
import type { CollectionSearch, SearchAdapter } from './search.js'
import type { StateMachineConfig } from './state-machine.js'
import type { StorageAdapter } from './storage.js'
import type { TaskConfig } from './task-queue.js'
import type { TelemetryConfig } from './telemetry.js'
import type { WebhookConfig } from './webhooks.js'
import type { WorkflowConfig } from './workflows.js'

type Data = Record<string, unknown>
type MaybePromise<T> = T | Promise<T>

export type Operation = 'create' | 'update'

interface HookBase {
  /** The user the operation runs for; `null` for anonymous or trusted Local API calls. */
  readonly user: AuthUser | null
  /** The Local API, e.g. to query other collections or trigger a revalidation. */
  readonly cms: EasyCMS
  /** Slug of the collection or global. */
  readonly slug: string
  /** The request's context (`onRequest`, or `context` of a Local API call); `{}` when there is none. */
  readonly context: RequestContext
}

export type BeforeValidateHook = (
  args: HookBase & { data: Data; operation: Operation; previousDoc?: Data },
) => MaybePromise<Data | undefined>

export type BeforeChangeHook = (
  args: HookBase & { data: Data; operation: Operation; previousDoc?: Data },
) => MaybePromise<Data | undefined>

export type AfterChangeHook = (
  args: HookBase & { doc: Data; operation: Operation; previousDoc?: Data },
) => MaybePromise<void>

export type BeforeDeleteHook = (args: HookBase & { id: ID }) => MaybePromise<void>

export type AfterDeleteHook = (args: HookBase & { id: ID; doc: Data }) => MaybePromise<void>

export type AfterReadHook = (args: HookBase & { doc: Data }) => MaybePromise<Data | undefined>

export interface CollectionHooks {
  readonly beforeValidate?: readonly BeforeValidateHook[]
  readonly beforeChange?: readonly BeforeChangeHook[]
  readonly afterChange?: readonly AfterChangeHook[]
  readonly beforeDelete?: readonly BeforeDeleteHook[]
  readonly afterDelete?: readonly AfterDeleteHook[]
  readonly afterRead?: readonly AfterReadHook[]
}

export interface GlobalHooks {
  readonly beforeValidate?: readonly BeforeValidateHook[]
  readonly beforeChange?: readonly BeforeChangeHook[]
  readonly afterChange?: readonly AfterChangeHook[]
  readonly afterRead?: readonly AfterReadHook[]
}

/**
 * The locales in which a localized `required` field must have a value to be published:
 * `'default'`, the default locale; `'all'`, every locale; `'written'`, the one the save writes,
 * whatever the others hold.
 */
export type RequiredLocales = 'default' | 'all' | 'written'

export interface LocalizationConfig {
  /** Content locales, e.g. `['th', 'en']`. */
  readonly locales: readonly string[]
  /** The locale used when none is given; its values also fill empty ones. Default: the first. */
  readonly defaultLocale?: string
  /** Reads return the default locale's value when a locale's value is empty. Default true. */
  readonly fallback?: boolean
  /**
   * The locales in which a localized `required` field must have a value to be published. Drafts
   * may be incomplete. A collection or global can choose for itself. Default `'written'`; 2.0
   * makes it `'default'`.
   */
  readonly requiredLocales?: RequiredLocales
}

/**
 * Where a document is shown on the site, for live preview in the admin: an absolute URL or a
 * path on the site's origin. Return `null` when the document has no page.
 */
export type PreviewURL = (args: {
  readonly doc: Record<string, unknown>
  /** The content locale being edited (with `localization`), otherwise the admin locale. */
  readonly locale: string
}) => string | null | undefined

export interface VersionsConfig {
  /** Versions kept per document; older ones are deleted. Default 50. */
  readonly keep?: number
}

/** A panel of an edit page's side column: a component, at the top or (default) below the rest. */
export type SidebarPanel =
  | AdminComponent
  | {
      readonly tag: string
      readonly props?: Readonly<Record<string, unknown>>
      /** `top`: right below publishing, above the side fields. Default: below them. */
      readonly position?: 'top'
    }

/**
 * Where the edit page puts its fields: tabs, collapsible sections and rows, by field name. Only
 * how they look: the data stays as the fields say. Fields not placed follow at the end (in the
 * first tab). Top-level fields; sidebar fields stay in the side column.
 *
 * ```ts
 * layout: [
 *   { tab: 'Content', fields: ['title', { row: ['author', 'category'] }, 'body'] },
 *   { tab: 'SEO', fields: ['meta'] },
 * ]
 * ```
 */
export type LayoutNode =
  | string
  | { readonly row: readonly string[] }
  | {
      readonly collapsible: Label
      /** Starts folded. */
      readonly collapsed?: boolean
      readonly description?: Label
      readonly fields: readonly LayoutNode[]
    }
  | { readonly tab: Label; readonly description?: Label; readonly fields: readonly LayoutNode[] }

/** Custom admin components for a collection's or global's edit page. */
export interface ContainerAdmin {
  /** Icon in the admin menu. Default `file-text` for collections, `settings` for globals. */
  readonly icon?: AdminIcon
  /** Its place in its menu group: lower first. Default: after those with one, in config order. */
  readonly order?: number
  /** Panels in the edit page's side column (components from admin modules). */
  readonly sidebar?: readonly SidebarPanel[]
  /** Tabs, collapsible sections and rows of the edit page. See `LayoutNode`. */
  readonly layout?: readonly LayoutNode[]
  /** The edit page: components in its header. See `EditAdmin`. */
  readonly edit?: EditAdmin
  /**
   * Its menu group: a group's id (`admin.nav`), e.g. `shop` or `shop.catalog`; `settings` for
   * Settings; or a label, which makes a group of that name. Default: Content for collections,
   * Settings › Site for globals, its own place for the media library (a `media` collection in
   * your config can give it a group too). `false`: not in the menu, reached by links.
   */
  readonly group?: 'settings' | false | Label
}

export interface CollectionAdmin extends ContainerAdmin {
  /**
   * How the admin opens documents from the list: `drawer` slides a panel over the list, handy
   * for small collections (categories, tags). Default `page`. Collections with drafts, versions
   * or live preview always use the page.
   */
  readonly editIn?: 'page' | 'drawer'
  /**
   * A number that needs attention, next to its menu item: the documents matching `where` (that
   * the user may read), e.g. orders to send. `tone`: `accent` (default), `warning` or `danger`.
   */
  readonly badge?: {
    readonly where: Where
    readonly tone?: 'accent' | 'warning' | 'danger'
    /** What the number counts, for screen readers, e.g. `{ en: 'to send', th: 'รอจัดส่ง' }`. */
    readonly label?: Label
  }
  /** The number of documents beside its menu item. Default `true`. */
  readonly count?: boolean
  /** The list with no documents yet: what to say, and a link, e.g. to a guide. */
  readonly empty?: {
    readonly description?: Label
    readonly link?: { readonly label: Label; readonly href: string }
  }
  readonly list?: CollectionListAdmin
  /** A Calendar mode beside the list, placing documents by date. See `CollectionCalendarAdmin`. */
  readonly calendar?: CollectionCalendarAdmin
  /**
   * A Board mode beside the list (Kanban): one column per value of a select field, or per state
   * of the state machine (ADR-0076). See `CollectionBoardAdmin`.
   */
  readonly board?: CollectionBoardAdmin
  /**
   * With `auth.rbac`: the relationship field to `users` that names a document's owner, e.g.
   * `author`, for roles given "own documents only". Default: who created it (`createdBy`).
   */
  readonly ownerField?: string
  /**
   * Deleting asks more than "Are you sure?", for documents that take much with them (e.g. a
   * tenant): `typeTitle` has the user type the document's title; `impact` is a path under the
   * API, called with `?id=`, that returns `{ message }` (a label) saying what will be lost.
   * Documents are then deleted one at a time, not from a selection.
   */
  readonly confirmDelete?: { readonly typeTitle?: boolean; readonly impact?: string }
  /**
   * Views everyone gets as tabs above the list (#87), before the ones users save: a name and the
   * list's filters, search, sort, columns, page size and row height. Editors can't change them.
   */
  readonly views?: readonly CollectionView[]
  /** `false`: no Export CSV in the list, and `GET <api>/:collection/export.csv` refuses (#89). */
  readonly export?: boolean
  /**
   * Operations roles can be given besides those the collection has, e.g. `['publish']` without
   * `drafts`, for a step a plugin checks itself (the social plugin's posting, #312).
   */
  readonly permissions?: readonly 'publish'[]
}

/** A view of a collection's list in the admin (`admin.views`). */
export interface CollectionView {
  /** Lowercase letters, digits, `-` or `_`: in links, `?view=config:<id>`. */
  readonly id: string
  readonly label: Label
  /** Conditions of the list's filter panel: fields with their operators, joined with AND. */
  readonly where?: Where
  /** The search box's text. */
  readonly search?: string
  /** Field path, `-` prefix for descending. */
  readonly sort?: string
  /** The columns shown beside the title, in order. */
  readonly columns?: readonly string[]
  readonly pageSize?: 10 | 25 | 50 | 100
  readonly density?: 'comfortable' | 'compact'
  /** Opens in Board mode (`admin.board`) instead of the table. */
  readonly board?: boolean
  /** Opens in a layout of `admin.list.layouts` (#387) by its name, or `list` for the table. */
  readonly show?: string
}

/**
 * Where a document sits in the list's Calendar mode: top-level date fields, and optionally a field
 * that colours it. E.g. `{ start: 'startsAt', end: 'endsAt', color: 'category' }`.
 */
export interface CollectionCalendarAdmin {
  /** A top-level date field: when it starts. */
  readonly start: string
  /** A top-level date field: when it ends. Without it, a document takes one hour (or the day). */
  readonly end?: string
  /** A top-level select or relationship field (not hasMany): one colour per value. */
  readonly color?: string
}

/**
 * The list's Board mode (Kanban, #512): `groupBy` a top-level select field (one value, not
 * hasMany), or the state field of the collection's `stateMachine`, whose cards move only along
 * its transitions. E.g. `{ groupBy: 'state', fields: ['amount', 'owner'] }`.
 */
export interface CollectionBoardAdmin {
  /** The field whose values are the columns, in the order of its options (or states). */
  readonly groupBy: string
  /** Up to four more top-level fields shown on each card, below its title. */
  readonly fields?: readonly string[]
}

export interface CollectionListAdmin {
  /**
   * Show the list as a tree: the name of a relationship field to this same collection (e.g.
   * `parent`). Top-level documents come first; their children open below them.
   */
  readonly tree?: string
  /** The list's default order, e.g. `title` or `-updatedAt` (the default). */
  readonly sort?: string
  /**
   * Components from admin modules above the list's table (#508), e.g. a filter of your own. They
   * get `collection`, `user`, `api` and the list's `query`, and may send a `query` event
   * (`detail`: `{ where?, sort?, search?, page? }`): the list loads it and the URL follows. A
   * `where` replaces the list's filter and shows in it, so combine it with `query.where` to keep
   * the user's.
   */
  readonly header?: readonly AdminComponent[]
  /**
   * Ways of showing the list of your own (#387), beside the table, Calendar and Board: a
   * component from an admin module draws the documents in place of the table and its pages
   * (search, filters, saved views and the bar of selected documents stay). Opened with
   * `?show=<name>`.
   */
  readonly layouts?: readonly CollectionListLayout[]
  /** `false`: no table; the list opens in a layout (the `default` one, else the first). */
  readonly table?: false
}

/**
 * A way of showing a collection's list (`admin.list.layouts`, #387), e.g. cards or a map. The
 * component gets the usual element properties and `docs`, `total`, `page`, `totalPages`, `query`,
 * `selection` and `loading`, and may send `query`, `select` (`detail`: the ids chosen), `open`
 * (`detail`: an id) and `navigate`.
 */
export interface CollectionListLayout {
  /**
   * In links, `?show=<name>`: lowercase letters, digits and `-`; not `list`, `calendar` or
   * `board`.
   */
  readonly name: string
  readonly label: Label
  /** Its icon in the list's switcher. Default `layout-grid`. */
  readonly icon?: AdminIcon
  readonly component: AdminComponent
  /** The list opens in it, not the table. One layout at most. */
  readonly default?: boolean
  /** How many documents it gets at a time, at most 1000. Default: the list's page size. */
  readonly limit?: number
}

/** The edit page of a collection's documents or of a global. */
export interface EditAdmin {
  /**
   * Components from admin modules beside Save and Publish (#508). They get the usual element
   * properties (`doc` is the form as edited, not yet saved) and may send `set-field` and
   * `navigate`.
   */
  readonly header?: readonly AdminComponent[]
  /**
   * A component from an admin module in place of the edit page's main form (#390): the title,
   * the fields and the tabs of `admin.layout` (not both). Fields with `position: 'sidebar'` and
   * side panels stay. It gets the usual element properties (`doc` is the form as edited) and
   * `errors` (a field's path → its message after a save), and changes fields with `set-field`.
   */
  readonly component?: AdminComponent
}

export interface CollectionConfig {
  /** URL and table name. Lowercase letters, digits, `-` and `_`. */
  readonly slug: string
  readonly labels?: { readonly singular?: Label; readonly plural?: Label }
  readonly fields: readonly Field[]
  /** Top-level field shown as the document title in the admin UI. */
  readonly useAsTitle?: string
  /** Adds a `status` field (`draft` | `published`). */
  readonly drafts?: boolean
  /**
   * Keep a snapshot of every save, to view history and restore. With `drafts`, a draft saved
   * on a published document is kept as a version and the published document stays live until
   * it is published again.
   */
  readonly versions?: boolean | VersionsConfig
  /** Allow scheduling publish/unpublish for a later time (needs `drafts`). */
  readonly schedule?: boolean
  /** Overrides `localization.requiredLocales` for this one. */
  readonly requiredLocales?: RequiredLocales
  /**
   * HTTP caching of public reads of this content (no login, published only), for a CDN in front.
   * Overrides the config's `httpCache` for this one; `false` keeps every read `no-store`.
   */
  readonly httpCache?: false | HttpCacheTimes
  /**
   * Relevance-ranked search of this collection's published documents with the config's `search`
   * adapter: `cms.search()` and `GET <api>/search`. The fields to index, most important first.
   */
  readonly search?: CollectionSearch
  /** Live preview: the page that shows a document, e.g. `({ doc }) => \`/posts/${doc.slug}\``. */
  readonly preview?: PreviewURL
  /**
   * Apps may subscribe to this collection's changes (ADR-0070): `GET <api>/realtime`, the
   * client's `subscribe()` and `useLive()`, and `cms.subscribe()`. Each save also writes a row
   * of the `realtime-events` table, which needs a migration. Options in the config's `realtime`.
   */
  readonly realtime?: boolean
  readonly access?: CollectionAccess
  readonly hooks?: CollectionHooks
  /** How the collection looks in the admin: its menu item, list, edit page and components. */
  readonly admin?: CollectionAdmin
  /**
   * Buttons that run your code on a document: on its edit page, a list row, or several selected
   * documents (#386). Also `POST <api>/<collection>/<id>/actions/<name>` and `cms.runAction()`.
   */
  readonly actions?: readonly CollectionAction[]
  /**
   * Buttons above the list that run your code on the collection, not on chosen documents (#508),
   * e.g. "Sync now". Also `POST <api>/<collection>/list-actions/<name>` and
   * `cms.runListAction()`.
   */
  readonly listActions?: readonly ListAction[]
  /**
   * States and the transitions between them, e.g. draft → pending → approved (ADR-0076). Adds the
   * state field and one action per transition; the state changes only through
   * `cms.transition()`, and a state may lock fields. See `StateMachineConfig`.
   */
  readonly stateMachine?: StateMachineConfig
}

/** Where an action's button is: the edit page, a list row's menu, the bar of selected documents. */
export type ActionPlace = 'document' | 'row' | 'bulk'

/** The field types an action's form (`fields`) may have. */
export type ActionFieldType =
  'text' | 'textarea' | 'number' | 'select' | 'boolean' | 'date' | 'email' | 'relationship'

/** What an action's `run`, `when` and `access` get. */
export interface ActionArgs {
  /** The document as its edit page shows it: the draft, when there is one. */
  readonly doc: Record<string, unknown> & { readonly id: string | number }
  readonly user: AuthUser
  readonly cms: EasyCMS
  readonly collection: string
}

/** What an action did, for the admin to say: a message, and a page to open. */
export interface ActionResult {
  readonly message?: string
  /** Opened in a new tab, e.g. a quote's PDF or the provider's page. */
  readonly open?: string
}

/** A button that runs your code on a document (#386). */
export interface CollectionAction {
  /** In URLs and the audit log. Lowercase letters, digits and `-`, unique in the collection. */
  readonly name: string
  readonly label: Label
  /** Where its button is. Default: the edit page and list rows. */
  readonly on?: readonly ActionPlace[]
  /** Whether the button shows for this document, e.g. only while a booking is pending. */
  readonly when?: (args: ActionArgs) => boolean | Promise<boolean>
  /** Who may press it. Default: whoever may update the document. */
  readonly access?: (args: ActionArgs) => boolean | Promise<boolean>
  /**
   * Why it can't run on this document now, or `false`/`null` when it can: the button shows,
   * greyed out with the reason, and pressing it is refused with it.
   */
  readonly disabled?: (
    args: ActionArgs,
  ) => string | false | null | undefined | Promise<string | false | null | undefined>
  /**
   * With `auth.rbac`: `admins` (default) makes it a right of its own in Settings → Roles, which
   * only admins have until it is given; `editors` lets every role that may update the
   * collection press it.
   */
  readonly default?: 'admins' | 'editors'
  /** A small form asked before running; its values are `input`. */
  readonly fields?: readonly (Field & { readonly type: ActionFieldType })[]
  /** Asked before running (a form counts as asking). `danger` makes the button red. */
  readonly confirm?: boolean | { readonly text?: Label; readonly danger?: boolean }
  /** Shown as a button of its own on the edit page, not only in its Actions menu. */
  readonly primary?: boolean
  /**
   * Runs on one document at a time (bulk runs it for each). Throw `ActionError` to tell the user
   * why it can't; other errors are logged and shown as a failure.
   */
  readonly run: (
    args: ActionArgs & { readonly input: Readonly<Record<string, unknown>> },
    // `void`: a `run` that returns nothing, as most do.
    // biome-ignore lint/suspicious/noConfusingVoidType: a function returning nothing is `void`
  ) => ActionResult | undefined | Promise<ActionResult | undefined | void> | void
}

/** What a list action's `run`, `when` and `access` get. */
export interface ListActionArgs {
  readonly user: AuthUser
  readonly cms: EasyCMS
  readonly collection: string
}

/**
 * A button above a collection's list that runs your code on the collection (#508), not on chosen
 * documents (those are `actions` with `on: ['bulk']`).
 */
export interface ListAction {
  /**
   * In URLs and the audit log. Lowercase letters, digits and `-`, unique among the collection's
   * actions, list actions and transitions.
   */
  readonly name: string
  readonly label: Label
  /** Whether the button shows for this user, e.g. only while an integration is connected. */
  readonly when?: (args: ListActionArgs) => boolean | Promise<boolean>
  /**
   * Who may press it. Default: whoever may update the collection (its `access.update`, asked
   * without a document).
   */
  readonly access?: (args: ListActionArgs) => boolean | Promise<boolean>
  /** With `auth.rbac`: as `CollectionAction.default`. */
  readonly default?: 'admins' | 'editors'
  /** A small form asked before running; its values are `input`. */
  readonly fields?: readonly (Field & { readonly type: ActionFieldType })[]
  /** Asked before running (a form counts as asking). `danger` makes the button red. */
  readonly confirm?: boolean | { readonly text?: Label; readonly danger?: boolean }
  /**
   * A filled button; the others are outlined, and after two they go in a "More" menu. The list's
   * New button is filled already: keep this for a collection without one (no `create`), so the
   * page has a single main button.
   */
  readonly primary?: boolean
  /**
   * Runs once. `where` is the list's filter when it was pressed (`{}` for none): the documents the
   * user sees are `cms.find(collection, { where, user, overrideAccess: false })`, with
   * `draft: true` in a collection with drafts (the list shows drafts). Throw
   * `ActionError` to tell the user why it can't; other errors are logged and shown as a failure.
   */
  readonly run: (
    args: ListActionArgs & {
      readonly where: Where
      readonly input: Readonly<Record<string, unknown>>
    },
    // biome-ignore lint/suspicious/noConfusingVoidType: a function returning nothing is `void`
  ) => ActionResult | undefined | Promise<ActionResult | undefined | void> | void
}

/** How long a CDN may keep a public read. */
export interface HttpCacheTimes {
  /** Seconds a CDN serves it without asking again (`s-maxage`). Default 60. */
  readonly sMaxAge?: number
  /** Seconds after that it may still serve it while it fetches a fresh one. Default 300. */
  readonly staleWhileRevalidate?: number
}

export interface HttpCacheConfig extends HttpCacheTimes {
  /**
   * Called after public content changes, with the cache tags of what changed: purge them from
   * your CDN, or call Next's `revalidateTag` for each. Not awaited; a failure is logged.
   */
  readonly purge?: (tags: string[]) => void | Promise<void>
}

export interface GlobalConfig {
  readonly slug: string
  readonly label?: Label
  readonly fields: readonly Field[]
  readonly drafts?: boolean
  /** Keep a snapshot of every save. See `CollectionConfig.versions`. */
  readonly versions?: boolean | VersionsConfig
  /** Allow scheduling publish/unpublish for a later time (needs `drafts`). */
  readonly schedule?: boolean
  /** Overrides `localization.requiredLocales` for this one. */
  readonly requiredLocales?: RequiredLocales
  /**
   * HTTP caching of public reads of this content (no login, published only), for a CDN in front.
   * Overrides the config's `httpCache` for this one; `false` keeps every read `no-store`.
   */
  readonly httpCache?: false | HttpCacheTimes
  /** Live preview: the page that shows the global. See `CollectionConfig.preview`. */
  readonly preview?: PreviewURL
  readonly access?: GlobalAccess
  readonly hooks?: GlobalHooks
  /**
   * One value per scope, e.g. per tenant (usually set by a plugin): the scope of a call, from its
   * context (`onRequest`). A string keeps a value of its own; `undefined` the shared value; `null`
   * means the call has none, so reads give the global empty and changes are refused.
   */
  readonly scope?: (args: {
    readonly context: RequestContext
    readonly user: AuthUser | null
  }) => string | null | undefined
  /** How the global looks in the admin: its menu item, edit page and components. */
  readonly admin?: ContainerAdmin
}

export type AdminLocale = 'en' | 'th'

/** Icons a collection or global can show in the admin menu ([Lucide](https://lucide.dev) names). */
export const ADMIN_ICONS = [
  'file-text',
  'newspaper',
  'book-open',
  'notebook',
  'folder',
  'tag',
  'tags',
  'image',
  'images',
  'video',
  'music',
  'file',
  'users',
  'user',
  'building',
  'store',
  'shopping-bag',
  'shopping-cart',
  'package',
  'box',
  'calendar',
  'calendar-days',
  'map-pin',
  'globe',
  'house',
  'layout-grid',
  'layers',
  'star',
  'heart',
  'message-square',
  'mail',
  'phone',
  'briefcase',
  'graduation-cap',
  'utensils',
  'car',
  'settings',
  'sliders-horizontal',
  'palette',
  'megaphone',
  'bell',
  'link',
  'quote',
  'circle-help',
  'award',
  'ticket',
  'camera',
  'key',
  'chart-column',
  'chart-line',
] as const

export type AdminIcon = (typeof ADMIN_ICONS)[number]

/** The admin's texts by language: `{ en?: { [key]: text }, th?: { … } }` (`admin.messages`). */
export type AdminMessages = { readonly [L in AdminLocale]?: Readonly<Record<string, string>> }

/** Your or your client's brand in the admin UI. */
export interface AdminBrand {
  /** Shown in the menu, on the login page and in the browser tab. Default "Easy CMS". */
  readonly name?: string
  /** Logo URL: a path on your site (`/logo.svg`) or an `https://` address. */
  readonly logo?: string
  /** Main color as `#rrggbb`; lighter and darker shades are derived from it. */
  readonly color?: string
  /**
   * The admin's font. It comes before the admin's own fonts, which still draw any letter it
   * lacks (Thai included). See {@link AdminFont}.
   */
  readonly font?: AdminFont
  /**
   * The browser tab's icon: a path on your site (`/favicon.svg`) or an `https://` address, SVG,
   * PNG or ICO. Default: the admin's icon, in `color` when set.
   */
  readonly favicon?: string
}

/**
 * A font for the admin (`admin.brand.font`), e.g. from Google Fonts:
 *
 * ```ts
 * font: {
 *   family: 'IBM Plex Sans Thai',
 *   stylesheet: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;600&display=swap',
 * }
 * ```
 *
 * Only the origins named here are added to the admin's Content Security Policy.
 */
export interface AdminFont {
  /** Its `font-family` name, e.g. `'IBM Plex Sans Thai'`. */
  readonly family: string
  /**
   * The stylesheet with its `@font-face` rules: an `https://` URL or a path on your site. Its
   * origin joins the CSP's `style-src`. Leave it out when `admin.css` has the `@font-face` rules
   * (files on your own site need no CSP change).
   */
  readonly stylesheet?: string
  /**
   * Origins the font files come from, for the CSP's `font-src`, e.g. `['https://fonts.bunny.net']`.
   * `https://fonts.gstatic.com` is added by itself for a Google Fonts stylesheet.
   */
  readonly origins?: readonly string[]
}

/** A group of the admin menu (`admin.nav`). */
export interface NavGroup {
  /** Lowercase letters, digits and `-`; children are named `<parent>.<child>`, e.g. `shop.catalog`. */
  readonly id: string
  readonly label: Label
  readonly icon?: AdminIcon
  /** Its place among the groups: lower first. Content is 0, the media library 10, Settings 1000. */
  readonly order?: number
  /** Groups inside it, one level. */
  readonly children?: readonly Omit<NavGroup, 'children'>[]
}

/** An entry of the command palette (⌘K) that opens a page of the admin. */
export interface AdminCommand {
  readonly label: Label
  /** A path in the admin, e.g. `/collections/orders?f_status=paid`. */
  readonly href: string
  readonly icon?: AdminIcon
  /** Words that find it besides its label. */
  readonly keywords?: readonly string[]
}

/** Who may see an admin page or dashboard widget. Default: every logged-in user. */
export type AdminViewAccess = (args: { readonly user: AuthUser }) => boolean | Promise<boolean>

/** A page of its own in the admin, e.g. a plugin's report, at `<admin>/p/<path>`. */
export interface AdminPage {
  /** Its address under `<admin>/p/`: lowercase letters, digits and `-`, e.g. `forms-overview`. */
  readonly path: string
  /** The page's body: a Web Component from an admin module. The admin draws the header. */
  readonly component: AdminComponent
  /** Its title in the header and the menu. */
  readonly label: Label
  /** Icon in the admin menu. Default `file-text`. */
  readonly icon?: AdminIcon
  /**
   * Its menu group: `content` (default), `settings`, a group's id (`admin.nav`) or a label; `false`:
   * not listed, reached by links.
   */
  readonly group?: 'content' | 'settings' | false | Label
  /** Its place in its menu group: lower first. Default: after those with one, in config order. */
  readonly order?: number
  /** Who may open it. Pages a user may not open are left out of their admin. */
  readonly access?: AdminViewAccess
}

/** A panel on the admin's dashboard: a Web Component of an admin module. */
export interface DashboardWidget {
  /**
   * What roles are given in Settings → Roles (`widget:<id>`): keep it when the component's tag
   * changes. Default: the component's tag.
   */
  readonly id?: string
  /** A Web Component from an admin module. */
  readonly component: AdminComponent
  /** `half` (default): the side column, beside drafts and recent edits; `full`: below both. */
  readonly width?: 'half' | 'full'
  /** Its name in Settings → Roles (`auth.rbac`). Default: the component's tag. */
  readonly label?: Label
  /** Who sees it. */
  readonly access?: AdminViewAccess
  /** Only users with one of these roles see it. */
  readonly roles?: readonly string[]
}

/**
 * The dashboard's own panels, by name (ADR-0078): `attention` (what is wrong, admins only),
 * `collections` (a number per collection, under the menu's groups), `drafts`, `recent`,
 * `scheduled`, `system` (admins only).
 */
export type DashboardPanelName =
  'attention' | 'collections' | 'drafts' | 'recent' | 'scheduled' | 'system'

/** A built-in panel for some roles only, e.g. `{ panel: 'recent', roles: ['editor'] }`. */
export interface DashboardPanel {
  readonly panel: DashboardPanelName
  readonly roles?: readonly string[]
}

/** What a stat and a list widget have in common. */
interface DashboardQuery {
  /** Unique among the dashboard's widgets. Default: `<type>-<its place in the list>`. */
  readonly id?: string
  readonly label: Label
  readonly collection: string
  /** Which documents, as in `find`; `'$me'`, `'$today'`… work. Within the user's read access. */
  readonly where?: Where
  /** Where a click goes: a path in the admin. Default: the collection's list, filtered alike. */
  readonly href?: string
  readonly roles?: readonly string[]
  readonly access?: AdminViewAccess
}

/** A number: how many documents, or the sum or average of a number field (ADR-0078). */
export interface DashboardStat extends DashboardQuery {
  readonly type: 'stat'
  /** A top-level number field to add up instead of counting. */
  readonly sum?: string
  /** A top-level number field to average instead of counting. */
  readonly avg?: string
}

/** A few documents, by title, e.g. today's bookings (ADR-0078). */
export interface DashboardList extends DashboardQuery {
  readonly type: 'list'
  /** As in `find`. Default `-updatedAt`. */
  readonly sort?: string
  /** How many, 1 to 20. Default 5. */
  readonly limit?: number
  /** Top-level fields shown beside each title, e.g. `['start', 'staff']`. */
  readonly fields?: readonly string[]
  /** `half` (default) or `full`. */
  readonly width?: 'half' | 'full'
}

/**
 * One entry of `admin.dashboard`. Widgets alone (stats, lists, components) come after the
 * built-in panels; name any built-in panel and the list is the whole page, in its order.
 */
export type DashboardItem =
  DashboardPanelName | DashboardPanel | DashboardStat | DashboardList | DashboardWidget

export interface AdminConfig {
  /**
   * `false`: no admin UI in Next.js, Nuxt or `easy-cms serve`, for a team with an admin app of
   * its own. The API (but `admin/ui/*`), auth and sessions work as before; emails link to
   * `auth.members.pages`. Default `true`.
   */
  readonly enabled?: boolean
  /** Where the admin UI is served. Default `/admin`. */
  readonly path?: string
  /** Default admin UI language. Default `en`. */
  readonly locale?: AdminLocale
  /** Name, logo and color of the admin UI. */
  readonly brand?: AdminBrand
  /**
   * Your own texts for the admin, by language and message key (ADR-0078), e.g.
   * `{ th: { 'dashboard.subtitle': 'งานของทีมขายวันนี้' } }`. A language you leave out keeps its
   * built-in texts. The keys are the admin's own (see the admin guide) and may change in any
   * release: they are outside semver, like `admin/ui/*`.
   */
  readonly messages?: AdminMessages
  /**
   * The public site, for the admin's "View site" link: a path (`/`) or an `https://` URL.
   * Default `/` with Nuxt and Next.js; none with the standalone server.
   */
  readonly siteURL?: string
  /**
   * The admin menu's groups, which collections, globals and pages name in `admin.group`, e.g.
   * `{ id: 'shop', label: 'Shop', icon: 'store', children: [{ id: 'catalog', label: 'Catalog' }] }`.
   * Built in: `content` and `settings` (with `site`, `people` and `system`); declaring one of
   * their ids changes its label, icon or order. Plugins declare their own.
   */
  readonly nav?: readonly NavGroup[]
  /** More entries of the command palette (⌘K), e.g. a plugin's page with a filter. */
  readonly commands?: readonly AdminCommand[]
  /**
   * JavaScript modules the admin loads after login, which define Web Components used by
   * fields (`admin.component`, `admin.after`) and edit pages (`admin.sidebar`). Each entry is a
   * package export (`'@easy-cms/plugin-seo/admin'`) or a file path relative to the project root
   * (`'./admin/color-picker.js'`), resolved on the server. A module must be one self-contained ES
   * module file. Remote URLs are not allowed.
   */
  readonly modules?: readonly string[]
  /**
   * Stylesheets for the admin, loaded after its own (login page included), to restyle it: a
   * package export or a file path relative to the project root, like `modules`. The admin's CSS
   * variables (`--brand`, `--surface`, `--radius`, `--font`…) and `data-ecms="…"` hooks are a
   * contract that changes only with a changelog note; other selectors work but may change in any
   * release. Plugins' stylesheets come first, the config's own last, so yours win.
   */
  readonly css?: readonly string[]
  /** Pages of their own, e.g. from plugins, at `<admin>/p/<path>`. */
  readonly pages?: readonly AdminPage[]
  /**
   * The dashboard (ADR-0078): stats and lists made from your collections, components, and the
   * built-in panels by name. Widgets alone come after the built-in panels; naming any built-in
   * panel makes the list the whole page. `attention` shows to admins whatever the list says.
   *
   * ```ts
   * dashboard: [
   *   { type: 'stat', label: 'My open deals', collection: 'deals', where: { owner: { equals: '$me' } } },
   *   { type: 'stat', label: 'Pipeline', collection: 'deals', sum: 'value', roles: ['manager'] },
   *   { type: 'list', label: 'Today', collection: 'bookings', where: { start: { gte: '$today' } }, sort: 'start' },
   *   'recent',
   * ]
   * ```
   */
  readonly dashboard?: readonly DashboardItem[]
  /**
   * The page the admin opens on after login: a path in the admin, e.g.
   * `'/collections/bookings?view=today'`, or one for each user. Default: the dashboard, which the
   * Home item of the menu still opens.
   */
  readonly home?: string | ((args: { readonly user: AuthUser }) => string | undefined)
  /**
   * A choice at the top of the menu that applies to everything in the admin, e.g. the tenant
   * (usually set by a plugin). The choice is kept in a cookie, which every request of the admin
   * sends; `onRequest` reads it.
   */
  readonly switcher?: AdminSwitcher | false
}

/** See `AdminConfig.switcher`. */
export interface AdminSwitcher {
  /** Cookie that keeps the choice, e.g. `ecms-tenant`. */
  readonly cookie: string
  readonly label: Label
  /**
   * Path under the API that lists the choices for the logged-in user:
   * `{ options: [{ value, label }], all?: Label }`, with `all` to offer "all of them" (value `*`).
   */
  readonly options: string
}

export interface ImageSize {
  /** Key in `media.sizes`, e.g. `thumbnail`. */
  readonly name: string
  readonly width: number
  readonly height?: number
  /** How to fit when both width and height are set. Default `cover`. */
  readonly fit?: 'cover' | 'contain' | 'inside'
}

/**
 * Uploads from a link: the server downloads the file (`cms.uploadFromURL`, `POST <api>/media`
 * with `{ url }`, "From a link" in the admin).
 */
export interface UploadFromURLConfig {
  /**
   * Hosts files may come from: `images.example.com`, `*.example.com` (its subdomains, not
   * `example.com` itself) or `*` for any public host. Checked at every redirect too.
   */
  readonly allowedHosts: readonly string[]
  /**
   * Also download from private network addresses (`10.x`, `192.168.x`, `localhost`…), e.g. an
   * intranet. Off by default: links could then reach services that are not meant to be public.
   */
  readonly allowPrivate?: boolean
}

export interface UploadConfig {
  /** Directory for uploaded files with the default local storage, relative to the project root. Default `uploads`. */
  readonly dir?: string
  /** Maximum file size in bytes. Default 10 MB. */
  readonly maxFileSize?: number
  /** Allowed MIME types, detected from file contents. `image/*` style wildcards are allowed. */
  readonly mimeTypes?: readonly string[]
  /** Where files are stored. Default: local disk in `dir`. */
  readonly storage?: StorageAdapter
  /** Resized copies generated for images when `sharp` is installed. */
  readonly imageSizes?: readonly ImageSize[]
  /** Lets users upload from a link. Off by default. */
  readonly fromURL?: UploadFromURLConfig
  /**
   * Folders in the media library (`media-folders`; a file is in one folder at most). With
   * `auth.rbac`, admins can also choose which roles see and change each folder. Off by default.
   */
  readonly folders?: boolean
  /**
   * Where files in private folders are kept: never served publicly, only through the API to
   * users who may see them or with `cms.signedMediaURL()`. Default: `storage`, when it has no
   * public URL (the local disk, Netlify Blobs); a storage with public URLs (S3 with `publicURL`,
   * a public Vercel Blob store) needs one, e.g. `vercelBlobStorage({ access: 'private' })`.
   */
  readonly privateStorage?: StorageAdapter
}

export interface RoutesConfig {
  /** Where the REST API is served. Default `/api/cms`. */
  readonly api?: string
}

/**
 * People who sign in on the site rather than to the admin, e.g. customers of a shop.
 */
export interface MembersConfig {
  /**
   * Their roles, also listed in `roles`. Members never get into the admin, and access that
   * defaults to logged-in users (`isStaff`) doesn't count them: give them access in the
   * collections they use, e.g. with `isSignedIn`.
   */
  readonly roles: readonly string[]
  /** Visitors create their own account: `POST <api>/auth/signup`. */
  readonly signUp?: MembersSignup
  /**
   * The site's pages that open the links of members' emails, given `?token=`: paths on
   * `admin.siteURL` (else `serverURL`), or full URLs. Without them, links go to the admin's pages.
   */
  readonly pages?: {
    /** Confirms the email of a new account: `POST <api>/auth/verify-email` with the token. */
    readonly verifyEmail?: string
    /** Sets a forgotten password: `POST <api>/auth/reset-password` with the token. */
    readonly resetPassword?: string
  }
  /** Your own text for the email that confirms an address. Default: English or Thai. */
  readonly emails?: { readonly verifyEmail?: PasswordEmailFn }
}

export interface MembersSignup {
  /** The role new accounts get: one of `members.roles`. */
  readonly role: string
  /** New accounts confirm their email with a link before signing in. Default `true`. */
  readonly verifyEmail?: boolean
  /** Cloudflare Turnstile, checked on every sign-up when set. */
  readonly turnstile?: { readonly siteKey: string; readonly secretKey: string }
}

export interface AuthConfig {
  /**
   * Roles a user can have. Must include `admin`. Default `['admin', 'editor']`. With `rbac`, these
   * are the roles that always exist; admins can add more in Settings → Roles.
   */
  readonly roles?: readonly string[]
  /**
   * Roles and their permissions from the admin (Settings → Roles): admins tick what each role
   * may do with each collection, global and admin page, on top of access rules. Default `false`.
   */
  readonly rbac?: boolean
  /** Session lifetime in seconds. Default 7 days. */
  readonly tokenExpiration?: number
  /**
   * Seconds without a request after which a session of staff ends, within `tokenExpiration`.
   * Default 24 hours; `false`: never. Site members (`members`) stay signed in for `tokenExpiration`.
   */
  readonly idleTimeout?: number | false
  /** Failed logins allowed per email (and IP) within `lockWindow`. Default 5. */
  readonly maxLoginAttempts?: number
  /** Window for `maxLoginAttempts`, in seconds. Default 15 minutes. */
  readonly lockWindow?: number
  /**
   * Origins allowed to send cookie-authenticated requests, besides the API's own origin.
   * Needed when the admin or frontend is served from another origin, or behind a proxy that rewrites the host.
   */
  readonly trustedOrigins?: readonly string[]
  /**
   * How long a "forgot password" link works, in seconds. Default 1 hour. Links work once: setting
   * the password ends them. Needs `email` and, in production, `serverURL` for the link.
   */
  readonly resetPasswordExpiration?: number
  /** How long an invitation link works, in seconds. Default 7 days. */
  readonly inviteExpiration?: number
  /**
   * Signing in to the admin with outside accounts, e.g. `[google({ clientId, clientSecret })]`
   * from `@easy-cms/auth-oauth`. Users are matched by their verified email.
   */
  readonly providers?: readonly AuthProvider[]
  /**
   * With `providers`: people from these email domains who sign in for the first time get an
   * account with `role` (default: as new users). Without it, only existing users can sign in.
   */
  readonly providerSignUp?: { readonly domains: readonly string[]; readonly role?: string }
  /**
   * Roles from the groups people are in at a provider, by provider id. Everyone who signs in with
   * that provider gets their role from it each time, and nobody can change it in the admin:
   *
   *   providerRoles: {
   *     microsoft: { groups: [{ group: '<Object ID>', role: 'admin' }], default: 'viewer' },
   *   }
   *
   * The first group they are in decides. In none of them, they get `default`, or can't sign in.
   */
  readonly providerRoles?: Readonly<Record<string, ProviderRoleRule>>
  /**
   * Who may sign in with a password; everyone else signs in with `providers`. Default `true`:
   * everyone. `false`: only admins (a way in when the provider is down). `{ breakGlass: [emails] }`:
   * only those accounts, for organisations that require single sign-on (and its MFA) for every
   * other account, admins included. A change ends the sessions of accounts that may no longer use a
   * password, and is recorded in the audit log, as is each sign-in of a break-glass account.
   */
  readonly password?: boolean | PasswordPolicy
  /**
   * Codes from an authenticator app when signing in with a password. Everyone on the staff can turn
   * them on for themselves; accounts with one of `requiredRoles` (e.g. `['admin']`) must, the next
   * time they sign in. Not for single sign-on, `members` or API keys.
   */
  readonly totp?: {
    readonly requiredRoles?: readonly string[]
    /**
     * Roles a stored user has besides `role`, e.g. in a tenant: one of `requiredRoles` among them
     * counts too. Set by plugins.
     */
    readonly rolesOf?: (user: Readonly<Record<string, unknown>>) => readonly string[]
  }
  /**
   * Keeps sign-in as the code sets it: admins can't turn on providers from Integrations or turn
   * off `providers`. Default `false`.
   */
  readonly locked?: boolean
  /**
   * A code the first admin must enter to create their account, so nobody else can claim a
   * freshly deployed site. Default: the `EASY_CMS_SETUP_CODE` environment variable; without it,
   * production asks for one it writes to the server log, and development asks for none. `false`:
   * never asked, e.g. on a network only you can reach.
   */
  readonly setupCode?: string | false
  /**
   * Refuses new passwords known from data breaches, asking Have I Been Pwned with the first 5
   * characters of the password's SHA-1 hash (the password never leaves the server). When the
   * service can't be reached the password is accepted, with a line in the log. `{ url }`: a mirror
   * of its range API. Default `false`; on in new projects.
   */
  readonly breachedPasswords?: boolean | { readonly url: string }
  /**
   * People who sign in on the site, not to the admin, e.g. customers: their roles, signing up,
   * and the pages their email links open.
   */
  readonly members?: MembersConfig
  /** Your own text for the password emails, e.g. in your brand's voice. Default: English or Thai. */
  readonly emails?: {
    readonly resetPassword?: PasswordEmailFn
    readonly invite?: PasswordEmailFn
    readonly passwordChanged?: PasswordEmailFn
    /** An authenticator app was turned on, off or reset, or a recovery code used (`change`). */
    readonly totp?: PasswordEmailFn
    /** The account's email changed, or a provider was linked or unlinked (`account`). */
    readonly account?: PasswordEmailFn
  }
}

/** `auth.password` with break-glass accounts: the only ones that sign in with a password. */
export interface PasswordPolicy {
  /** Emails of the accounts that may still use a password, e.g. one kept for when the provider is down. */
  readonly breakGlass: readonly string[]
}

/** `realtime` in the config: how long events are kept, and how subscribers are served. */
export interface RealtimeConfig {
  /**
   * Hours events are kept, for clients that reconnect with `Last-Event-ID`. A client away for
   * longer gets `reset` and loads again. Default 24.
   */
  readonly retentionHours?: number
  /**
   * How often each server reads new events from the database, in ms: saves on other instances
   * reach its subscribers within about this long. Default 1000.
   */
  readonly pollMs?: number
  /** A comment sent this often, in ms, so proxies don't close a quiet stream. Default 25000. */
  readonly heartbeatMs?: number
  /**
   * Open streams per signed-in user or API key, or per IP for visitors, on one server. More get
   * `429`. Default 10.
   */
  readonly maxPerUser?: number
  /** Open streams on one server; more get `503`. Default 1000. */
  readonly maxConnections?: number
}

export interface RateLimitConfig {
  /** Seconds each count lasts. Default 60. */
  readonly window?: number
  /**
   * Requests per window from one IP without signing in. Default 300; `false`: no limit. Needs the
   * client's IP: behind a proxy, set `trustProxy` on the adapter (without it, visitors aren't
   * limited, and the log says so once).
   */
  readonly anonymous?: number | false
  /** Requests per window from one signed-in user (the admin included). Default 1200; `false`: no limit. */
  readonly users?: number | false
  /** Requests per window with one API key. Default 1200; `false`: no limit. */
  readonly apiKeys?: number | false
}

/** What `onRequest` receives. */
export interface OnRequestArgs {
  readonly headers: Headers
  /** The request's URL; `undefined` when only headers are known (`cms.forRequest(headers)`). */
  readonly url: URL | undefined
  /** The user of the session or API key, before `onRequest` changes it; `null` when anonymous. */
  readonly user: AuthUser | null
  readonly cms: EasyCMS
}

/**
 * Runs on each API request (REST, plugin endpoints, `cms.forRequest`) after the user is known:
 * returns the request's `context` (e.g. the tenant it works in, from a header) and may change the
 * user (e.g. their role in that tenant, `scoped`). Plugins that set it call the one before.
 */
export type OnRequest = (args: OnRequestArgs) => MaybePromise<
  | {
      readonly user?: AuthUser | null
      readonly context?: RequestContext
    }
  | undefined
>

/** What `onResponse` receives. */
export interface OnResponseArgs {
  readonly request: Request
  readonly url: URL
  /** The response so far: the API's, or what an `onResponse` before this one returned. */
  readonly response: Response
  /** The request's user; `null` when anonymous, or before it was known (e.g. a bad API key). */
  readonly user: AuthUser | null
  /** The request's context (`onRequest`). */
  readonly context: RequestContext
  readonly cms: EasyCMS
}

/**
 * Runs on each API response (REST, plugin endpoints, errors included; not health probes or CORS
 * preflights), e.g. to add headers or log. Return a `Response` to send instead, or nothing to
 * keep it. Several run in order, each given the one before's response. A failing one is logged and
 * skipped.
 */
export type OnResponse = (args: OnResponseArgs) => MaybePromise<Response | undefined>

/** What `onError` receives. */
export interface OnErrorArgs {
  /** What was thrown: an Easy CMS error (`ValidationError`, `ForbiddenError`…) or anything else. */
  readonly error: unknown
  /** The status the API answers with: the error's, or 500. */
  readonly status: number
  readonly request: Request
  readonly url: URL
  readonly user: AuthUser | null
  readonly context: RequestContext
  readonly cms: EasyCMS
}

/**
 * Runs when an API request fails, before the error response is made: report the error (e.g. to
 * Sentry), or return a `Response` to send instead of the API's error body. Several run in order;
 * the first `Response` returned is sent. A failing one is logged and skipped.
 */
export type OnError = (args: OnErrorArgs) => MaybePromise<Response | undefined>

/** What an endpoint's `access` receives. */
export interface EndpointAccessArgs {
  readonly user: AuthUser | null
  readonly context: RequestContext
  readonly request: Request
  readonly url: URL
  /** Values of `:name` segments in the endpoint's path. */
  readonly params: Readonly<Record<string, string>>
  readonly cms: EasyCMS
}

/** What an endpoint's handler receives. */
export interface EndpointRequest {
  readonly request: Request
  readonly url: URL
  /** Values of `:name` segments in the endpoint's path. */
  readonly params: Readonly<Record<string, string>>
  /** The logged-in user (session cookie or Bearer token), or `null`. */
  readonly user: AuthUser | null
  /** The request's context (`onRequest`): pass it to the Local API with `user`. */
  readonly context: RequestContext
  /** The client's IP address, when the adapter knows it (e.g. to rate-limit a public form). */
  readonly ip: string | undefined
  /** The Local API. Pass `{ user, overrideAccess: false }` to apply the user's access rules. */
  readonly cms: EasyCMS
  /** The request's JSON body, which must be an object (at most 1 MB). */
  json(): Promise<Record<string, unknown>>
  /** The request's body as text, as sent (at most 1 MB), e.g. to check a webhook's signature. */
  text(): Promise<string>
}

/**
 * Work that runs with the scheduled jobs: every minute in a server, or each time a cron calls
 * `GET <api>/jobs/run`. E.g. a plugin's clean-up.
 */
export interface JobConfig {
  /** Unique, e.g. `ecommerce:carts`. */
  readonly name: string
  /**
   * At most this often, in seconds. Default: every run, or a day with `at`. The last run is kept
   * in the database, so it holds across processes and serverless invocations.
   */
  readonly every?: number
  /**
   * At this time of day, as `HH:MM` in `timeZone`: once a day, or every few days when `every` is
   * a number of whole days (e.g. `604800`, weekly). Missed (e.g. the server was down), it runs
   * once as soon as jobs run again.
   */
  readonly at?: string
  /**
   * Admins may change how often it runs (and at what time) in Settings → Jobs, and go back to
   * this config's schedule. Any job can be paused there. Default `false`.
   */
  readonly adminSchedule?: boolean
  readonly run: (args: { readonly cms: EasyCMS; readonly now: Date }) => MaybePromise<unknown>
}

/** An `easy-cms <name> [args…]` command. Built-in commands keep their names. */
export interface CliCommand {
  /** Lowercase, e.g. `nested:rebuild`. */
  readonly name: string
  /** One line for `easy-cms --help`. */
  readonly description: string
  /** Shown by `easy-cms <name> --help`. */
  readonly help?: string
  /** Runs with the CMS open (no schema push); return a non-zero exit code on failure. */
  readonly run: (args: {
    readonly cms: EasyCMS
    /** Positional arguments after the command name. */
    readonly args: readonly string[]
    /** `--name value` and `--name` (true) after the command name, e.g. `{ dryRun: true }`. */
    readonly flags: Readonly<Record<string, string | boolean>>
    readonly log: (line: string) => void
  }) => MaybePromise<number | undefined>
}

/**
 * A custom REST endpoint, served under `routes.api`. Writes from the browser pass the same
 * CSRF check as the built-in endpoints.
 */
export interface Endpoint {
  /**
   * Path under the API, e.g. `/seo/generate` or `/stats/:collection`. The first segment must
   * not be a collection slug or one of `users`, `globals`, `admin`, `jobs`. With `root`, the
   * path from the site's root, outside the API and the admin.
   */
  readonly path: string
  readonly method: 'get' | 'post' | 'put' | 'patch' | 'delete'
  /**
   * Serve the path from the site's root instead of under `routes.api`, e.g. `/robots.txt`.
   * Only the standalone server (`easy-cms serve`) serves these; a Nuxt or Next.js app owns its
   * root, so plugins also offer a helper to use in the app's own route. Default false.
   */
  readonly root?: boolean
  /**
   * Who may call it. `false`: `401` without a user, `403` with one, before the handler runs.
   * Default: everyone (the handler checks `user` itself).
   */
  readonly access?: (args: EndpointAccessArgs) => MaybePromise<boolean>
  /**
   * Returns a `Response`, or a value that is sent as JSON. Throw an Easy CMS error
   * (`UnauthorizedError`, `ForbiddenError`, `ValidationError`, `NotFoundError`) for error responses.
   */
  readonly handler: (request: EndpointRequest) => MaybePromise<unknown>
}

/** A plugin's package and version, listed for admins on the dashboard (System). */
/** The version of what plugins are written against (`definePlugin`, `Config`, hooks, endpoints). */
export const PLUGIN_API_VERSION = 1

export interface PluginInfo {
  /** Usually the package name, e.g. `@acme/easy-cms-plugin-stats`. */
  readonly name: string
  readonly version?: string
  /**
   * The plugin API the plugin is written for (`PLUGIN_API_VERSION`). Easy CMS refuses to start
   * with a plugin of another one, saying what to upgrade. Leave it out to skip the check.
   */
  readonly apiVersion?: number
}

/** Receives the config and returns a modified copy. Runs before validation. */
export type Plugin = ((config: Config) => MaybePromise<Config>) & {
  /** Set by `definePlugin(plugin, info)`. */
  readonly info?: PluginInfo
}

/** Holds a plugin's `PluginTypes` at the type level only: nothing is stored at runtime. */
declare const PLUGIN_TYPES: unique symbol

/**
 * What a plugin adds, for the document types inferred from the config: fields on collections
 * and globals (by slug), and whole collections. Field types are written like config fields,
 * e.g. `{ fields: { posts: readonly [{ readonly name: 'meta'; readonly type: 'group'; … }] } }`.
 */
export interface PluginTypes {
  readonly fields?: { readonly [collection: string]: readonly Field[] }
  readonly globalFields?: { readonly [global: string]: readonly Field[] }
  readonly collections?: readonly CollectionConfig[]
}

/** A plugin that tells the type system what it adds (see `definePlugin`). */
export type TypedPlugin<T extends PluginTypes> = Plugin & { readonly [PLUGIN_TYPES]?: T }

/**
 * Returns the plugin with what it adds as types, so `cms.find()` and `CollectionDocument` know
 * the plugin's fields; `info` (its name and version) is listed for admins on the dashboard:
 *
 * ```ts
 * export const colorPlugin = (options: { collections: readonly string[] }) =>
 *   definePlugin<{ fields: { posts: readonly [{ readonly name: 'color'; readonly type: 'text' }] } }>(
 *     (config) => ({ ...config, collections: … }),
 *     { name: '@acme/easy-cms-plugin-color', version: '1.2.0' },
 *   )
 * ```
 */
export function definePlugin<const T extends PluginTypes = Record<never, never>>(
  plugin: Plugin,
  info?: PluginInfo,
): TypedPlugin<T> {
  if (info) Object.defineProperty(plugin, 'info', { value: info, configurable: true })
  return plugin
}

/**
 * Database backups (Settings → Backups): one compressed SQLite file each. `frequency`, `at` and
 * `keep` are defaults an admin can change in Settings → Backups, unless `locked`.
 */
export interface BackupsConfig {
  /** Back up automatically every day or week. Default: only by hand. */
  readonly frequency?: 'daily' | 'weekly'
  /** When, as `HH:MM` in `timeZone` (the server's by default). Default `03:00`. */
  readonly at?: string
  /** How many finished backups to keep; older ones are deleted. Default 7. */
  readonly keep?: number
  /** `frequency`, `at` and `keep`, where set here, can't be changed in the admin. Default `false`. */
  readonly locked?: boolean
  /** Folder for the default local storage, from the project root. Default `backups`. Never served publicly. */
  readonly dir?: string
  /** Where backups are stored instead, e.g. `s3Storage()` with a private bucket. */
  readonly storage?: StorageAdapter
  /**
   * Encrypts the backup files (AES-256-GCM), so a leaked bucket or disk holds nothing readable.
   * At least 32 characters, e.g. from `process.env.EASY_CMS_BACKUP_KEY`; keep a copy somewhere
   * other than the backups: without it they can't be restored. Downloads from the admin are
   * decrypted; `easy-cms backup:decrypt <file>` decrypts one by hand.
   */
  readonly encryptionKey?: string
  /**
   * For Postgres: the SQLite adapter that writes the backup file, `sqlite` from
   * `@easy-cms/db-sqlite`. SQLite databases back themselves up and don't need it.
   */
  readonly sqlite?: (options: { url: string; tablePrefix?: string }) => DatabaseAdapter
}

export interface Config {
  /** Signs sessions. At least 32 characters; read it from `process.env.EASY_CMS_SECRET`. */
  readonly secret: string
  /**
   * Secrets used before `secret`, while it is replaced: what they signed (sessions, links,
   * tokens, the audit log) still verifies; new values are signed with `secret` only. Keep one
   * until sessions and links made with it have expired (7 days by default), and run
   * `easy-cms audit:resign` before removing it. At least 32 characters each, like `secret`.
   */
  readonly previousSecrets?: readonly string[]
  readonly db: DatabaseAdapter
  /**
   * Public origin of the app, e.g. `https://example.com`. When set, media URLs are absolute
   * so frontends on other origins can use them. Default: relative URLs.
   */
  readonly serverURL?: string
  /**
   * Origins whose browser code may call the REST API (CORS), e.g. a Vite or React app on
   * another origin. `'*'` allows any origin for anonymous requests. Origins in
   * `auth.trustedOrigins` are always allowed, with cookies. Default: none.
   */
  readonly cors?: readonly string[] | '*'
  /**
   * Lets a cron service run due scheduled jobs: `GET <api>/jobs/run` with
   * `Authorization: Bearer <cronSecret>`. Default: the `CRON_SECRET` environment variable (the
   * convention of Vercel Cron). Logged-in admins can always run jobs.
   */
  readonly cronSecret?: string
  /**
   * The time zone of times of day in the config (`jobs[].at`, `backups.at`), e.g.
   * `Asia/Bangkok`. Default: the server's, which is often UTC on serverless hosts.
   */
  readonly timeZone?: string
  /** Endpoints notified when content changes, e.g. to rebuild a static site. */
  readonly webhooks?: readonly WebhookConfig[]
  /**
   * Events of the app or its plugins besides content changes, e.g. `order.paid`: sent with
   * `cms.emit()` to the webhooks that list them in `events`. Named `<area>.<what>`.
   */
  readonly events?: readonly string[]
  /** Work run with the scheduled jobs, e.g. a plugin's clean-up. */
  readonly jobs?: readonly JobConfig[]
  /**
   * One-off work to run in the background: `cms.jobs.enqueue('send-receipt', { orderId })`, now or
   * after a delay, retried until it succeeds (ADR-0077). Made with `defineTask`.
   */
  readonly tasks?: readonly TaskConfig<never>[]
  /**
   * Durable workflows (ADR-0077): functions that run over minutes or days, step by step, kept in
   * the database. `cms.workflows.start('order-checkout', { orderId })`. Made with `defineWorkflow`.
   */
  readonly workflows?: readonly WorkflowConfig<never>[]
  /** Days finished tasks and workflow runs are kept (done, failed, cancelled). Default 30. */
  readonly taskRetentionDays?: number
  /**
   * Run after events on this server (#356), as `cms.on` does: plugins use this, e.g. to send a
   * notification. `events`: names, or `'*'` for every event.
   */
  readonly listeners?: readonly {
    readonly events: readonly string[] | '*'
    readonly handler: (message: EventMessage, args: { readonly cms: EasyCMS }) => unknown
  }[]
  /** Content in several languages: fields with `localized: true` hold one value per locale. */
  readonly localization?: LocalizationConfig | false
  readonly routes?: RoutesConfig
  readonly admin?: AdminConfig
  readonly upload?: UploadConfig
  readonly auth?: AuthConfig
  /**
   * Collections. A collection with slug `users` adds fields, access or hooks
   * to the built-in users collection.
   */
  readonly collections?: readonly CollectionConfig[]
  readonly globals?: readonly GlobalConfig[]
  /** Custom REST endpoints, e.g. from plugins. */
  readonly endpoints?: readonly Endpoint[]
  /** Extra `easy-cms <name>` CLI commands, e.g. from plugins. */
  readonly cliCommands?: readonly CliCommand[]
  /**
   * The request's context and user, worked out on each API request (usually by a plugin). Several
   * run in order: each gets the user the one before set, and their contexts are merged.
   */
  readonly onRequest?: OnRequest | readonly OnRequest[]
  /**
   * Runs on each API response: add headers, log, or return a different `Response`. Several run in
   * order, each given the one before's response.
   */
  readonly onResponse?: OnResponse | readonly OnResponse[]
  /**
   * Runs when an API request fails: report the error, or return a `Response` to send instead.
   * Several run in order; the first `Response` returned is sent.
   */
  readonly onError?: OnError | readonly OnError[]
  /**
   * Field types from packages, e.g. `color` from `@easy-cms/fields`: fields then use
   * `type: 'color'`. See `defineFieldType`.
   */
  readonly fieldTypes?: readonly FieldTypeDefinition[]
  /**
   * API keys for scripts and other apps (`Authorization: Bearer ecms_…`), managed in the admin
   * under Settings. A key acts as its owner, limited to the collections and operations it lists.
   */
  readonly apiKeys?: boolean
  /**
   * Sends email for plugins such as the form builder, e.g. `smtp()` from
   * `@easy-cms/email-smtp`, or `consoleEmail()` in development. Emails are queued in the
   * database and retried until sent.
   */
  readonly email?: EmailAdapter
  /**
   * Keeps a log of every email sent, for Settings → Email: recipients, subject, kind and how it
   * went, never the content. Kept 30 days by default; `false` keeps none.
   */
  readonly emailLog?: false | { readonly keepDays?: number }
  /**
   * Database backups, made on a schedule and from the admin (Settings → Backups). Without
   * `every`, admins can still back up by hand.
   */
  readonly backups?: BackupsConfig
  /**
   * The audit log (Settings → Audit log): who changed what and when, sign-ins, and admin
   * actions, kept for `keep` days. `true` for the defaults.
   */
  readonly audit?: boolean | AuditConfig
  /**
   * How Easy CMS writes its logs: `{ format: 'json' }` for one JSON object per line, with the
   * request id. Ignored when `createEasyCMS` is given a `logger`.
   */
  readonly logs?: LogsConfig
  /**
   * How long, in seconds, the total of a paginated list (`totalDocs`, `totalPages`) is reused for
   * the same query. Counting reads every matching document, and many people open the same lists.
   * The documents themselves are always current; a total can be this old. `0` counts every time.
   * Default 5.
   */
  readonly countCacheSeconds?: number
  /**
   * HTTP caching of public reads (no login, no API key, published content) by a CDN or proxy in
   * front: `Cache-Control` with `s-maxage`, an `ETag`, and cache tags to purge by. Off by default:
   * every response is `no-store`. Collections and globals can override it.
   */
  readonly httpCache?: HttpCacheConfig
  /**
   * The deepest `page` the REST API serves to API clients (not to the signed-in admin); deeper
   * requests get `400`, pointing to `cursor`. Deep pages are read row by row. Default: no limit.
   */
  readonly maxPage?: number
  /**
   * Runs `afterChange` and `afterDelete` hooks, webhooks and `httpCache.purge` from an outbox:
   * saving a document also queues them, in the same database transaction, and a worker runs them
   * after it commits, retrying what fails. A save that succeeds always gets its side effects (at
   * least once; hooks must be safe to run again), and the response doesn't wait for them. Hooks
   * then get the user who saved but no `context`. Needs a migration for the `outbox` table.
   * Default `false`: hooks run in the request, after the save. 2.0 turns it on by default; `false`
   * keeps working there.
   */
  readonly outbox?: boolean
  /**
   * Options of realtime, for the collections with `realtime: true` (ADR-0070). Without such a
   * collection it does nothing.
   */
  readonly realtime?: RealtimeConfig
  /**
   * Limits requests to the API per client and minute, counted across instances: each visitor's
   * IP, each signed-in user and each API key. Over the limit, the API answers `429` with
   * `Retry-After`. `{}` uses the defaults. Needs a migration for the `rate-limits` table. Default
   * off.
   */
  readonly rateLimit?: RateLimitConfig
  /**
   * Relevance-ranked search of the collections that have `search`, e.g. `memorySearch()` for
   * development and small sites, or an adapter for a search engine. Published documents are
   * indexed as they change; `easy-cms search:reindex` builds the index again. Without it, `like`
   * (with `index: 'trigram'` on Postgres) still finds text.
   */
  readonly search?: SearchAdapter
  /**
   * OpenTelemetry traces and metrics through `@opentelemetry/api` (install it, and set up the SDK
   * in your app): spans for API requests, Local API calls, database calls and jobs, and metrics
   * for request and database durations, job runs and queue sizes. `true` turns both on. Spans
   * carry names of collections, routes and operations, never query values or documents.
   */
  readonly telemetry?: boolean | TelemetryConfig
  readonly plugins?: readonly Plugin[]
  /**
   * Outside providers admins connect accounts to on the Integrations page (#311), usually added
   * by plugins: a Telegram bot, an AI provider, a Facebook Page. See `IntegrationConfig`.
   */
  readonly integrations?: readonly IntegrationConfig[]
  /**
   * Hosts on the private network that addresses typed in Integrations may use, e.g.
   * `['localhost']` for Ollama or `['*.corp.example']`: with a list (also an empty one), others
   * are refused, so the page can't be used to reach services behind the server. Default: not
   * set, any address works for admins, with a warning in production.
   */
  readonly integrationHosts?: readonly string[]
  /**
   * AI providers and limits (#357), set by `@easy-cms/plugin-ai`: `cms.ai` answers the admin's AI
   * features with them. See `AiConfig`.
   */
  readonly ai?: AiConfig
  /**
   * Features that use AI, added by plugins and by Easy CMS itself: admins turn each off or pick
   * the connection it uses on the Integrations page. See `AiFeatureConfig`.
   */
  readonly aiFeatures?: readonly AiFeatureConfig[]
}

/** The config after plugins ran, validation passed and defaults were applied. */
export interface ResolvedConfig
  extends Omit<
    Config,
    | 'cors'
    | 'localization'
    | 'routes'
    | 'admin'
    | 'upload'
    | 'auth'
    | 'collections'
    | 'globals'
    | 'endpoints'
    | 'plugins'
    | 'audit'
    | 'integrations'
    | 'aiFeatures'
  > {
  readonly cors: readonly string[] | '*'
  /** `null` without localization. */
  readonly localization: Localization | null
  readonly routes: Required<RoutesConfig>
  readonly admin: Required<AdminConfig>
  readonly upload: Required<Omit<UploadConfig, 'storage' | 'fromURL' | 'privateStorage'>> &
    Pick<UploadConfig, 'storage' | 'fromURL' | 'privateStorage'>
  readonly auth: Required<AuthConfig>
  /** `false` without an audit log. */
  readonly audit: Required<AuditConfig> | false
  readonly collections: readonly CollectionConfig[]
  readonly globals: readonly GlobalConfig[]
  readonly endpoints: readonly Endpoint[]
  readonly integrations: readonly IntegrationConfig[]
  readonly aiFeatures: readonly AiFeatureConfig[]
  readonly cliCommands: readonly CliCommand[]
  readonly events: readonly string[]
  readonly jobs: readonly JobConfig[]
  readonly tasks: readonly TaskConfig<never>[]
  readonly workflows: readonly WorkflowConfig<never>[]
  readonly fieldTypes: readonly FieldTypeDefinition[]
  /** The config's plugins in order, with their `info` where they give one. */
  readonly installedPlugins: readonly Partial<PluginInfo>[]
  /** What the config's checks warn about (e.g. options Easy CMS doesn't know); logged at start. */
  readonly warnings: readonly ConfigIssue[]
}

/**
 * Declares the Easy CMS config. Returns it unchanged, keeping literal types
 * so document types can be inferred from it.
 */
export function defineConfig<const TConfig extends Config>(config: TConfig): TConfig {
  return config
}
