import type { AdminLocale } from './config.js'
import type { AdminField } from './rest/admin-schema.js'

/**
 * The version of what the admin gives the Web Components of admin modules (fields, cells, side
 * panels, pages, dashboard panels). It changes only when a component would break.
 */
export const ADMIN_API_VERSION = 1

/** Where a page (`admin.pages`) is: what follows `/p/<path>/`, and the query's first values. */
export interface AdminPageRoute {
  readonly subpath: string
  readonly query: Readonly<Record<string, string>>
}

/**
 * A list's query, for components above it (`admin.list.header`): its filter (fields with their
 * operators, joined with `and`, as the filter panel shows them; `{}` for none), sort, search
 * text, page and page size.
 */
export interface AdminListQuery {
  readonly where: { readonly and?: readonly Record<string, unknown>[] }
  readonly sort: string | undefined
  readonly search: string
  readonly page: number
  readonly limit: number
}

/** The `detail` of a `query` event: what to change of the list's query. */
export interface QueryDetail {
  /**
   * Replaces the list's filter, and shows in its filter panel: fields with their operators, at
   * the top or in `and` (`or` can't be shown, and is left out). Keep the user's conditions by
   * adding yours to `query.where.and`.
   */
  readonly where?: Record<string, unknown>
  readonly sort?: string
  readonly search?: string
  /** Default: the first page when anything else changes. */
  readonly page?: number
}

/**
 * The properties the admin sets on a component's element. Components may dispatch:
 *
 * - `change` (`CustomEvent`, `detail`: the new value): sets the field's value.
 * - `set-field` (`detail: { path, value }`): sets another field, e.g. `meta.title`.
 * - `navigate` (`detail`: a path inside the admin, e.g. `/p/forms-overview?range=30`): goes there.
 * - `query` (`detail`: a `QueryDetail`, above a list and in its layouts): changes its query.
 * - `select` (`detail`: ids, in a list's layout): the documents chosen, for the bar of actions.
 * - `open` (`detail`: an id, in a list's layout): opens it, as a row of the table does.
 */
export interface AdminElementProps {
  apiVersion: typeof ADMIN_API_VERSION
  /** The field's value (field components only). */
  value: unknown
  /** The field's path in the document, e.g. `meta.title` (field components only). */
  path: string | undefined
  field: AdminField | undefined
  /** The field's label in the admin's language (field components only). */
  label: string | undefined
  /** The whole form as edited, not yet saved (a copy); in a list's cell, that row's document. */
  doc: Record<string, unknown>
  collection: string | undefined
  global: string | undefined
  /** The document's id; `null` while creating one. */
  id: string | number | null
  /** The content locale being edited (with localization), otherwise `null`. */
  locale: string | null
  /** The admin's language. */
  uiLocale: AdminLocale
  readOnly: boolean
  /** The component's `props` from the config. */
  options: Record<string, unknown>
  /** Calls the REST API as the logged-in user, e.g. `api('POST', '/seo/generate', body)`. */
  api: <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>
  /** The logged-in user. */
  user: { id: string | number; email: string; role: string } | null
  /** On a page of its own (`admin.pages`): the rest of its path and the query; otherwise undefined. */
  route: AdminPageRoute | undefined
  /**
   * Above a list (`admin.list.header`): the list's query; otherwise undefined. Such components may
   * dispatch `query` (`detail`: a `QueryDetail`): the list loads it and the URL follows.
   */
  query: AdminListQuery | undefined
  /**
   * A layout of the list (`admin.list.layouts`, #387): the documents of its page, how many match,
   * the page and the pages, the ids chosen and whether it is loading; otherwise undefined. A
   * layout may dispatch `query`, `select` (`detail`: the ids chosen), `open` (`detail`: an id)
   * and `navigate`.
   */
  docs: readonly Record<string, unknown>[] | undefined
  /** How many documents match; `null` while counting (or past 10,000: see `totalMore`). */
  total: number | null | undefined
  /** `true` when there are more than `total` (it counts up to 10,000). */
  totalMore: boolean | undefined
  page: number | undefined
  /** `null` while counting. */
  totalPages: number | null | undefined
  selection: readonly (string | number)[] | undefined
  loading: boolean | undefined
  /**
   * In place of the edit page's form (`admin.edit.component`, #390): what a save found wrong, a
   * field's path (e.g. `meta.title`) → its message; `{}` when nothing is. Otherwise undefined.
   */
  errors: Readonly<Record<string, string>> | undefined
}

/** The `detail` of a `set-field` event. */
export interface SetFieldDetail {
  readonly path: string
  readonly value: unknown
}
