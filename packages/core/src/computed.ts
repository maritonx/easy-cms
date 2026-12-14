// Computed fields (ADR-0075): values worked out from other fields of the same document, either
// stored in a real column on save (`stored`) or worked out when read (`virtual`).
import type { AuthUser, Where } from './access.js'
import type { Field } from './fields.js'
import { hasRows, rowFields } from './fields.js'
import type { EasyCMS } from './local-api.js'

type Data = Record<string, unknown>

/** What `computed.compute` receives. */
export interface ComputeArgs {
  /** The whole document as it will be saved (or as read, for `virtual`). */
  readonly data: Readonly<Data>
  /**
   * The fields beside this one: the document at the top level, the group's object in a group,
   * the row in an array or a block.
   */
  readonly siblingData: Readonly<Data>
  /** The stored document before this save; `undefined` when creating, and when reading. */
  readonly originalDoc: Readonly<Data> | undefined
  readonly user: AuthUser | null
  readonly cms: EasyCMS
}

/**
 * A value worked out from other fields of the same document (ADR-0075). The field is read-only:
 * values sent for it are dropped, and the admin shows it without an input.
 */
export interface FieldComputed<TValue = unknown> {
  /**
   * `stored`: worked out on every save and written to a real column, so it can be filtered,
   * sorted and indexed. `virtual`: worked out when read; no column, so not in `where` or `sort`.
   */
  readonly mode: 'stored' | 'virtual'
  /**
   * The fields beside this one that the value comes from (e.g. `['price', 'qty']`). The admin
   * works the value out again when one of them changes; computed fields that depend on each
   * other are worked out in that order.
   */
  readonly deps: readonly string[]
  /** Works the value out. Keep it to the document's own data: it runs on every save or read. */
  readonly compute: (
    args: ComputeArgs,
  ) => TValue | null | undefined | Promise<TValue | null | undefined>
}

/** Field types a computed field may have: one plain value, stored in one column. */
export const COMPUTED_TYPES: ReadonlySet<string> = new Set([
  'text',
  'textarea',
  'number',
  'boolean',
  'date',
  'email',
  'json',
  'select',
])

const computedOf = (field: Field): FieldComputed | undefined =>
  (field as { computed?: FieldComputed }).computed

export const isComputed = (field: Field): boolean => computedOf(field) !== undefined

/** A `virtual` computed field: no column, worked out when read. */
export const isVirtual = (field: Field): boolean => computedOf(field)?.mode === 'virtual'

/** Fields in an order where each computed field comes after the computed fields it depends on. */
const ordered = new WeakMap<readonly Field[], readonly Field[]>()

function computedInOrder(fields: readonly Field[]): readonly Field[] {
  const cached = ordered.get(fields)
  if (cached) return cached
  const computed = fields.filter(isComputed)
  const byName = new Map(computed.map((f) => [f.name, f]))
  const out: Field[] = []
  const done = new Set<string>()
  const visit = (field: Field, seen: Set<string>) => {
    if (done.has(field.name) || seen.has(field.name)) return
    seen.add(field.name)
    for (const dep of computedOf(field)?.deps ?? []) {
      const before = byName.get(dep)
      if (before) visit(before, seen)
    }
    done.add(field.name)
    out.push(field)
  }
  for (const field of computed) visit(field, new Set())
  ordered.set(fields, out)
  return out
}

/** Whether a list of fields has a computed field anywhere, inside groups, arrays and blocks. */
const hasAny = new WeakMap<readonly Field[], boolean>()

export function hasComputed(fields: readonly Field[]): boolean {
  const cached = hasAny.get(fields)
  if (cached !== undefined) return cached
  const found = fields.some(
    (f) =>
      isComputed(f) ||
      ((f.type === 'group' || f.type === 'array') && hasComputed(f.fields)) ||
      (f.type === 'blocks' && f.blocks.some((b) => hasComputed(b.fields))),
  )
  hasAny.set(fields, found)
  return found
}

