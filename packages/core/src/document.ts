import type { ID } from './access.js'
import { matchesCondition } from './conditions.js'
import type { RequiredLocales } from './config.js'
import type { FieldError, ValidationRule } from './errors.js'
import {
  type BlocksField,
  type Field,
  type FilterOptions,
  hasRows,
  isHasMany,
  isPolymorphic,
  polymorphicValue,
  relationTargets,
  rowFields,
  type SelectField,
} from './fields.js'
import type { Localization } from './localization.js'
import { blockFields, blockNodes, blockOf } from './rich-text-blocks.js'
import { docLinkMarks, linkTarget } from './rich-text-links.js'
import { randomUUID } from './runtime/crypto.js'
import { trimChar } from './trim.js'

type Data = Record<string, unknown>

/**
 * `name@host.tld`: no whitespace, one `@`, and a dot inside the part after it. String operations,
 * not a regex: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` takes time quadratic in the length.
 */
export function isEmail(value: string): boolean {
  const at = value.indexOf('@')
  return (
    at > 0 &&
    !value.includes('@', at + 1) &&
    !/\s/.test(value) &&
    value.slice(at + 2, -1).includes('.')
  )
}

const isPlainObject = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** `3 files`, `1 document`, `2 rows`: the unit of a list field's `minRows` / `maxRows`. */
function itemsOf(field: Field, n: number): string {
  const unit = field.type === 'upload' ? 'file' : field.type === 'relationship' ? 'document' : 'row'
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === ''

/**
 * Turns text into a URL slug. Keeps letters and digits of any script,
 * so Thai titles stay readable: "สวัสดี World!" → "สวัสดี-world".
 */
export function slugify(text: string): string {
  return trimChar(
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-'),
    '-',
  )
}

/** Fills in `defaultValue` for fields that are missing, including inside groups and array rows. */
export function applyDefaults(
  fields: readonly Field[],
  data: Data,
  localization: Localization | null = null,
): Data {
  const result: Data = { ...data }
  for (const field of fields) {
    const value = result[field.name]
    if (field.type === 'group') {
      result[field.name] = applyDefaults(
        field.fields,
        isPlainObject(value) ? value : {},
        localization,
      )
    } else if (hasRows(field) && !field.localized) {
      if (Array.isArray(value)) {
        result[field.name] = value.map((row) => {
          const fields = rowFields(field, row)
          return fields && isPlainObject(row) ? applyDefaults(fields, row, localization) : row
        })
      }
    } else if (field.localized && localization && field.defaultValue !== undefined) {
      // Localized: the default fills the default locale only.
      const map = isPlainObject(value) ? value : {}
      if (map[localization.defaultLocale] === undefined) {
        result[field.name] = {
          ...map,
          [localization.defaultLocale]: structuredClone(field.defaultValue),
        }
      }
    } else if (value === undefined && field.defaultValue !== undefined) {
      result[field.name] = structuredClone(field.defaultValue)
    }
  }
  return result
}

/** Gives every field a value (`null`, `[]` or a nested object) so documents always have the same shape. */
export function fillMissing(fields: readonly Field[], data: Data): Data {
  const result: Data = { ...data }
  for (const field of fields) {
    const value = result[field.name]
    if (field.type === 'group') {
      result[field.name] = fillMissing(field.fields, isPlainObject(value) ? value : {})
    } else if (value === undefined) {
      result[field.name] = hasRows(field) || isHasMany(field) ? [] : null
    }
  }
  return result
}

/** Fills empty `slug` fields from their `from` field. Does not check uniqueness. */
export function generateSlugs(
  fields: readonly Field[],
  data: Data,
  localization: Localization | null = null,
): Data {
  const result: Data = { ...data }
  for (const field of fields) {
    if (field.type === 'slug' && field.localized && localization) {
      // One slug per locale, each from that locale's source value.
      const map = isPlainObject(result[field.name]) ? (result[field.name] as Data) : {}
      const source = field.from ? result[field.from] : undefined
      const next: Data = { ...map }
      for (const locale of localization.locales) {
        const current = map[locale]
        const from = isPlainObject(source) ? source[locale] : source
        if (typeof current === 'string' && current !== '') next[locale] = slugify(current)
        else if (typeof from === 'string' && from.trim() !== '') next[locale] = slugify(from)
      }
      result[field.name] = next
    } else if (field.type === 'slug') {
      const current = result[field.name]
      if (typeof current === 'string' && current !== '') {
        result[field.name] = slugify(current)
      } else if (field.from) {
        // A localized source gives a shared slug from its default locale's value.
        const raw = result[field.from]
        const source = isPlainObject(raw) && localization ? raw[localization.defaultLocale] : raw
        if (typeof source === 'string' && source.trim() !== '') result[field.name] = slugify(source)
      }
    } else if (field.type === 'group' && isPlainObject(result[field.name])) {
      result[field.name] = generateSlugs(field.fields, result[field.name] as Data, localization)
    } else if (hasRows(field) && Array.isArray(result[field.name])) {
      result[field.name] = (result[field.name] as unknown[]).map((row) => {
        const fields = rowFields(field, row)
        return fields && isPlainObject(row) ? generateSlugs(fields, row, localization) : row
      })
    }
  }
  return result
}

/**
 * Merges an update into the stored document. Top-level fields and group
 * fields merge key by key; arrays and hasMany values are replaced.
 */
export function mergeForUpdate(fields: readonly Field[], existing: Data, patch: Data): Data {
  const result: Data = {}
  for (const field of fields) {
    const has = Object.hasOwn(patch, field.name)
    const next = patch[field.name]
    const prev = existing[field.name]
    if (field.type === 'group' && has && isPlainObject(next)) {
      result[field.name] = mergeForUpdate(field.fields, isPlainObject(prev) ? prev : {}, next)
    } else {
      result[field.name] = has ? next : prev
    }
  }
  return result
}

/** Parses an id from user input. Integer ids may arrive as strings from URLs. */
export function parseId(value: unknown): ID | undefined {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : undefined
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) {
    const n = Number(value)
    return Number.isSafeInteger(n) ? n : undefined
  }
  return undefined
}

