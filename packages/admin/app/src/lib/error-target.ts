import type { AdminField } from '@easy-cms/core'

// Where an error summary's link goes (#390): the input of the field with the error.

/**
 * The path of an error in another content locale, `seo.title.th`, as the field's own path and
 * that locale: `seo.title` and `th`. The locale comes right after the localized field.
 */
export function splitErrorPath(
  fields: readonly AdminField[],
  path: string,
  locales: readonly string[],
): { path: string; locale: string | null } {
  const parts = path.split('.')
  let list = fields
  for (const [i, part] of parts.entries()) {
    const field = list.find((f) => f.name === part)
    if (!field) continue
    const next = parts[i + 1]
    if (field.localized && next !== undefined && locales.includes(next))
      return { path: [...parts.slice(0, i + 1), ...parts.slice(i + 2)].join('.'), locale: next }
    list = fieldsInside(field)
  }
  return { path, locale: null }
}

/**
 * The path of an error found in the locale `from`, as seen while `to` is edited: a localized
 * field's plain path means `from`, so `title` becomes `title.en`, and `title.th` just `title`.
 */
export function inEditedLocale(
  fields: readonly AdminField[],
  path: string,
  locales: readonly string[],
  from: string,
  to: string,
): string {
  if (from === to) return path
  const own = splitErrorPath(fields, path, locales)
  if (own.locale) return own.locale === to ? own.path : path
  const parts = path.split('.')
  let list = fields
  for (const [i, part] of parts.entries()) {
    const field = list.find((f) => f.name === part)
    if (!field) continue
    if (field.localized) return [...parts.slice(0, i + 1), from, ...parts.slice(i + 1)].join('.')
    list = fieldsInside(field)
  }
  return path
}

/** The fields of a group or a list's rows; of blocks, those of every block. */
export const fieldsInside = (field: AdminField): readonly AdminField[] =>
  field.fields ?? field.blocks?.flatMap((block) => block.fields) ?? []

/** A field's input id: `field-<path>`, dots and other marks as `-` (`meta.title` → `field-meta-title`). */
export function fieldInputId(path: string): string {
  return `field-${path.replace(/[^\w-]/g, '-')}`
}

/**
 * The input in `root` that a summary's link to `path` focuses. The edit page draws the title
 * (`useAsTitle`) as its big heading input, `doc-title`; a form of your own (`edit.component`)
 * draws it as any other field, `field-<path>`, so that is where the link goes when there is no
 * heading input.
 */
export function errorTarget(
  root: ParentNode,
  path: string,
  titleField?: string,
): HTMLElement | null {
  const ids = path === titleField ? ['doc-title', fieldInputId(path)] : [fieldInputId(path)]
  for (const id of ids) {
    // Ids are word characters and `-`: safe in a selector.
    const found = root.querySelector<HTMLElement>(`[id="${id}"]`)
    if (found) return found
  }
  return null
}

/** Scrolls to the input of the field with the error and focuses it. */
export function focusError(root: ParentNode, path: string, titleField?: string): boolean {
  const target = errorTarget(root, path, titleField)
  if (!target) return false
  target.scrollIntoView({ block: 'center' })
  target.focus({ preventScroll: true })
  return true
}
