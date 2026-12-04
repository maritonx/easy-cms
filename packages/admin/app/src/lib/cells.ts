import type { AdminField } from '@easy-cms/core'
import type { Doc } from './api'
import { formatDate, formatNumber, label, singularize, t } from './i18n'
import { loadRelationTitles, relationTitle } from './relation-titles'
import { findCollection } from './session'

/**
 * A field's value as one line of text, as the list's columns and the board's cards show it:
 * related documents by title, options by label, dates and numbers in the admin's language.
 */

/** A related document as `[collection, id]`, or `null` when there is none. */
function relatedOf(field: AdminField, value: unknown): [string, string] | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'object' && !Array.isArray(value)) {
    const pair = value as { relationTo?: unknown; value?: unknown; id?: unknown }
    // Several collections (`{ relationTo, value }`, #327), or a document read at depth 1.
    if (typeof pair.relationTo === 'string') {
      const id = pair.value && typeof pair.value === 'object' ? (pair.value as Doc).id : pair.value
      return id === null || id === undefined ? null : [pair.relationTo, String(id)]
    }
    if (typeof field.to === 'string' && pair.id !== undefined) return [field.to, String(pair.id)]
    return null
  }
  return typeof field.to === 'string' ? [field.to, String(value)] : null
}

/** The documents a relationship's value points to (one, or several with `hasMany`). */
export function relatedRefs(field: AdminField, value: unknown): [string, string][] {
  if (field.type !== 'relationship') return []
  const values = Array.isArray(value) ? value : [value]
  return values.map((v) => relatedOf(field, v)).filter((r) => r !== null)
}

/**
 * Fetches the titles of the documents these fields point to: one request per related collection
 * (ids from every field together), as the signed-in user may read them; the rest show by id.
 */
export async function loadCellTitles(fields: readonly AdminField[], docs: readonly Doc[]) {
  const ids = new Map<string, Set<string>>()
  for (const field of fields)
    for (const doc of docs)
      for (const [slug, id] of relatedRefs(field, doc[field.name]))
        ids.set(slug, (ids.get(slug) ?? new Set()).add(id))
  await Promise.all(
    [...ids].map(([slug, list]) => loadRelationTitles(slug, [...list], { fresh: true })),
  )
}

/** The text of a field's value, `''` when it has none. */
export function cellText(field: AdminField, value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  if (field.type === 'relationship')
    return relatedRefs(field, value)
      .map(([slug, id]) =>
        // Several collections: "Page · About".
        Array.isArray(field.to)
          ? `${label(findCollection(slug)?.labels?.singular, singularize(slug))} · ${relationTitle(slug, id)}`
          : relationTitle(slug, id),
      )
      .join(', ')
  if (Array.isArray(value) && value.length === 0) return ''
  if (field.type === 'date') return formatDate(value)
  if (field.type === 'boolean') return value ? t('common.yes') : t('common.no')
  if (field.type === 'select') {
    const values = Array.isArray(value) ? value : [value]
    return values
      .map((v) => {
        const option = field.options?.find((o) => o.value === v)
        return option ? label(option.label, String(v)) : String(v)
      })
      .join(', ')
  }
  if (field.type === 'number' && typeof value === 'number') return formatNumber(value)
  if (typeof value === 'object') return ''
  return String(value)
}
