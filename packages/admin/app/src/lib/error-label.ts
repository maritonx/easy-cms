import type { AdminField } from '@easy-cms/core'
import { localeName } from './content-locale'
import { fieldsInside, splitErrorPath } from './error-target'
import { label } from './i18n'
import { session } from './session'

/** "SEO › Title", with the language when the value of another one is meant: "Title (Thai)". */
export function errorLabel(fields: readonly AdminField[], errorPath: string): string {
  const { path, locale } = splitErrorPath(
    fields,
    errorPath,
    session.schema?.localization?.locales ?? [],
  )
  const parts = path.split('.')
  let list = fields
  const names: string[] = []
  for (const part of parts) {
    const field = list.find((f) => f.name === part)
    if (!field) {
      if (/^\d+$/.test(part)) names.push(`#${Number(part) + 1}`)
      continue
    }
    names.push(label(field.label, field.name))
    list = fieldsInside(field)
  }
  const name = names.join(' › ') || path
  return locale ? `${name} (${localeName(locale)})` : name
}