const isPlainObject = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Which computed fields to work out: those stored on save, those worked out on read, or both. */
export type ComputeMode = 'stored' | 'virtual' | 'all'

export interface ComputeContext {
  readonly originalDoc: Data | undefined
  readonly user: AuthUser | null
  readonly cms: EasyCMS
}

/**
 * Works out computed fields of `data` (a whole document), inside groups, array rows and blocks
 * first, so a total can add up values worked out in its rows. Returns a copy.
 */
export async function applyComputed(
  fields: readonly Field[],
  data: Data,
  mode: ComputeMode,
  ctx: ComputeContext,
): Promise<Data> {
  if (!hasComputed(fields)) return data
  const root: Data = { ...data }
  await computeScope(fields, root, root, mode, ctx, '')
  return root
}

async function computeScope(
  fields: readonly Field[],
  scope: Data,
  root: Data,
  mode: ComputeMode,
  ctx: ComputeContext,
  path: string,
): Promise<void> {
  for (const field of fields) {
    const value = scope[field.name]
    if (field.type === 'group' && isPlainObject(value) && hasComputed(field.fields)) {
      const copy = { ...value }
      scope[field.name] = copy
      await computeScope(field.fields, copy, root, mode, ctx, `${path}${field.name}.`)
    } else if (hasRows(field) && Array.isArray(value)) {
      const rows = value.map((row) => (isPlainObject(row) ? { ...row } : row))
      scope[field.name] = rows
      for (const [i, row] of rows.entries()) {
        const sub = rowFields(field, row)
        if (sub && isPlainObject(row) && hasComputed(sub))
          await computeScope(sub, row, root, mode, ctx, `${path}${field.name}.${i}.`)
      }
    }
  }
  for (const field of computedInOrder(fields)) {
    const computed = computedOf(field) as FieldComputed
    if (mode !== 'all' && computed.mode !== mode) continue
    try {
      const result = await computed.compute({
        data: root,
        siblingData: scope,
        originalDoc: ctx.originalDoc,
        user: ctx.user,
        cms: ctx.cms,
      })
      scope[field.name] = result === undefined ? null : result
    } catch (error) {
      throw new Error(
        `computed field "${path}${field.name}" failed: ${(error as Error)?.message ?? error}`,
        { cause: error },
      )
    }
  }
}

/**
 * The first `virtual` field along a dotted path (`total`, `meta.score`, `items.lineTotal`), or
 * `undefined`. Such fields have no column, so they can't be filtered or sorted by.
 */
export function virtualAlong(fields: readonly Field[], path: string): string | undefined {
  let list: readonly Field[] | undefined = fields
  const done: string[] = []
  for (const name of path.split('.')) {
    if (!list) return undefined
    const field: Field | undefined = list.find((f) => f.name === name)
    if (!field) return undefined
    done.push(name)
    if (isVirtual(field)) return done.join('.')
    list =
      field.type === 'group' || field.type === 'array'
        ? field.fields
        : field.type === 'blocks'
          ? field.blocks.flatMap((b) => b.fields)
          : undefined
  }
  return undefined
}

/** Dotted field paths a `where` filters on. */
export function wherePaths(where: Where | undefined): string[] {
  if (!where) return []
  const out: string[] = []
  for (const [key, value] of Object.entries(where)) {
    if (key === 'and' || key === 'or') {
      for (const sub of (value ?? []) as readonly Where[]) out.push(...wherePaths(sub))
    } else out.push(key)
  }
  return out
}

/** The message for filtering or sorting by a virtual field. */
export const virtualQueryMessage = (path: string, field: string) =>
  `"${path}" can't be filtered or sorted by: "${field}" is a virtual computed field (worked out ` +
  "when read, no column). Use computed: { mode: 'stored' } to filter and sort by it"

/** The message for filtering or sorting by a `join` field (ADR-0082). */
export const joinQueryMessage = (path: string) =>
  `"${path}" can't be filtered or sorted by: it is a join field (the documents pointing here, ` +
  'no column). Filter the other collection by its relationship instead'
