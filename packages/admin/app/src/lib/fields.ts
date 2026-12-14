import type { AdminCollection, AdminField } from '@easy-cms/core'
import { adminTimeZone, fromZoned, toZoned } from './time-zone'

type Data = Record<string, unknown>

/** Initial form values for a new document: defaults, empty arrays, nested groups. */
export function initialValues(fields: readonly AdminField[]): Data {
  const data: Data = {}
  for (const field of fields) {
    // Ui and join fields store nothing.
    if (field.type === 'ui' || field.type === 'join') continue
    if (field.type === 'group') data[field.name] = initialValues(field.fields ?? [])
    else if (field.type === 'array' || field.type === 'blocks') data[field.name] = []
    else if (field.defaultValue !== undefined)
      data[field.name] = structuredClone(field.defaultValue)
    else if (
      (field.type === 'select' || field.type === 'relationship' || field.type === 'upload') &&
      field.hasMany
    )
      data[field.name] = []
    else data[field.name] = field.type === 'boolean' ? false : null
  }
  return data
}

/**
 * Converts a loaded document into form values: keeps only known fields,
 * turns populated relationships back into ids and fills missing groups.
 */
export function toFormValues(fields: readonly AdminField[], doc: Data): Data {
  const data: Data = {}
  for (const field of fields) {
    if (field.type === 'ui' || field.type === 'join') continue
    const value = doc[field.name]
    if (field.type === 'group') {
      data[field.name] = toFormValues(field.fields ?? [], (value as Data) ?? {})
    } else if (field.type === 'array') {
      data[field.name] = Array.isArray(value)
        ? value.map((row) => ({
            id: (row as Data).id,
            ...toFormValues(field.fields ?? [], row as Data),
          }))
        : []
    } else if (field.type === 'blocks') {
      data[field.name] = Array.isArray(value)
        ? value.map((row) => {
            const r = row as Data
            const block = field.blocks?.find((b) => b.slug === r.blockType)
            return { id: r.id, blockType: r.blockType, ...toFormValues(block?.fields ?? [], r) }
          })
        : []
    } else if (field.type === 'relationship' || field.type === 'upload') {
      const toId = (v: unknown) => (v && typeof v === 'object' ? (v as Data).id : v)
      // Several collections (#327): `{ relationTo, value }`, the value an id.
      const toValue = Array.isArray(field.to)
        ? (v: unknown) =>
            v && typeof v === 'object'
              ? { relationTo: (v as Data).relationTo, value: toId((v as Data).value) }
              : v
        : toId
      data[field.name] = Array.isArray(value) ? value.map(toValue) : (toValue(value) ?? null)
    } else {
      data[field.name] = value ?? (field.type === 'boolean' ? false : field.hasMany ? [] : null)
    }
  }
  return data
}

/** ISO string → value for <input type="datetime-local">, in the admin's time zone. */
export function toLocalInput(iso: unknown): string {
  if (typeof iso !== 'string' || iso === '') return ''
  return toZoned(iso, adminTimeZone.value)
}

/** <input type="datetime-local"> value, read in the admin's time zone → ISO string (or null when empty). */
export function fromLocalInput(value: string): string | null {
  if (!value) return null
  return fromZoned(value, adminTimeZone.value)
}

/** The text shown for a document in lists and pickers. */
export function titleOf(collection: AdminCollection | undefined, doc: Data): string {
  const field = collection?.useAsTitle
  const value = field ? doc[field] : undefined
  return value !== undefined && value !== null && value !== ''
    ? String(value)
    : `#${String(doc.id)}`
}

/** Errors for a path and everything below it, e.g. "links" matches "links.0.url". */
export function errorsUnder(errors: Record<string, string[]>, path: string): number {
  return Object.keys(errors).filter((key) => key === path || key.startsWith(`${path}.`)).length
}

/** Stable JSON for dirty checking. */
export function snapshot(value: unknown): string {
  return JSON.stringify(value)
}
