import { ValidationError } from '@easy-cms/core'
import type { CollectionModel } from './schema.js'

/** What a database says when a write breaks a unique index. */
interface Violation {
  readonly table: string | undefined
  /** The index's columns, as the database names them; `uniqueWithin`'s come first. */
  readonly columns: readonly string[]
  readonly constraint: string | undefined
}

type Cause = {
  readonly code?: unknown
  readonly message?: unknown
  readonly detail?: unknown
  readonly cause?: unknown
  readonly table_name?: unknown
  readonly table?: unknown
  readonly constraint_name?: unknown
  readonly constraint?: unknown
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * A unique index's violation in the error or its causes (Drizzle wraps the driver's error):
 * Postgres `23505` (postgres.js, PGlite), or SQLite's "UNIQUE constraint failed".
 */
export function uniqueViolation(error: unknown): Violation | null {
  let current: unknown = error
  for (let depth = 0; current && typeof current === 'object' && depth < 5; depth++) {
    const e = current as Cause
    if (e.code === '23505') {
      // detail: Key (number)=(R-2612-0001) already exists. / Key (tenant_id, slug)=(1, a) …
      const key = /Key \(([^)]+)\)=/.exec(text(e.detail) ?? '')
      return {
        table: text(e.table_name) ?? text(e.table),
        columns: key?.[1] ? key[1].split(',').map((c) => c.trim().replace(/^"|"$/g, '')) : [],
        constraint: text(e.constraint_name) ?? text(e.constraint),
      }
    }
    // UNIQUE constraint failed: ecms_tickets.number  (or several, comma-separated)
    const sqlite = /UNIQUE constraint failed: ([^\n]+)/.exec(text(e.message) ?? '')
    if (sqlite?.[1]) {
      const pairs = sqlite[1].split(',').map((p) => p.trim().split('.'))
      return {
        table: pairs[0]?.length === 2 ? pairs[0][0] : undefined,
        columns: pairs.map((p) => p[p.length - 1] as string),
        constraint: undefined,
      }
    }
    current = e.cause
  }
  return null
}

/**
 * The error a unique violation of a collection's field becomes: a `ValidationError` on that field
 * (400, rule `unique`), as the check before the write would have given. `null` when it isn't one
 * of the collection's fields (an `id`, another table's index): the original error stands.
 */
export function uniqueError(model: CollectionModel, error: unknown): ValidationError | null {
  const violation = uniqueViolation(error)
  if (!violation) return null
  const { root } = model
  if (violation.table !== undefined && violation.table !== root.name) return null
  // The field's column is the index's last; `uniqueWithin`'s columns come before it.
  let column = violation.columns[violation.columns.length - 1]
  if (column === undefined && violation.constraint) {
    // No detail: the index is named `<table>_[<within>_]<column>_unique`.
    const name = violation.constraint.replace(/_unique$/, '')
    column = root.columns
      .map((c) => c.column)
      .filter((c) => name === `${root.name}_${c}` || name.endsWith(`_${c}`))
      .sort((a, b) => b.length - a.length)[0]
  }
  const found = root.columns.find((c) => c.column === column)
  if (!found) return null
  // As the check before the write names it: the default locale's value by the field's name.
  const path = found.path.join('.')
  const field = found.locale && !found.defaultLocale ? `${path}.${found.locale}` : path
  return new ValidationError(model.config.slug, [
    { field, message: 'must be unique', rule: 'unique' },
  ])
}
