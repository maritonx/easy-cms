import type { AdminField, AdminListQuery, AdminLocale } from '@easy-cms/core'
import { ADMIN_API_VERSION, type AdminElementProps } from '@easy-cms/core/plugin'
import type { InjectionKey, Ref } from 'vue'
import type { api } from './api'
import { settings } from './settings'

/**
 * Admin modules (`admin.modules`) define Web Components that fields and edit pages show. The
 * admin sets these properties on each element and listens for these events (see
 * `AdminElementProps` in `@easy-cms/core/plugin`, which plugins type their elements with):
 *
 * - `change` (a `CustomEvent` whose `detail` is the new value): sets the field's value.
 * - `set-field` (`detail: { path, value }`): sets another field, e.g. `meta.title`.
 * - `navigate` (`detail`: a path inside the admin, e.g. `/p/forms-overview?range=30`): goes there.
 * - `query` (`detail`: `{ where?, sort?, search?, page? }`, above a list and in its layouts):
 *   changes its query.
 * - `select` (`detail`: ids, in a list's layout): the documents chosen.
 * - `open` (`detail`: an id, in a list's layout): opens the document.
 *
 * Bump `API_VERSION` only for changes that break existing components.
 */
export const API_VERSION = ADMIN_API_VERSION

export interface ElementContext {
  apiVersion: typeof API_VERSION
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
  /** The admin's language: `en` or `th`. */
  uiLocale: AdminLocale
  readOnly: boolean
  /** The component's `props` from the config. */
  options: Record<string, unknown>
  /** Calls the REST API as the logged-in user, e.g. `api('POST', '/seo/generate', body)`. */
  api: typeof api
  /** The logged-in user. */
  user: { id: string | number; email: string; role: string } | null
  /** On a page of its own (`admin.pages`): the rest of its path and the query; otherwise undefined. */
  route: PageRoute | undefined
  /** Above a list (`admin.list.header`) and in its layouts: the list's query; otherwise undefined. */
  query: AdminListQuery | undefined
  /** In a layout of the list (`admin.list.layouts`): its documents and state; otherwise undefined. */
  docs: Record<string, unknown>[] | undefined
  total: number | null | undefined
  totalMore: boolean | undefined
  page: number | undefined
  totalPages: number | null | undefined
  selection: (string | number)[] | undefined
  loading: boolean | undefined
  /** In place of the edit page's form (`admin.edit.component`): a field's path → its error. */
  errors: Record<string, string> | undefined
}

/** What a layout of the list (`admin.list.layouts`, #387) is given besides its query. */
export interface ListLayoutState {
  docs: Record<string, unknown>[]
  /** `null` while counting. */
  total: number | null
  /** More than `total` (counted up to 10,000). */
  totalMore: boolean
  page: number
  /** `null` while counting. */
  totalPages: number | null
  selection: (string | number)[]
  loading: boolean
}

/** Where a page (`admin.pages`) is: what follows `/p/<path>/`, and the query's first values. */
export interface PageRoute {
  subpath: string
  query: Record<string, string>
}

/** What an edit page shares with components inside its form. */
export interface FormContext {
  readonly doc: Readonly<Ref<Record<string, unknown>>>
  /** Sets a value by path (`meta.title`, `links.0.url`), replacing the form object. */
  setField(path: string, value: unknown): void
  readonly collection?: string
  readonly global?: string
  readonly id: Readonly<Ref<string | number | null>>
  /**
   * How many times the page has read the document: again after an action runs, so what reads
   * other documents (a join's list) reads them again too.
   */
  readonly loads?: Readonly<Ref<number>>
}

export const FORM: InjectionKey<FormContext> = Symbol('easy-cms-form')

/** A copy of `data` with the value at `path` replaced; missing groups and rows are created. */
export function setPath(
  data: Record<string, unknown>,
  path: string,
  value: unknown,
): Record<string, unknown> {
  const [head, ...rest] = path.split('.') as [string, ...string[]]
  if (rest.length === 0) return { ...data, [head]: value }
  const child = data[head]
  const next = rest.join('.')
  if (Array.isArray(child)) {
    const index = Number(rest[0])
    const copy = [...child]
    const row = copy[index]
    copy[index] =
      rest.length === 1
        ? value
        : setPath(
            typeof row === 'object' && row !== null ? (row as Record<string, unknown>) : {},
            rest.slice(1).join('.'),
            value,
          )
    return { ...data, [head]: copy }
  }
  const group =
    typeof child === 'object' && child !== null ? (child as Record<string, unknown>) : {}
  return { ...data, [head]: setPath(group, next, value) }
}

let loading: Promise<void> | undefined

/**
 * Imports the admin modules once, after login. Resolves when all have loaded or failed; a
 * failing module is logged and the rest of the admin works without it.
 */
export function loadModules(urls: readonly string[]): Promise<void> {
  loading ??= Promise.allSettled(
    urls.map((url) => import(/* @vite-ignore */ `${settings.apiPath}${url}`)),
  ).then((results) => {
    for (const [i, result] of results.entries()) {
      if (result.status === 'rejected')
        console.error(`Easy CMS: admin module ${urls[i]} failed to load`, result.reason)
    }
  })
  return loading
}

/** Settles after the modules loaded (or failed); immediately when none were requested. */
export function modulesLoaded(): Promise<void> {
  return loading ?? Promise.resolve()
}

/** What the admin gives elements must be what `@easy-cms/core/plugin` promises plugins. */
export type ElementContextMatches =
  ElementContext extends Omit<AdminElementProps, 'api'> ? true : never
const elementContextMatches: ElementContextMatches = true
void elementContextMatches