/** A reference to another document found while validating, checked against the database afterwards. */
export interface Reference {
  readonly field: string
  readonly collection: string
  readonly id: ID
  /** The relationship's `filterOptions`, checked when saving. */
  readonly filterOptions?: FilterOptions
  /** The upload's `mimeTypes`, checked when saving. */
  readonly mimeTypes?: readonly string[]
  /** The upload's `folder` with `folderOnly`: the file must be in it, checked when saving. */
  readonly folderOnly?: string
  /** A link in rich text (#326): its collection must exist and have a URL (`preview`). */
  readonly link?: true
}

export interface ValidateOptions {
  readonly operation: 'create' | 'update'
  /** Drafts may be incomplete: skip `required`, but still check types (FR-DRF-02). */
  readonly skipRequired?: boolean
  /** The whole top-level document, passed to custom `validate` functions. */
  readonly root: Data
  /** Localized fields hold `{ [locale]: value }`; each value is validated. */
  readonly localization?: Localization | null
  /**
   * The locale being written: `required` and custom `validate` apply to its values, and its
   * errors use the plain field path. Default: the default locale.
   */
  readonly locale?: string
  /** The locales in which `required` applies. Default `'written'`: only in `locale`. */
  readonly requiredLocales?: RequiredLocales
  /**
   * Called with the path of each `required` field that is empty in the default locale and passes
   * because another one is written.
   */
  readonly onDefaultMissing?: (path: string) => void
  /**
   * The stored value of what is validated (the document, then a group's, a list's, a row's).
   * What is empty in it already may stay empty, `required` or not; emptying a value is refused.
   * Default: everything required must have a value.
   */
  readonly previous?: unknown
}

