// Values a `where` can name instead of writing them (ADR-0078, #526): the user who asks, and
// times like the start of today. The server puts them in before the query, so one saved view
// ("my deals", "today's bookings") shows each user their own documents on the day they look.
import type { AuthUser, Where } from './access.js'
import { startOf } from './time-of-day.js'

/** The names, as whole string values: `{ owner: { equals: '$me' } }`. */
export const WHERE_VALUES = ['$me', '$now', '$today', '$startOfWeek', '$startOfMonth'] as const

export interface WhereValuesContext {
  /** Who asks: `$me` is their id. Without one, a condition on `$me` matches nothing. */
  readonly user: AuthUser | null
  readonly now?: Date
  /** `timeZone` of the config, for the start of a day, week or month. Default: the server's. */
  readonly timeZone?: string | undefined
}

/** Matches no document: what a condition on `$me` is without a user. */
const NEVER: Where = { id: { in: [] } }
const isName = (value: unknown): boolean =>
  typeof value === 'string' && (WHERE_VALUES as readonly string[]).includes(value)

/** Whether a `where` names any of the values, so most queries skip the copy. */
export function hasWhereValues(where: unknown): boolean {
  if (isName(where)) return true
  if (Array.isArray(where)) return where.some(hasWhereValues)
  if (where && typeof where === 'object') return Object.values(where).some(hasWhereValues)
  return false
}

/**
 * The `where` with the names replaced: `$me` by the user's id, times by ISO dates. Without a
 * user, `equals`/`in` on `$me` match nothing and `not_equals`/`not_in` leave it out.
 */
export function resolveWhereValues(
  where: Where | undefined,
  context: WhereValuesContext,
): Where | undefined {
  if (!where || !hasWhereValues(where)) return where
  const now = context.now ?? new Date()
  const times: Record<string, string> = {
    $now: now.toISOString(),
    $today: startOf('day', now, context.timeZone).toISOString(),
    $startOfWeek: startOf('week', now, context.timeZone).toISOString(),
    $startOfMonth: startOf('month', now, context.timeZone).toISOString(),
  }
  const me = context.user?.id
  /** One value: its replacement, `undefined` to leave the operator out, or `NEVER`. */
  const value = (op: string, raw: unknown): unknown => {
    if (raw === '$me') {
      if (me !== undefined) return me
      return op === 'not_equals' ? undefined : NEVER
    }
    if (typeof raw === 'string' && raw in times) return times[raw]
    if (Array.isArray(raw)) {
      const list = raw.flatMap((item) =>
        item === '$me' ? (me === undefined ? [] : [me]) : [value(op, item)],
      )
      // `in: ['$me']` without a user is `in: []`: nothing; `not_in` without it: everything.
      return op === 'not_in' && list.length === 0 ? undefined : list
    }
    return raw
  }
  const walk = (node: Where): Where => {
    let never = false
    const out: Record<string, unknown> = {}
    for (const [key, condition] of Object.entries(node)) {
      if ((key === 'and' || key === 'or') && Array.isArray(condition)) {
        const parts = (condition as Where[]).map(walk)
        if (key === 'and') {
          if (parts.includes(NEVER)) never = true
          out[key] = parts
        } else {
          const live = parts.filter((p) => p !== NEVER)
          if (live.length === 0) never = true
          out[key] = live
        }
        continue
      }
      if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
        out[key] = condition
        continue
      }
      const ops: Record<string, unknown> = {}
      for (const [op, raw] of Object.entries(condition)) {
        const next = value(op, raw)
        if (next === NEVER) never = true
        else if (next !== undefined) ops[op] = next
      }
      if (Object.keys(ops).length) out[key] = ops
    }
    return never ? NEVER : (out as Where)
  }
  return walk(where)
}
