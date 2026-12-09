import type { AdminField } from '@easy-cms/core'
import type { InjectionKey, Ref } from 'vue'

type Data = Record<string, unknown>

const isMap = (value: unknown): value is Data =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** No value: nothing typed, an empty list, or rich text without any text in it. */
function isEmpty(field: AdminField, value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  if (field.type === 'richText') return !JSON.stringify(value).includes('"text":')
  return false
}

/**
 * Locales a document still needs translating into: some localized field has a value in another
 * locale but none in that one. The default locale counts too: a document written only in Thai,
 * on a site whose default is English, still needs English. `doc` comes from `locale=all`
 * (`{ th, en }` maps).
 */
export function missingLocales(
  fields: readonly AdminField[],
  doc: Data,
  locales: readonly string[],
): string[] {
  const localized = fields.filter((f) => f.localized)
  return locales.filter((locale) =>
    localized.some((field) => {
      const map = doc[field.name]
      return (
        isMap(map) &&
        isEmpty(field, map[locale]) &&
        locales.some((other) => other !== locale && !isEmpty(field, map[other]))
      )
    }),
  )
}

/**
 * The list's search on a field. A localized field matches in any locale, default first: rows show
 * the first locale with a value (`inLocale`), and `where` has no fallback, so matching the
 * default locale alone missed documents not written in it. Explicit `title.th` paths keep the
 * server from localizing them, and each locale's column keeps its own index.
 */
export function searchWhere(
  field: AdminField,
  text: string,
  localization: { locales: readonly string[]; defaultLocale: string } | null,
): Record<string, unknown> {
  if (!field.localized || !localization || localization.locales.length < 2)
    return { [field.name]: { like: text } }
  const { locales, defaultLocale } = localization
  const order = [defaultLocale, ...locales.filter((l) => l !== defaultLocale)]
  return { or: order.map((locale) => ({ [`${field.name}.${locale}`]: { like: text } })) }
}

/**
 * A `locale=all` document shown in one locale: localized maps become that locale's value, or the
 * first of `fallbacks` that has one.
 */
export function inLocale(
  fields: readonly AdminField[],
  doc: Data,
  locale: string,
  fallbacks: readonly string[] = [],
): Data {
  const out: Data = { ...doc }
  for (const field of fields) {
    const map = doc[field.name]
    if (!field.localized || !isMap(map)) continue
    const found = [locale, ...fallbacks].find((l) => !isEmpty(field, map[l]))
    out[field.name] = found === undefined ? null : map[found]
  }
  return out
}

/**
 * The document in every locale (`locale=all`), for translating a field from the default locale
 * (#358): the edit page and drawer provide it.
 */
export const TRANSLATION: InjectionKey<{ source: Readonly<Ref<Data | null>> }> =
  Symbol('easy-cms-translation')

/** A field's value in a locale, from a `locale=all` document. */
export function valueIn(doc: Data | null, name: string, locale: string): unknown {
  const value = doc?.[name]
  return isMap(value) ? value[locale] : undefined
}

/** Whether a value has something to translate (rich text: some text). */
export function hasText(value: unknown): boolean {
  if (typeof value === 'string') return value.trim() !== ''
  return !!value && typeof value === 'object' && JSON.stringify(value).includes('"text":"')
}