export interface ValidateResult {
  /** Only known fields, with values normalized (ids parsed, dates as ISO strings, row ids filled). */
  readonly data: Data
  readonly errors: FieldError[]
  readonly references: Reference[]
}

const isBlank = (value: unknown) => isEmpty(value) || (Array.isArray(value) && value.length === 0)

const requiredIn = (
  setting: RequiredLocales = 'written',
  locale: string,
  written: string,
  defaultLocale: string,
) => setting === 'all' || locale === (setting === 'default' ? defaultLocale : written)

/** The options for a value inside the validated one, with its own `previous`. */
const inside = (options: ValidateOptions, previous: unknown): ValidateOptions =>
  options.previous === undefined ? options : { ...options, previous: previous ?? null }

/** The options for a row of a list: found by its id, as rows move. A new row has no `previous`. */
function insideRow(
  options: ValidateOptions,
  id: unknown,
  rowsOf: (previous: unknown) => readonly { id: unknown; data: unknown }[] = listRows,
): ValidateOptions {
  if (options.previous === undefined) return options
  const row = isEmpty(id) ? undefined : rowsOf(options.previous).find((r) => r.id === id)
  const { previous: _previous, ...rest } = options
  return row ? { ...rest, previous: row.data } : rest
}

const listRows = (previous: unknown) =>
  Array.isArray(previous)
    ? previous.filter(isPlainObject).map((row) => ({ id: row.id, data: row }))
    : []

const richTextRows = (previous: unknown) =>
  isPlainObject(previous)
    ? blockNodes(previous).map((node) => ({ id: node.attrs.id, data: blockFields(node) }))
    : []

/** Checks and normalizes data against fields. Unknown keys are dropped. */
export async function validateFields(
  fields: readonly Field[],
  input: Data,
  options: ValidateOptions,
  prefix = '',
): Promise<ValidateResult> {
  const data: Data = {}
  const errors: FieldError[] = []
  const references: Reference[] = []
  const stored = isPlainObject(options.previous) ? options.previous : {}
  /** Empty in the stored document already. */
  const wasBlank = (value: unknown) => options.previous !== undefined && isBlank(value)

  for (const field of fields) {
    const path = prefix + field.name
    const before = stored[field.name]
    const raw = input[field.name]
    const fail: Fail = (message, rule, params) =>
      errors.push(fieldError(path, message, rule, params))
    // A field the admin hides (`admin.condition`) isn't required.
    const condition = field.admin?.condition
    const skipRequired =
      options.skipRequired === true ||
      (condition !== undefined && !matchesCondition(condition, input))
    // Inside a hidden group, array or block, nothing is required either.
    const fieldOptions =
      skipRequired === (options.skipRequired === true) ? options : { ...options, skipRequired }

    if (field.type === 'group') {
      if (!isEmpty(raw) && !isPlainObject(raw)) {
        fail('must be an object')
        continue
      }
      const sub = await validateFields(
        field.fields,
        isPlainObject(raw) ? raw : {},
        inside(fieldOptions, before),
        `${path}.`,
      )
      data[field.name] = sub.data
      errors.push(...sub.errors)
      references.push(...sub.references)
      continue
    }

    const localization = options.localization
    if (field.localized && localization) {
      if (!isEmpty(raw) && !isPlainObject(raw)) {
        fail('must be an object with one value per locale')
        continue
      }
      const map = isPlainObject(raw) ? raw : {}
      const written = options.locale ?? localization.defaultLocale
      const out: Data = {}
      for (const locale of localization.locales) {
        const own = locale === written
        const localePath = own ? path : `${path}.${locale}`
        const failLocale: Fail = (message, rule, params) =>
          errors.push(fieldError(localePath, message, rule, params))
        const value = map[locale]
        const valueBefore = isPlainObject(before) ? before[locale] : undefined
        if (isBlank(value)) {
          if (field.required && !skipRequired && !wasBlank(valueBefore)) {
            if (requiredIn(options.requiredLocales, locale, written, localization.defaultLocale))
              failLocale('is required', 'required')
            else if (locale === localization.defaultLocale) options.onDefaultMissing?.(path)
          }
          out[locale] = hasRows(field) || isHasMany(field) ? [] : null
          if (own && !field.required) await runCustom(field, null, options, failLocale)
          continue
        }
        const normalized = await normalizeValue(
          field,
          value,
          localePath,
          inside(fieldOptions, valueBefore),
          failLocale,
          errors,
          references,
        )
        if (normalized === undefined) continue
        out[locale] = normalized
        if (own) await runCustom(field, normalized, options, failLocale)
      }
      data[field.name] = out
      continue
    }

    if (isBlank(raw)) {
      const mayBeBlank = skipRequired || wasBlank(before)
      if (field.required && !mayBeBlank) fail('is required', 'required')
      // An empty list is short of `minRows` too (drafts may be incomplete).
      else if (!mayBeBlank && 'minRows' in field && field.minRows)
        fail(`must have at least ${itemsOf(field, field.minRows)}`, 'minItems', {
          min: field.minRows,
        })
      data[field.name] = hasRows(field) || isHasMany(field) ? [] : null
      if (!field.required) await runCustom(field, null, options, fail)
      continue
    }

    const value = await normalizeValue(
      field,
      raw,
      path,
      inside(fieldOptions, before),
      fail,
      errors,
      references,
    )
    if (value === undefined) continue
    data[field.name] = value
    await runCustom(field, value, options, fail)
  }

  return { data, errors, references }
}

