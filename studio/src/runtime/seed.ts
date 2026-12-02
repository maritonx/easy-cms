/**
 * Sample documents, so the admin opens with something in it. A template brings its own (see
 * templates/samples.ts); other collections get a few made from each field's type. A collection
 * that has documents already (from before the config changed) is left as it is.
 */
import type { Field } from '@easy-cms/core'

type Doc = Record<string, unknown>
type Id = string | number

/** What seeding needs of the CMS: the Local API, with access off. */
export interface SeedTarget {
  find(
    collection: string,
    options: { limit: number; where?: Record<string, unknown> },
  ): Promise<{ totalDocs: number; docs: Doc[] }>
  create(collection: string, data: Doc): Promise<Doc>
}

export interface SeedCollection {
  readonly slug: string
  readonly fields: readonly Field[]
  readonly drafts?: unknown
}

const PER_COLLECTION = 6
const TITLES = [
  'Getting started with Easy CMS',
  'Ten small things that make a site fast',
  'Writing for people who skim',
  'A field guide to content models',
  'What we learned shipping weekly',
  'Designing a calm admin',
  'Notes from the road',
  'Why drafts matter',
]
const NAMES = ['Ann Lee', 'Somchai Dee', 'Maya Chen', 'Lukas Weber', 'Nok Suda', 'Sam Rivera']
const WORDS =
  'Easy CMS keeps the content model in code, next to the app that shows it, so the two never drift apart.'

const labelOf = (field: Field): string => {
  const label = (field as { label?: unknown }).label
  if (typeof label === 'string') return label
  if (label && typeof label === 'object') return String(Object.values(label)[0] ?? field.name)
  return field.name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())
}

const paragraph = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
})

/** A value for one field of the n-th document; `undefined` leaves the field out. */
function valueFor(field: Field, n: number, ids: Map<string, Id[]>): unknown {
  const name = field.name.toLowerCase()
  switch (field.type) {
    case 'text':
      if (/title|headline|heading/.test(name)) return TITLES[n % TITLES.length]
      if (/name/.test(name)) return NAMES[n % NAMES.length]
      return `${labelOf(field)} ${n + 1}`
    case 'textarea':
      return WORDS
    case 'email':
      return `person${n + 1}@example.com`
    case 'number': {
      const { min = 0, max } = field as { min?: number; max?: number }
      const value = min + (n + 1) * 10
      return max === undefined ? value : Math.min(value, max)
    }
    case 'boolean':
      return n % 2 === 0
    case 'date':
      return new Date(Date.now() - n * 86_400_000).toISOString()
    case 'select': {
      const options = (field as { options: readonly (string | { value: string })[] }).options
      const pick = options[n % options.length]
      const value = typeof pick === 'string' ? pick : pick?.value
      if (value === undefined) return undefined
      return (field as { hasMany?: boolean }).hasMany ? [value] : value
    }
    case 'richText':
      return paragraph(WORDS)
    case 'json':
      return {}
    case 'relationship': {
      const to = (field as { to: string | readonly string[] }).to
      if (typeof to !== 'string') return undefined
      const targets = ids.get(to) ?? []
      const id = targets[n % Math.max(targets.length, 1)]
      if (id === undefined) return undefined
      return (field as { hasMany?: boolean }).hasMany ? [id] : id
    }
    case 'group':
      return docFor((field as { fields: readonly Field[] }).fields, n, ids)
    case 'array':
      return [docFor((field as { fields: readonly Field[] }).fields, n, ids)]
    default:
      // slug (made from another field), upload, blocks, ui, and field types from packages.
      return undefined
  }
}

function docFor(fields: readonly Field[], n: number, ids: Map<string, Id[]>): Doc {
  const doc: Doc = {}
  for (const field of fields) {
    if (!('name' in field) || !field.name) continue
    const value = valueFor(field, n, ids)
    if (value !== undefined) doc[field.name] = value
  }
  return doc
}

/** Collections a relationship of `collection` points to, inside `slugs`. */
function targetsOf(collection: SeedCollection, slugs: Set<string>): string[] {
  const out: string[] = []
  const walk = (fields: readonly Field[]) => {
    for (const field of fields) {
      const to = (field as { to?: unknown }).to
      if (field.type === 'relationship' && typeof to === 'string' && slugs.has(to)) out.push(to)
      const inner = (field as { fields?: readonly Field[] }).fields
      if (inner) walk(inner)
    }
  }
  walk(collection.fields)
  return out
}

