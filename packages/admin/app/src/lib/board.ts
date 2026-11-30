// The list's Board mode (Kanban, #512): one column per value of `admin.board.groupBy` (a select,
// or a state machine's field), its documents as cards. A card moves by an update of the field, or
// along a transition of the state machine (ADR-0076), never around it.
import type { AdminAction, AdminCollection } from '@easy-cms/core'
import { api, type Doc, type Paginated, toQuery } from './api'
import { label } from './i18n'

/** A column: a value of the field (`null`: none yet, for a select that isn't required). */
export interface BoardColumn {
  readonly value: string | null
  readonly label: string
}

/** How a card would move to a column: an update, a transition (an action), or not at all. */
export type BoardMove =
  | { readonly kind: 'update' }
  | { readonly kind: 'transition'; readonly action: AdminAction }
  | { readonly kind: 'none'; readonly reason: 'same' | 'no-transition' | 'forbidden' | 'locked' }
  | { readonly kind: 'blocked'; readonly action: AdminAction; readonly reason: string }

/** What the server says the user may do with one document (`admin/ui/access`). */
export interface CardAccess {
  readonly update: boolean
  readonly actions?: readonly string[]
  readonly disabled?: Readonly<Record<string, string>>
  readonly locked?: true | readonly string[]
}

/** The most cards a board loads; beyond, it says to filter. */
export const BOARD_LIMIT = 500
const PAGE = 100

export const isStateBoard = (collection: AdminCollection) =>
  !!collection.board && collection.board.groupBy === collection.stateField

/** The board's columns, in the order of the field's options (the states' order). */
export function boardColumns(collection: AdminCollection): BoardColumn[] {
  const groupBy = collection.board?.groupBy
  const field = collection.fields.find((f) => f.name === groupBy)
  if (!field) return []
  const columns: BoardColumn[] = (field.options ?? []).map((o) => ({
    value: o.value,
    label: label(o.label, o.value),
  }))
  // A select that may be empty: its documents without a value come first.
  if (!isStateBoard(collection) && !field.required) columns.unshift({ value: null, label: '—' })
  return columns
}

/** The column a document is in (a state machine's document without a state: its first). */
export function columnOf(collection: AdminCollection, doc: Doc): string | null {
  const value = doc[collection.board?.groupBy ?? '']
  if (typeof value === 'string' && value) return value
  return isStateBoard(collection) ? (boardColumns(collection)[0]?.value ?? null) : null
}

/** The transition that moves a card from one state to another, if the state machine has one. */
export function transitionFor(
  collection: AdminCollection,
  from: string | null,
  to: string | null,
): AdminAction | undefined {
  if (from === null || to === null) return undefined
  return (collection.actions ?? []).find(
    (a) => a.transition?.from.includes(from) && a.transition.to === to,
  )
}

/**
 * How a card moves to a column. Without `access` (not loaded yet): what the config allows; with
 * it, what the user may do with this document now (its transitions' access and guards, locks).
 */
export function moveTo(
  collection: AdminCollection,
  doc: Doc,
  to: string | null,
  access?: CardAccess,
): BoardMove {
  const from = columnOf(collection, doc)
  if (from === to) return { kind: 'none', reason: 'same' }
  if (isStateBoard(collection)) {
    const action = transitionFor(collection, from, to)
    if (!action) return { kind: 'none', reason: 'no-transition' }
    if (!access) return { kind: 'transition', action }
    if (!access.actions?.includes(action.name)) return { kind: 'none', reason: 'forbidden' }
    const why = access.disabled?.[action.name]
    return why ? { kind: 'blocked', action, reason: why } : { kind: 'transition', action }
  }
  const groupBy = collection.board?.groupBy ?? ''
  const field = collection.fields.find((f) => f.name === groupBy)
  if (!collection.permissions.update || field?.readOnly)
    return { kind: 'none', reason: 'forbidden' }
  if (access) {
    if (!access.update) return { kind: 'none', reason: 'forbidden' }
    if (access.locked === true || access.locked?.includes(groupBy))
      return { kind: 'none', reason: 'locked' }
  }
  return { kind: 'update' }
}

/** The documents matching `where`, in pages of 100, at most BOARD_LIMIT. */
export async function loadBoard(
  collection: AdminCollection,
  where: Record<string, unknown> | undefined,
  sort: string,
): Promise<{ docs: Doc[]; tooMany: boolean }> {
  const page = (n: number) =>
    api<Paginated<Doc>>(
      'GET',
      `/${collection.slug}${toQuery({ where, limit: PAGE, page: n, depth: 0, draft: true, sort })}`,
    )
  const first = await page(1)
  const pages = Math.min(first.totalPages, BOARD_LIMIT / PAGE)
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2)))
  return {
    docs: [first, ...rest].flatMap((found) => found.docs),
    tooMany: first.totalDocs > BOARD_LIMIT,
  }
}

/** Documents by column, in the board's order; a value that is no column goes nowhere. */
export function groupCards(collection: AdminCollection, docs: readonly Doc[]): Map<string, Doc[]> {
  const groups = new Map<string, Doc[]>(
    boardColumns(collection).map((c) => [String(c.value), [] as Doc[]]),
  )
  for (const doc of docs) groups.get(String(columnOf(collection, doc)))?.push(doc)
  return groups
}
