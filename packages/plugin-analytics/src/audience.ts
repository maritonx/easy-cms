// Who reads (ADR-0081): where readers come from, and what they read on, as totals per day.
// Nothing per visitor: the user-agent and the country are made into a few values when a view
// arrives, then dropped; the referrer arrives as a host name only.
import type { CollectionConfig, EasyCMS, Where } from '@easy-cms/core'

/**
 * Totals per day, collection, locale, dimension and value. No personal data: kept for good. A
 * plural slug, so its GraphQL names (`analyticsAudienceCount`, `…Counts`) differ.
 */
export const AUDIENCE = 'analytics-audience-counts'

/**
 * The collection of pages that aren't content (the home page, a category, search…): their readers
 * and entries are counted under it, without the page's path (ADR-0081). `@` can't start a slug.
 */
export const PAGES = '@pages'

/**
 * The CMS locale of a page's `<html lang>`: the same code, or the only one with its language
 * (`th-TH` → `th`); else none.
 */
export function localeOfLang(lang: unknown, locales: readonly string[]): string {
  if (typeof lang !== 'string' || !lang || lang.length > 35) return ''
  const wanted = lang.toLowerCase()
  const same = locales.find((l) => l.toLowerCase() === wanted)
  if (same) return same
  const base = (code: string) => code.toLowerCase().split('-')[0]
  const matches = locales.filter((l) => base(l) === base(wanted))
  return matches.length === 1 ? (matches[0] as string) : ''
}

export const DIMENSIONS = ['referrer', 'device', 'country', 'browser', 'os'] as const
export type Dimension = (typeof DIMENSIONS)[number]
/** The four that every counted view has; `referrer` is counted on entering the site. */
export const READER_DIMENSIONS = ['device', 'country', 'browser', 'os'] as const

/** The referrer value of hosts with too few entries to show: referrer spam stays out of sight. */
export const OTHER_SITES = '*other'
/** Hosts with fewer entries than this in the range are shown as `OTHER_SITES`. */
export const MIN_SITE_ENTRIES = 3

const nobody = () => false

export const audienceCollection: CollectionConfig = {
  slug: AUDIENCE,
  labels: { singular: 'Audience count', plural: 'Audience counts' },
  access: { read: nobody, create: nobody, update: nobody, delete: nobody },
  fields: [
    // `<collection>:<locale>:<day>:<dimension>:<value>`, one row each.
    { name: 'key', type: 'text', required: true, unique: true },
    { name: 'collection', type: 'text', required: true, index: true },
    { name: 'locale', type: 'text' },
    { name: 'day', type: 'text', required: true, index: true },
    { name: 'dimension', type: 'text', required: true, index: true },
    { name: 'value', type: 'text', required: true },
    { name: 'views', type: 'number' },
    { name: 'uniques', type: 'number' },
  ],
}

// ---------- Values from the request ----------

export type Device = 'mobile' | 'tablet' | 'desktop'

/** `mobile`, `tablet` or `desktop`. An iPad that says it is a Mac counts as a desktop. */
export function deviceOf(userAgent: string): Device {
  if (/ipad|tablet|kindle|silk\/|playbook|android(?!.*mobile)/i.test(userAgent)) return 'tablet'
  if (/mobi|iphone|ipod|android|windows phone|blackberry|opera mini/i.test(userAgent))
    return 'mobile'
  return 'desktop'
}

/** `ios`, `android`, `windows`, `macos`, `linux` or `other`. */
export function osOf(userAgent: string): string {
  // iPhones and iPads say "like Mac OS X": before macOS.
  if (/iphone|ipad|ipod/i.test(userAgent)) return 'ios'
  if (/android/i.test(userAgent)) return 'android'
  if (/windows/i.test(userAgent)) return 'windows'
  if (/macintosh|mac os x/i.test(userAgent)) return 'macos'
  if (/cros/i.test(userAgent)) return 'other'
  if (/linux|x11/i.test(userAgent)) return 'linux'
  return 'other'
}

/**
 * The browser: the in-app browsers of LINE, Facebook and Instagram first (their pages are
 * opened from the app), then the others, which name Chrome or Safari too.
 */
