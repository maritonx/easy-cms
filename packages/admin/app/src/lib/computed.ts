// Computed fields (ADR-0075): read-only in the form; when a field they depend on changes, the
// server works the values out (the same function as on save) and they are copied into the form.
import type { AdminField } from '@easy-cms/core'
import { onBeforeUnmount, type Ref, ref, watch } from 'vue'
import { api } from './api'
import { localeQuery } from './content-locale'

type Data = Record<string, unknown>

const isObject = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The fields of one row of an array or blocks field. */
function rowFields(field: AdminField, row: unknown): AdminField[] | undefined {
  if (field.type === 'array') return field.fields
  if (field.type !== 'blocks' || !isObject(row)) return undefined
  return field.blocks?.find((b) => b.slug === row.blockType)?.fields
}

/** Whether a list of fields has a computed field anywhere, inside groups, arrays and blocks. */
export function hasComputed(fields: readonly AdminField[]): boolean {
  return fields.some(
    (f) =>
      f.computed !== undefined ||
      (f.fields !== undefined && hasComputed(f.fields)) ||
      (f.blocks ?? []).some((b) => hasComputed(b.fields)),
  )
}

/**
 * A value without the computed values inside it (of a group's fields or rows): a total that
 * depends on rows must not be worked out again because the rows' own computed values arrived.
 */
function withoutComputed(field: AdminField, value: unknown): unknown {
  const strip = (list: readonly AdminField[], data: Data): Data => {
    const out: Data = {}
    for (const f of list) if (!f.computed) out[f.name] = withoutComputed(f, data[f.name])
    return out
  }
  if (field.type === 'group' && field.fields && isObject(value)) return strip(field.fields, value)
  if ((field.type === 'array' || field.type === 'blocks') && Array.isArray(value))
    return value.map((row) => {
      const sub = rowFields(field, row)
      return sub && isObject(row) ? { ...strip(sub, row), blockType: row.blockType } : row
    })
  return value ?? null
}

/**
 * The values computed fields depend on, as one string: it changes exactly when one of them does
 * (and when rows are added, removed or moved).
 */
export function dependencyKey(fields: readonly AdminField[], data: Data): string {
  const collect = (list: readonly AdminField[], scope: Data): unknown[] => {
    const out: unknown[] = []
    const deps = new Set(list.flatMap((f) => f.computed?.deps ?? []))
    for (const name of deps) {
      const field = list.find((f) => f.name === name)
      out.push(name, field ? withoutComputed(field, scope[name]) : null)
    }
    for (const field of list) {
      const value = scope[field.name]
      if (field.type === 'group' && field.fields && hasComputed(field.fields) && isObject(value))
        out.push(collect(field.fields, value))
      else if ((field.type === 'array' || field.type === 'blocks') && Array.isArray(value))
        out.push(
          value.map((row) => {
            const sub = rowFields(field, row)
            return sub && isObject(row) && hasComputed(sub) ? collect(sub, row) : null
          }),
        )
    }
    return out
  }
  return JSON.stringify(collect(fields, data))
}

/**
 * The form with the computed values of `doc` (the server's answer) copied in, and nothing else
 * changed. Rows are matched by position; a row added meanwhile keeps what it has.
 */
export function withComputed(fields: readonly AdminField[], form: Data, doc: Data): Data {
  let changed = false
  const copy = (list: readonly AdminField[], target: Data, source: Data): Data => {
    const result: Data = { ...target }
    for (const field of list) {
      const from = source[field.name]
      const to = result[field.name]
      if (field.computed) {
        if (JSON.stringify(to ?? null) !== JSON.stringify(from ?? null)) {
          result[field.name] = from ?? null
          changed = true
        }
      } else if (field.type === 'group' && field.fields && isObject(to) && isObject(from)) {
        result[field.name] = copy(field.fields, to, from)
      } else if (
        (field.type === 'array' || field.type === 'blocks') &&
        Array.isArray(to) &&
        Array.isArray(from)
      ) {
        result[field.name] = to.map((row, i) => {
          const sub = rowFields(field, row)
          const other = from[i]
          return sub && isObject(row) && isObject(other) && hasComputed(sub)
            ? copy(sub, row, other)
            : row
        })
      }
    }
    return result
  }
  const next = copy(fields, form, doc)
  return changed ? next : form
}

/**
 * Keeps the computed fields of a form up to date while the editor types: 300ms after a field
 * they depend on changes, `POST <path>/compute` (with the content locale), and the values in the
 * answer go into the form. A newer change cancels the use of an older answer.
 */
export function useComputedFields(
  fields: () => readonly AdminField[],
  form: Ref<Data>,
  /** `/<collection>/<id>`, `/<collection>` for a new document, or `/globals/<slug>`. */
  path: () => string,
  enabled: () => boolean = () => true,
) {
  const computing = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let latest = 0
  let lastKey: string | undefined

  watch(
    () => (enabled() && hasComputed(fields()) ? dependencyKey(fields(), form.value) : undefined),
    (key) => {
      if (key === undefined) return
      // The first key is the loaded document's: its values came from the server already.
      if (lastKey === undefined || key === lastKey) {
        lastKey = key
        return
      }
      lastKey = key
      clearTimeout(timer)
      timer = setTimeout(() => void refresh(), 300)
    },
    { immediate: true },
  )

  async function refresh() {
    const request = ++latest
    computing.value = true
    try {
      const { doc } = await api<{ doc: Data }>(
        'POST',
        `${path()}/compute?depth=0${localeQuery({ editing: true })}`,
        form.value,
      )
      if (request === latest) form.value = withComputed(fields(), form.value, doc)
    } catch {
      // A value that can't be worked out yet (e.g. a field not filled in) stays as it was; saving
      // reports real errors.
    } finally {
      if (request === latest) computing.value = false
    }
  }

  /** Forget the dependencies seen so far, e.g. after loading another document. */
  function reset() {
    lastKey = undefined
    clearTimeout(timer)
    latest++
    computing.value = false
  }

  onBeforeUnmount(() => clearTimeout(timer))
  return { computing, reset, refresh }
}