async function runCustom(field: Field, value: unknown, options: ValidateOptions, fail: Fail) {
  if (!field.validate) return
  const validate = field.validate as (
    value: unknown,
    ctx: unknown,
  ) => true | string | Promise<true | string>
  const result = await validate(value, { data: options.root, operation: options.operation })
  if (result !== true) fail(typeof result === 'string' ? result : 'is invalid')
}

/** Returns the normalized value, or `undefined` after reporting an error. */
/** Reports an error at the field; `rule` and `params` name a built-in check (see `ValidationRule`). */
type Fail = (message: string, rule?: ValidationRule, params?: Record<string, number>) => void

/** An error at `field`, with its rule when there is one. */
const fieldError = (
  field: string,
  message: string,
  rule?: ValidationRule,
  params?: Record<string, number>,
): FieldError => ({
  field,
  message,
  ...(rule ? { rule } : {}),
  ...(params ? { params } : {}),
})

async function normalizeValue(
  field: Field,
  raw: unknown,
  path: string,
  options: ValidateOptions,
  fail: Fail,
  errors: FieldError[],
  references: Reference[],
): Promise<unknown> {
  switch (field.type) {
    case 'text':
    case 'textarea':
    case 'slug': {
      if (typeof raw !== 'string') return fail('must be a string')
      if (field.type !== 'slug') {
        if (field.minLength !== undefined && raw.length < field.minLength)
          return fail(`must be at least ${field.minLength} characters`, 'minLength', {
            min: field.minLength,
          })
        if (field.maxLength !== undefined && raw.length > field.maxLength)
          return fail(`must be at most ${field.maxLength} characters`, 'maxLength', {
            max: field.maxLength,
          })
      }
      return raw
    }
    case 'email': {
      if (typeof raw !== 'string' || !isEmail(raw))
        return fail('must be a valid email address', 'email')
      return raw.trim().toLowerCase()
    }
    case 'number': {
      const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw
      if (typeof n !== 'number' || !Number.isFinite(n)) return fail('must be a number', 'number')
      if (field.min !== undefined && n < field.min)
        return fail(`must be at least ${field.min}`, 'min', { min: field.min })
      if (field.max !== undefined && n > field.max)
        return fail(`must be at most ${field.max}`, 'max', { max: field.max })
      return n
    }
    case 'boolean':
      if (typeof raw !== 'boolean') return fail('must be true or false')
      return raw
    case 'date': {
      const date = raw instanceof Date ? raw : typeof raw === 'string' ? new Date(raw) : undefined
      if (!date || Number.isNaN(date.getTime())) return fail('must be a valid date', 'date')
      return date.toISOString()
    }
    case 'select':
      return normalizeSelect(field, raw, fail)
    case 'json':
      try {
        return JSON.parse(JSON.stringify(raw))
      } catch {
        return fail('must be JSON-serializable')
      }
    case 'richText': {
      if (!isPlainObject(raw) || raw.type !== 'doc')
        return fail('must be a rich text document ({ type: "doc" })')
      // Links to documents keep only the id: their URL is worked out when read (#326).
      const marks = docLinkMarks(raw)
      const nodes = blockNodes(raw)
      if (marks.length === 0 && nodes.length === 0) return raw
      const doc = structuredClone(raw)
      for (const mark of docLinkMarks(doc)) {
        const target = linkTarget(mark.attrs.doc)
        const id = target ? parseId(target.value) : undefined
        if (!target || id === undefined)
          return fail('has a link to a document without { relationTo, value }')
        mark.attrs = {
          ...mark.attrs,
          doc: { relationTo: target.relationTo, value: id },
          href: null,
        }
        references.push({ field: path, collection: target.relationTo, id, link: true })
      }
      // Blocks between paragraphs (#328): their fields are checked as a blocks field's are.
      for (const node of blockNodes(doc)) {
        const { id: rawId, blockType } = node.attrs
        const id = typeof rawId === 'string' && rawId !== '' ? rawId : randomUUID()
        const block = blockOf(field, node)
        if (!block) {
          const known = field.blocks?.map((b) => `"${b.slug}"`).join(', ')
          errors.push({
            field: `${path}.${id}`,
            message: `has a block "${String(blockType)}" this field doesn't have${known ? `: use one of ${known}` : ''}`,
          })
          continue
        }
        const input = applyDefaults(block.fields, generateSlugs(block.fields, blockFields(node)))
        const sub = await validateFields(
          block.fields,
          input,
          insideRow(options, rawId, richTextRows),
          `${path}.${id}.`,
        )
        errors.push(...sub.errors)
        references.push(...sub.references)
        node.attrs = { ...node.attrs, blockType: block.slug, id, fields: sub.data }
      }
      return doc
    }
    case 'upload':
    case 'relationship': {
      const targets = relationTargets(field)
      const poly = isPolymorphic(field)
      const many = field.hasMany === true
      const values = many ? raw : [raw]
      if (!Array.isArray(values))
        return fail(poly ? 'must be an array of { relationTo, value }' : 'must be an array of ids')
      if (many && field.minRows !== undefined && values.length < field.minRows)
        return fail(`must have at least ${itemsOf(field, field.minRows)}`, 'minItems', {
          min: field.minRows,
        })
      if (many && field.maxRows !== undefined && values.length > field.maxRows)
        return fail(`must have at most ${itemsOf(field, field.maxRows)}`, 'maxItems', {
          max: field.maxRows,
        })
      const out: unknown[] = []
      for (const item of values) {
        // Several collections (#327): `{ relationTo, value }`, the value an id or a document.
        const pair = poly ? polymorphicValue(item) : undefined
        if (poly && (!pair || !targets.includes(pair.relationTo)))
          return fail(
            pair
              ? `can't link to "${pair.relationTo}": use one of ${targets.map((t) => `"${t}"`).join(', ')}`
              : `must be ${many ? 'a list of' : ''} { relationTo, value } with relationTo one of ${targets.map((t) => `"${t}"`).join(', ')}`,
          )
        const target = pair ? pair.relationTo : (targets[0] as string)
        const rawId = pair ? pair.value : item
        const id = parseId(isPlainObject(rawId) ? rawId.id : rawId)
        if (id === undefined)
          return fail(
            poly
              ? `must have the id of a "${target}" document as value`
              : `must be ${many ? 'ids' : 'an id'} of "${target}" documents`,
          )
        out.push(pair ? { relationTo: target, value: id } : id)
        references.push({
          field: path,
          collection: target,
          id,
          ...(field.filterOptions ? { filterOptions: field.filterOptions } : {}),
          ...(field.type === 'upload' && field.mimeTypes ? { mimeTypes: field.mimeTypes } : {}),
          ...(field.type === 'upload' && field.folder && field.folderOnly
            ? { folderOnly: field.folder }
            : {}),
        })
      }
      return many ? out : out[0]
    }
    case 'array': {
      if (!Array.isArray(raw)) return fail('must be an array')
      if (field.minRows !== undefined && raw.length < field.minRows)
        return fail(`must have at least ${field.minRows} rows`, 'minItems', { min: field.minRows })
      if (field.maxRows !== undefined && raw.length > field.maxRows)
        return fail(`must have at most ${field.maxRows} rows`, 'maxItems', { max: field.maxRows })
      const rows: Data[] = []
      for (const [i, row] of raw.entries()) {
        if (!isPlainObject(row)) {
          errors.push({ field: `${path}.${i}`, message: 'must be an object' })
          continue
        }
        const sub = await validateFields(
          field.fields,
          row,
          insideRow(options, row.id),
          `${path}.${i}.`,
        )
        errors.push(...sub.errors)
        references.push(...sub.references)
        const id = typeof row.id === 'string' && row.id !== '' ? row.id : randomUUID()
        rows.push({ id, ...sub.data })
      }
      return rows
    }
    case 'blocks':
      return normalizeBlocks(field, raw, path, options, fail, errors, references)
    case 'group':
      return raw // handled by the caller
  }
}