/** Seeds the collections that are empty; returns how many documents were made, and problems. */
/**
 * A template's documents per collection, in the order to make them. A string `@slug:n` stands
 * for the id of the n-th document made in `slug` (a relationship), anywhere in a document,
 * `@role:<role>` for the first user with that role (its "my deals"), and `@day:<offset>:<hour>`
 * for that hour (UTC) `offset` days from the day it is seeded, so dates stay near today.
 */
export type Samples = Readonly<Record<string, readonly Doc[]>>

const REF = /^@([a-z0-9_-]+):(\d+)$/
const ROLE = /^@role:([a-z0-9_-]+)$/
const DAY = /^@day:(-?\d+):(\d+)$/

function resolve(value: unknown, ids: Map<string, Id[]>, people: Map<string, Id>): unknown {
  if (typeof value === 'string') {
    const day = DAY.exec(value)
    if (day) {
      const date = new Date()
      date.setUTCDate(date.getUTCDate() + Number(day[1]))
      date.setUTCHours(Number(day[2]), 0, 0, 0)
      return date.toISOString()
    }
    const role = ROLE.exec(value)
    if (role) return people.get(role[1] as string)
    const ref = REF.exec(value)
    return ref ? ids.get(ref[1] as string)?.[Number(ref[2])] : value
  }
  if (Array.isArray(value)) return value.map((v) => resolve(v, ids, people))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, ids, people)]))
  return value
}

/** A user per role named as `@role:<role>` in the samples: the first with that role. */
async function peopleFor(cms: SeedTarget, samples: Samples): Promise<Map<string, Id>> {
  const roles = new Set<string>()
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      const role = ROLE.exec(value)?.[1]
      if (role) roles.add(role)
    } else if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') Object.values(value).forEach(walk)
  }
  walk(samples)
  const people = new Map<string, Id>()
  for (const role of roles) {
    const found = await cms.find('users', { limit: 1, where: { role: { equals: role } } })
    const id = found.docs[0]?.id
    if (id !== undefined) people.set(role, id as Id)
  }
  return people
}

export async function seed(
  cms: SeedTarget,
  collections: readonly SeedCollection[],
  samples: Samples = {},
): Promise<{ created: number; problems: string[] }> {
  const slugs = new Set(collections.map((c) => c.slug))
  // A template's collections first, in its order; then the rest, those others point to first.
  const order = Object.keys(samples)
  const rank = (c: SeedCollection) => {
    const i = order.indexOf(c.slug)
    return i === -1 ? order.length + targetsOf(c, slugs).length : i
  }
  const ordered = [...collections].sort((a, b) => rank(a) - rank(b))
  const ids = new Map<string, Id[]>()
  const people = await peopleFor(cms, samples)
  const problems: string[] = []
  let created = 0
  for (const collection of ordered) {
    const existing = await cms.find(collection.slug, { limit: PER_COLLECTION })
    ids.set(
      collection.slug,
      existing.docs.map((d) => d.id as Id),
    )
    if (existing.totalDocs > 0) continue
    const own = samples[collection.slug]
    if (own) {
      for (const sample of own) {
        try {
          const doc = await cms.create(collection.slug, resolve(sample, ids, people) as Doc)
          ids.get(collection.slug)?.push(doc.id as Id)
          created++
        } catch (error) {
          problems.push(`${collection.slug}: ${(error as Error).message}`)
          break
        }
      }
      continue
    }
    // The media library's documents are made by uploading files (a config may name it itself).
    if (collection.slug === 'media') continue
    for (let n = 0; n < PER_COLLECTION; n++) {
      const data = docFor(collection.fields, n, ids)
      if (collection.drafts) data.status = n === PER_COLLECTION - 1 ? 'draft' : 'published'
      try {
        const doc = await cms.create(collection.slug, data)
        ids.get(collection.slug)?.push(doc.id as Id)
        created++
      } catch (error) {
        problems.push(`${collection.slug}: ${(error as Error).message}`)
        break
      }
    }
  }
  return { created, problems }
}