export function browserOf(userAgent: string): string {
  if (/\bLine\//.test(userAgent)) return 'line'
  if (/FBAN|FBAV|FB_IAB|FBIOS/.test(userAgent)) return 'facebook'
  if (/Instagram/.test(userAgent)) return 'instagram'
  if (/SamsungBrowser/.test(userAgent)) return 'samsung'
  if (/\bEdg(e|A|iOS)?\//.test(userAgent)) return 'edge'
  if (/\bOPR\/|\bOpera\b|OPiOS/.test(userAgent)) return 'opera'
  if (/Firefox\/|FxiOS/.test(userAgent)) return 'firefox'
  if (/Chrome\/|CriOS/.test(userAgent)) return 'chrome'
  if (/Safari\//.test(userAgent) && /Version\//.test(userAgent)) return 'safari'
  return 'other'
}

/** The headers a host or CDN puts the visitor's country in, the platform's own first. */
export function countryHeaders(option: string | readonly string[] | undefined): string[] {
  if (option !== undefined) return (typeof option === 'string' ? [option] : [...option]).map(lower)
  if (process.env.VERCEL) return ['x-vercel-ip-country']
  return ['cf-ipcountry', 'cloudfront-viewer-country']
}
const lower = (s: string) => s.toLowerCase()

/**
 * A two-letter country code, or `unknown`. Only when the visitor's IP is known: then a proxy or
 * platform we trust is in front and set the header; without one, a visitor could send it.
 */
export function countryOf(headers: Headers, names: readonly string[], ipKnown: boolean): string {
  if (!ipKnown) return 'unknown'
  for (const name of names) {
    const value = headers.get(name)?.trim().toUpperCase()
    // XX: unknown (Cloudflare); T1: Tor.
    if (value && /^[A-Z]{2}$/.test(value) && value !== 'XX' && value !== 'T1') return value
  }
  return 'unknown'
}

/** Host names (and `utm_source` values) that are one source, by the name the admin shows. */
const SITES: [RegExp, string][] = [
  [/(^|\.)google(\.[a-z]{2,3}){1,2}$/, 'google'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)yahoo\.(com|co\.jp)$/, 'yahoo'],
  [/(^|\.)yandex\.[a-z]+$/, 'yandex'],
  [/(^|\.)baidu\.com$/, 'baidu'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'facebook'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(line\.me|line-apps\.com)$/, 'line'],
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, 'x'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)pinterest\.[a-z.]+$/, 'pinterest'],
  [/(^|\.)reddit\.com$/, 'reddit'],
  [/(^|\.)pantip\.com$/, 'pantip'],
  [/^com\.google\.android\.(gm|googlequicksearchbox)$/, 'google'],
]
const UTM: Record<string, string> = {
  fb: 'facebook',
  facebook: 'facebook',
  ig: 'instagram',
  instagram: 'instagram',
  line: 'line',
  lineoa: 'line',
  line_oa: 'line',
  'line-oa': 'line',
  twitter: 'x',
  x: 'x',
  google: 'google',
  youtube: 'youtube',
  yt: 'youtube',
  tiktok: 'tiktok',
  linkedin: 'linkedin',
}
/** The sources the admin names; any other value is a host name or a campaign's `utm_source`. */
export const KNOWN_SOURCES = new Set([...SITES.map(([, name]) => name), ...Object.values(UTM)])