async function normalizeBlocks(
  field: BlocksField,
  raw: unknown,
  path: string,
  options: ValidateOptions,
  fail: Fail,
  errors: FieldError[],
  references: Reference[],
): Promise<unknown> {
  if (!Array.isArray(raw)) return fail('must be an array of blocks')
  if (field.minRows !== undefined && raw.length < field.minRows)
    return fail(`must have at least ${field.minRows} blocks`, 'minItems', { min: field.minRows })
  if (field.maxRows !== undefined && raw.length > field.maxRows)
    return fail(`must have at most ${field.maxRows} blocks`, 'maxItems', { max: field.maxRows })
  const rows: Data[] = []
  for (const [i, row] of raw.entries()) {
    const fields = rowFields(field, row)
    if (!isPlainObject(row) || !fields) {
      errors.push({
        field: `${path}.${i}.blockType`,
        message: `must be one of: ${field.blocks.map((b) => b.slug).join(', ')}`,
      })
      continue
    }
    const sub = await validateFields(fields, row, insideRow(options, row.id), `${path}.${i}.`)
    errors.push(...sub.errors)
    references.push(...sub.references)
    const id = typeof row.id === 'string' && row.id !== '' ? row.id : randomUUID()
    rows.push({ id, blockType: row.blockType, ...sub.data })
  }
  return rows
}

function normalizeSelect(field: SelectField, raw: unknown, fail: Fail): unknown {
  const allowed = field.options.map((o) => (typeof o === 'string' ? o : o.value))
  const values = field.hasMany ? raw : [raw]
  if (!Array.isArray(values)) return fail('must be an array')
  for (const v of values) {
    if (typeof v !== 'string' || !allowed.includes(v))
      return fail(`must be one of: ${allowed.join(', ')}`, 'option')
  }
  return field.hasMany ? [...new Set(values as string[])] : values[0]
}