const HOST = /^(?=.{1,100}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/
const UTM_VALUE = /^[a-z0-9._-]{1,40}$/

/**
 * Where an entry came from: the campaign's `utm_source` when the link had one, else the
 * referrer's host (known sites by their name, `www.` dropped), else `direct`.
 */
export function sourceOf(referrer: unknown, utmSource: unknown): string {
  const utm = typeof utmSource === 'string' ? utmSource.trim().toLowerCase() : ''
  if (UTM_VALUE.test(utm)) return UTM[utm] ?? utm
  const host = typeof referrer === 'string' ? referrer.trim().toLowerCase() : ''
  if (!HOST.test(host)) return 'direct'
  for (const [pattern, name] of SITES) if (pattern.test(host)) return name
  return host.replace(/^www\./, '')
}

// ---------- Counting ----------

/** Rows are created as needed: one find, maybe one create, then the counts go up. */
export async function addAudience(
  cms: EasyCMS,
  where: { collection: string; locale: string; day: string },
  values: Partial<Record<Dimension, string>>,
  unique: boolean,
) {
  for (const [dimension, value] of Object.entries(values)) {
    if (!value) continue
    const key = `${where.collection}:${where.locale}:${where.day}:${dimension}:${value}`
    const row = await findOrCreateRow(cms, key, { ...where, dimension, value })
    await cms.db.increment({ collection: AUDIENCE, id: row.id, field: 'views', by: 1 })
    if (unique)
      await cms.db.increment({ collection: AUDIENCE, id: row.id, field: 'uniques', by: 1 })
  }
}

async function findOrCreateRow(
  cms: EasyCMS,
  key: string,
  data: Record<string, unknown>,
): Promise<{ id: string | number }> {
  const find = async () =>
    (
      await cms.db.find({
        collection: AUDIENCE,
        where: { key: { equals: key } },
        sort: ['id'],
        limit: 1,
        page: 1,
      })
    ).docs[0] as { id: string | number } | undefined
  const found = await find()
  if (found) return found
  const at = new Date().toISOString()
  try {
    return (await cms.db.create({
      collection: AUDIENCE,
      data: { key, ...data, views: 0, uniques: 0, createdAt: at, updatedAt: at },
    })) as { id: string | number }
  } catch (error) {
    // Another request created it first (unique `key`).
    const again = await find()
    if (again) return again
    throw error
  }
}

// ---------- Adding up ----------

export interface AudienceSum {
  readonly dimension: string
  readonly value: string
  readonly views: number
  readonly uniques: number
}

export interface AudienceQuery {
  readonly from: string
  readonly to: string
  readonly collections: readonly string[]
  readonly locale?: string | undefined
}

/** One of the plugin's tables for raw SQL, with its schema when the config names one. */
export function tableName(cms: EasyCMS, name: string): string {
  const { tablePrefix = 'ecms_', tableSchema } = cms.db
  const quoted = (part: string) => `"${part.replace(/"/g, '')}"`
  return `${tableSchema ? `${quoted(tableSchema)}.` : ''}${quoted(`${tablePrefix}${name}`)}`
}

/** Views and uniques per dimension and value, added up by the database when it can. */
export function audienceSums(cms: EasyCMS, query: AudienceQuery): Promise<AudienceSum[]> {
  if (query.collections.length === 0) return Promise.resolve([])
  return cms.db.query ? sqlAudience(cms, query) : scanAudience(cms, query)
}

async function sqlAudience(cms: EasyCMS, query: AudienceQuery): Promise<AudienceSum[]> {
  const run = cms.db.query
  if (!run) throw new Error('The database adapter has no raw SQL')
  const table = tableName(cms, 'analytics_audience_counts')
  const strings: string[] = []
  const values: unknown[] = []
  let text = `select "dimension", "value", sum("views") as "views", sum("uniques") as "uniques" from ${table} where "day" >= `
  const bind = (value: unknown) => {
    strings.push(text)
    values.push(value)
    text = ''
  }
  bind(query.from)
  text += ' and "day" <= '
  bind(query.to)
  text += ' and "collection" in ('
  query.collections.forEach((c, i) => {
    if (i) text += ', '
    bind(c)
  })
  text += ')'
  if (query.locale !== undefined) {
    text += ' and "locale" = '
    bind(query.locale)
  }
  text += ' group by "dimension", "value"'
  strings.push(text)
  const rows = await run.call(cms.db, strings, values)
  return rows.map((row) => ({
    dimension: String(row.dimension ?? ''),
    value: String(row.value ?? ''),
    views: Number(row.views ?? 0),
    uniques: Number(row.uniques ?? 0),
  }))
}

async function scanAudience(cms: EasyCMS, query: AudienceQuery): Promise<AudienceSum[]> {
  const and: Where[] = [
    { day: { gte: query.from } },
    { day: { lte: query.to } },
    { collection: { in: [...query.collections] } },
  ]
  if (query.locale !== undefined) and.push({ locale: { equals: query.locale } })
  const totals = new Map<
    string,
    { dimension: string; value: string; views: number; uniques: number }
  >()
  for (let page = 1; ; page++) {
    const result = await cms.db.find({
      collection: AUDIENCE,
      where: { and },
      sort: ['id'],
      limit: 500,
      page,
    })
    for (const row of result.docs as Record<string, unknown>[]) {
      const dimension = String(row.dimension ?? '')
      const value = String(row.value ?? '')
      const key = `${dimension}\u0000${value}`
      const sum = totals.get(key) ?? { dimension, value, views: 0, uniques: 0 }
      sum.views += Number(row.views ?? 0)
      sum.uniques += Number(row.uniques ?? 0)
      totals.set(key, sum)
    }
    if (result.docs.length < 500) break
  }
  return [...totals.values()]
}

/** The first day with any count, for "all time". */
export async function firstAudienceDay(
  cms: EasyCMS,
  collections: readonly string[],
): Promise<string | null> {
  if (collections.length === 0) return null
  const found = await cms.db.find({
    collection: AUDIENCE,
    where: { collection: { in: [...collections] } },
    sort: ['day'],
    limit: 1,
    page: 1,
  })
  const day = (found.docs[0] as { day?: unknown } | undefined)?.day
  return typeof day === 'string' ? day : null
}

export interface AudienceValue {
  readonly value: string
  readonly views: number
  readonly uniques: number
}

/**
 * Each dimension's values, most readers first. Referrer hosts with fewer than
 * `MIN_SITE_ENTRIES` entries become one `OTHER_SITES` value, unless `all` (the CSV).
 */
export function byDimension(
  sums: readonly AudienceSum[],
  all = false,
): Record<Dimension, AudienceValue[]> {
  const out = Object.fromEntries(DIMENSIONS.map((d) => [d, [] as AudienceValue[]])) as Record<
    Dimension,
    AudienceValue[]
  >
  let otherViews = 0
  let otherUniques = 0
  for (const s of sums) {
    if (!(DIMENSIONS as readonly string[]).includes(s.dimension) || !(s.views || s.uniques))
      continue
    const dimension = s.dimension as Dimension
    if (
      !all &&
      dimension === 'referrer' &&
      s.value !== 'direct' &&
      !KNOWN_SOURCES.has(s.value) &&
      s.views < MIN_SITE_ENTRIES
    ) {
      otherViews += s.views
      otherUniques += s.uniques
      continue
    }
    out[dimension].push({ value: s.value, views: s.views, uniques: s.uniques })
  }
  if (otherViews || otherUniques)
    out.referrer.push({ value: OTHER_SITES, views: otherViews, uniques: otherUniques })
  for (const d of DIMENSIONS)
    out[d].sort(
      (a, b) => b.uniques - a.uniques || b.views - a.views || a.value.localeCompare(b.value),
    )
  return out
}
