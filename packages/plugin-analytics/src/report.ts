// The admin's Analytics page (ADR-0080): the views of a range, compared with the range before,
// per day and per document, and the same as CSV. Sums come from the database (`GROUP BY`), or,
// for an adapter without raw SQL, from reading the rows.
import type { AuthUser, Config, EasyCMS, Label, RequestContext, Where } from '@easy-cms/core'
import { tableName } from './audience.js'
import { ALL, dayOf, daysUpTo, ID, VIEWS } from './views.js'

type Dim = 'collection' | 'doc' | 'locale' | 'day'

/** What to add up: `from`–`to` inclusive (both `*` for the all-time rows), grouped `by`. */
export interface SumQuery {
  readonly from: string
  readonly to: string
  readonly collections: readonly string[]
  readonly locale?: string | undefined
  readonly docs?: readonly string[] | undefined
  readonly by: readonly Dim[]
}

export interface Sum {
  readonly collection?: string
  readonly doc?: string
  readonly locale?: string
  readonly day?: string
  readonly views: number
  readonly uniques: number
  /** Seconds read, and the openings they came from (ADR-0080). */
  readonly seconds: number
  readonly timed: number
}

const MEASURES = ['views', 'uniques', 'seconds', 'timed'] as const
type Measure = (typeof MEASURES)[number]

/** Views, uniques and reading time of `analytics-views`, added up by the database when it can. */
export function sums(cms: EasyCMS, query: SumQuery): Promise<Sum[]> {
  if (query.collections.length === 0 || query.docs?.length === 0) return Promise.resolve([])
  return cms.db.query ? sqlSums(cms, query) : scanSums(cms, query)
}

/** One `GROUP BY`; the same SQL for SQLite and Postgres. Every value is a bound parameter. */
export async function sqlSums(cms: EasyCMS, query: SumQuery): Promise<Sum[]> {
  const run = cms.db.query
  if (!run) throw new Error('The database adapter has no raw SQL')
  const table = tableName(cms, 'analytics_views')
  const strings: string[] = []
  const values: unknown[] = []
  let text = ''
  const bind = (value: unknown) => {
    strings.push(text)
    values.push(value)
    text = ''
  }
  const list = (items: readonly string[]) => {
    items.forEach((item, i) => {
      if (i) text += ', '
      bind(item)
    })
  }
  const columns = query.by.map((d) => `"${d}"`).join(', ')
  text = `select ${columns ? `${columns}, ` : ''}${MEASURES.map((m) => `sum("${m}") as "${m}"`).join(', ')} from ${table} where "day" >= `
  bind(query.from)
  text += ' and "day" <= '
  bind(query.to)
  text += ' and "collection" in ('
  list(query.collections)
  text += ')'
  if (query.locale !== undefined) {
    text += ' and "locale" = '
    bind(query.locale)
  }
  if (query.docs) {
    text += ' and "doc" in ('
    list(query.docs)
    text += ')'
  }
  if (columns) text += ` group by ${columns}`
  strings.push(text)
  const rows = await run.call(cms.db, strings, values)
  return rows.map((row) => {
    const sum: Record<string, unknown> = {}
    for (const m of MEASURES) sum[m] = Number(row[m] ?? 0)
    for (const d of query.by) sum[d] = String(row[d] ?? '')
    return sum as unknown as Sum
  })
}

/** The same sums, reading 500 rows at a time. */
export async function scanSums(cms: EasyCMS, query: SumQuery): Promise<Sum[]> {
  const and: Where[] = [
    { day: { gte: query.from } },
    { day: { lte: query.to } },
    { collection: { in: [...query.collections] } },
  ]
  if (query.locale !== undefined) and.push({ locale: { equals: query.locale } })
  if (query.docs) and.push({ doc: { in: [...query.docs] } })
  const totals = new Map<string, Record<string, unknown> & Record<Measure, number>>()
  for (let page = 1; ; page++) {
    const result = await cms.db.find({
      collection: VIEWS,
      where: { and },
      sort: ['id'],
      limit: 500,
      page,
    })
    for (const row of result.docs as Record<string, unknown>[]) {
      const key = query.by.map((d) => String(row[d] ?? '')).join('\u0000')
      let sum = totals.get(key)
      if (!sum) {
        sum = { views: 0, uniques: 0, seconds: 0, timed: 0 }
        for (const d of query.by) sum[d] = String(row[d] ?? '')
        totals.set(key, sum)
      }
      for (const m of MEASURES) sum[m] += Number(row[m] ?? 0)
    }
    if (result.docs.length < 500) break
  }
  return [...totals.values()] as unknown as Sum[]
}

export const RANGES = ['7', '30', '90', 'custom', 'all'] as const
export type Range = (typeof RANGES)[number]
export const SORTS = ['views', 'uniques', 'time', 'title', 'change'] as const
export type Sort = (typeof SORTS)[number]
export const PAGE_SIZE = 50
/** At most ten years in one custom range. */
const MAX_DAYS = 3660
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** The page's query, as the admin's URL holds it. */
export interface ReportQuery {
  readonly range: Range
  readonly from?: string | undefined
  readonly to?: string | undefined
  readonly collection?: string | undefined
  readonly locale?: string | undefined
  readonly sort: Sort
  readonly dir: 'asc' | 'desc'
  readonly page: number
  /** The language of titles: the locale filter's, or the admin's. */
  readonly titleLocale?: string | undefined
}

export function reportQuery(params: URLSearchParams): ReportQuery {
  const get = (name: string) => params.get(name) || undefined
  const range = (RANGES as readonly string[]).includes(params.get('range') ?? '')
    ? (params.get('range') as Range)
    : '30'
  const sort = (SORTS as readonly string[]).includes(params.get('sort') ?? '')
    ? (params.get('sort') as Sort)
    : 'views'
  return {
    range,
    from: get('from'),
    to: get('to'),
    collection: get('collection'),
    locale: get('locale'),
    sort,
    // Titles go A to Z unless asked otherwise; numbers, highest first.
    dir: (params.get('dir') ?? (sort === 'title' ? 'asc' : 'desc')) === 'asc' ? 'asc' : 'desc',
    page: Math.max(1, Math.floor(Number(params.get('page')) || 1)),
    titleLocale: get('titleLocale'),
  }
}

export interface ReportRow {
  readonly collection: string
  readonly id: string
  /** `null`: deleted, or not readable by this user. */
  readonly title: string | null
  readonly views: number
  readonly uniques: number
  /** Seconds read, and the openings they came from: the average is `seconds / timed`. */
  readonly seconds: number
  readonly timed: number
  /** Views in the range before; `null` for all time. */
  readonly previous: number | null
  readonly locales: Readonly<Record<string, number>>
  /** Views across the range, at most 30 points. */
  readonly spark: readonly number[]
}

interface Totals {
  readonly views: number
  readonly uniques: number
  readonly seconds: number
  readonly timed: number
  readonly docs: number
}

export interface Report {
  readonly timeZone: string
  readonly range: Range
  readonly from: string
  readonly to: string
  /** Today in `timeZone`: the last day a range can reach. */
  readonly today: string
  readonly previous: { readonly from: string; readonly to: string } | null
  readonly totals: Totals
  readonly previousTotals: Totals | null
  /** Per day, `from` to `to`. */
  readonly dates: readonly string[]
  readonly views: readonly number[]
  readonly uniques: readonly number[]
  /** Per day of the range before, in the same order. */
  readonly previousViews: readonly number[] | null
  readonly rows: readonly ReportRow[]
  readonly page: number
  readonly pages: number
  readonly rowCount: number
  readonly collections: readonly { readonly slug: string; readonly label: Label }[]
  readonly locales: readonly string[]
  readonly ipUnknown: boolean
}

export class ReportError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404,
  ) {
    super(message)
  }
}

export interface Context {
  readonly cms: EasyCMS
  readonly config: Config
  readonly user: AuthUser
  readonly context: RequestContext
  readonly enabled: ReadonlySet<string>
  readonly timeZone: string
  readonly at: number
}

export const localesOf = (config: Config) =>
  config.localization
    ? config.localization.locales.map((l) =>
        typeof l === 'string' ? l : (l as { code: string }).code,
      )
    : []

/** The counted collections this user may read at all. */
export async function readable(c: Context): Promise<string[]> {
  const result: string[] = []
  for (const slug of c.enabled) {
    const ok = await c.cms
      .find(
        slug as never,
        {
          limit: 1,
          depth: 0,
          overrideAccess: false,
          user: c.user,
          context: c.context,
        } as never,
      )
      .then(() => true)
      .catch(() => false)
    if (ok) result.push(slug)
  }
  return result
}

/** The range's first and last day, and the range before (none for all time). */
export function period(q: ReportQuery, today: string) {
  if (q.range === 'all') return { from: null, to: today, previous: null }
  let from: string
  let to: string
  if (q.range === 'custom') {
    if (!q.from || !q.to || !DATE.test(q.from) || !DATE.test(q.to))
      throw new ReportError('from and to: dates as YYYY-MM-DD', 400)
    if (
      Number.isNaN(Date.parse(`${q.from}T00:00:00Z`)) ||
      Number.isNaN(Date.parse(`${q.to}T00:00:00Z`))
    )
      throw new ReportError('from and to: dates as YYYY-MM-DD', 400)
    ;[from, to] = q.from <= q.to ? [q.from, q.to] : [q.to, q.from]
    if (to > today) to = today
    if (from > to) from = to
  } else {
    to = today
    from = daysUpTo(today, Number(q.range))[0] as string
  }
  const length = daysBetween(from, to)
  if (length > MAX_DAYS) throw new ReportError(`At most ${MAX_DAYS} days`, 400)
  const before = daysUpTo(from, 2)[0] as string
  return { from, to, previous: { from: daysUpTo(before, length)[0] as string, to: before } }
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1

const titleField = (config: Config, collection: string) =>
  config.collections?.find((c) => c.slug === collection)?.useAsTitle

/** The rows' titles as this user may read them; `null` for deleted or hidden documents. */
async function titlesOf(
  c: Context,
  rows: readonly { collection: string; id: string }[],
  locale: string | undefined,
): Promise<Map<string, string | null>> {
  const titles = new Map<string, string | null>()
  const byCollection = new Map<string, string[]>()
  for (const r of rows)
    byCollection.set(r.collection, [...(byCollection.get(r.collection) ?? []), r.id])
  for (const [collection, ids] of byCollection) {
    const field = titleField(c.config, collection)
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      const found = await c.cms
        .find(
          collection as never,
          {
            where: { id: { in: chunk } },
            limit: chunk.length,
            depth: 0,
            draft: true,
            overrideAccess: false,
            user: c.user,
            context: c.context,
            ...(locale ? { locale } : {}),
          } as never,
        )
        .catch(() => ({ docs: [] }))
      const docs = new Map(
        (found.docs as Record<string, unknown>[]).map((d) => [String(d.id), d] as const),
      )
      for (const id of chunk) {
        const doc = docs.get(id)
        const title = doc && field ? doc[field] : undefined
        titles.set(
          `${collection}:${id}`,
          doc ? (typeof title === 'string' && title.trim() ? title : id) : null,
        )
      }
    }
  }
  return titles
}

/** Sums into a value per day, `dates` long. */
function perDay(dates: readonly string[], rows: readonly Sum[], key: Measure) {
  const index = new Map(dates.map((d, i) => [d, i]))
  const out = new Array<number>(dates.length).fill(0)
  for (const r of rows) {
    const i = index.get(r.day ?? '')
    if (i !== undefined) out[i] = (out[i] ?? 0) + r[key]
  }
  return out
}

/** At most 30 points: neighbouring days added up. */
function spark(daily: readonly number[]): number[] {
  const size = Math.max(1, Math.ceil(daily.length / 30))
  const out: number[] = []
  for (let i = 0; i < daily.length; i += size)
    out.push(daily.slice(i, i + size).reduce((a, b) => a + b, 0))
  return out
}

interface Built {
  readonly report: Omit<Report, 'rows'>
  readonly all: (Omit<ReportRow, 'title' | 'spark'> & { change: number | null })[]
  readonly collections: readonly string[]
  readonly locale: string | undefined
  readonly first: string
}

async function build(c: Context, q: ReportQuery): Promise<Built> {
  const available = await readable(c)
  if (q.collection && !available.includes(q.collection))
    throw new ReportError(`No views of "${q.collection}" here`, 404)
  const collections = q.collection ? [q.collection] : available
  const locales = localesOf(c.config)
  if (q.locale && !locales.includes(q.locale))
    throw new ReportError(`Unknown locale "${q.locale}"`, 400)
  const locale = q.locale || undefined
  const today = dayOf(c.at, c.timeZone)
  const p = period(q, today)
  const scope = { collections, locale }

  // Per day; for all time, from the first day with a view.
  const daily = await sums(c.cms, { ...scope, from: p.from ?? '0000-01-01', to: p.to, by: ['day'] })
  const first =
    p.from ??
    daily
      .map((r) => r.day ?? '')
      .filter((d) => d && d !== ALL)
      .sort()[0] ??
    today
  const dates = daysUpTo(p.to, daysBetween(first, p.to))
  const views = perDay(dates, daily, 'views')
  const uniques = perDay(dates, daily, 'uniques')

  // Per document and locale; all time reads the `*` rows, as the `views` field does.
  const docRows = await sums(c.cms, {
    ...scope,
    from: p.from ?? ALL,
    to: p.from ? p.to : ALL,
    by: ['collection', 'doc', 'locale'],
  })
  const docs = new Map<
    string,
    {
      collection: string
      id: string
      views: number
      uniques: number
      seconds: number
      timed: number
      locales: Record<string, number>
    }
  >()
  for (const r of docRows) {
    if (!r.views) continue
    const key = `${r.collection}:${r.doc}`
    const d = docs.get(key) ?? {
      collection: r.collection ?? '',
      id: r.doc ?? '',
      views: 0,
      uniques: 0,
      seconds: 0,
      timed: 0,
      locales: {},
    }
    d.views += r.views
    d.uniques += r.uniques
    d.seconds += r.seconds
    d.timed += r.timed
    if (r.locale) d.locales[r.locale] = (d.locales[r.locale] ?? 0) + r.views
    docs.set(key, d)
  }

  let previousTotals: Totals | null = null
  let previousViews: number[] | null = null
  const previousOf = new Map<string, number>()
  if (p.previous) {
    const prevDaily = await sums(c.cms, { ...scope, ...p.previous, by: ['day'] })
    previousViews = perDay(daysUpTo(p.previous.to, dates.length), prevDaily, 'views')
    const prevDocs = await sums(c.cms, { ...scope, ...p.previous, by: ['collection', 'doc'] })
    const t = { views: 0, uniques: 0, seconds: 0, timed: 0, docs: 0 }
    for (const r of prevDocs) {
      if (!r.views) continue
      previousOf.set(`${r.collection}:${r.doc}`, r.views)
      for (const m of MEASURES) t[m] += r[m]
      t.docs++
    }
    previousTotals = t
  }

  const all = [...docs.values()].map((d) => {
    const previous = p.previous ? (previousOf.get(`${d.collection}:${d.id}`) ?? 0) : null
    const change =
      previous === null
        ? null
        : previous === 0
          ? Number.POSITIVE_INFINITY
          : (d.views - previous) / previous
    return { ...d, previous, change }
  })
  const totals = { views: 0, uniques: 0, seconds: 0, timed: 0, docs: all.length }
  for (const d of all) for (const m of MEASURES) totals[m] += d[m]

  return {
    report: {
      timeZone: c.timeZone,
      range: q.range,
      from: first,
      to: p.to,
      today,
      previous: p.previous,
      totals,
      previousTotals,
      dates,
      views,
      uniques,
      previousViews,
      page: 1,
      pages: 1,
      rowCount: all.length,
      collections: available.map((slug) => {
        const col = c.config.collections?.find((x) => x.slug === slug)
        return { slug, label: col?.labels?.plural ?? slug }
      }),
      locales,
      ipUnknown: false,
    },
    all,
    collections,
    locale,
    first,
  }
}

/** Average seconds read, or `null` before any reading time. */
export const average = (r: { seconds: number; timed: number }) =>
  r.timed > 0 ? r.seconds / r.timed : null

function sortRows<
  T extends {
    views: number
    uniques: number
    seconds: number
    timed: number
    change: number | null
    id: string
  },
>(rows: T[], q: ReportQuery, title: (row: T) => string): T[] {
  const sign = q.dir === 'asc' ? 1 : -1
  const key = q.sort === 'change' && rows.every((r) => r.change === null) ? 'views' : q.sort
  return rows.sort((a, b) => {
    let d = 0
    if (key === 'title') d = title(a).localeCompare(title(b))
    else if (key === 'time') {
      // Documents without reading time last, either way.
      const x = average(a)
      const y = average(b)
      if (x === null || y === null)
        return (
          (x === null ? 1 : 0) - (y === null ? 1 : 0) ||
          b.views - a.views ||
          a.id.localeCompare(b.id)
        )
      d = x - y
    } else if (key === 'change') d = (a.change ?? 0) - (b.change ?? 0)
    else d = a[key] - b[key]
    if (Number.isNaN(d)) d = 0
    return sign * d || b.views - a.views || a.id.localeCompare(b.id)
  })
}

/** The page's numbers: one call per view of the page. */
export async function reportOf(
  c: Context & { ipUnknown: boolean },
  q: ReportQuery,
): Promise<Report> {
  const built = await build(c, q)
  let rows = built.all
  // Sorting by title needs every title; otherwise only the page's.
  let titles = new Map<string, string | null>()
  if (q.sort === 'title') {
    titles = await titlesOf(c, rows, q.titleLocale)
    const t = (r: { collection: string; id: string }) =>
      titles.get(`${r.collection}:${r.id}`) ?? r.id
    rows = sortRows(rows, q, t)
  } else rows = sortRows(rows, q, (r) => r.id)
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const page = Math.min(q.page, pages)
  const slice = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  if (q.sort !== 'title') titles = await titlesOf(c, slice, q.titleLocale)

  // Each row's views per day, for its sparkline.
  const ids = [...new Set(slice.map((r) => r.id))].filter((id) => ID.test(id))
  const perDoc = await sums(c.cms, {
    collections: [...new Set(slice.map((r) => r.collection))],
    locale: built.locale,
    docs: ids,
    from: built.first,
    to: built.report.to,
    by: ['collection', 'doc', 'day'],
  })
  const grouped = new Map<string, Sum[]>()
  for (const r of perDoc) {
    const key = `${r.collection}:${r.doc}`
    grouped.set(key, [...(grouped.get(key) ?? []), r])
  }

  return {
    ...built.report,
    page,
    pages,
    ipUnknown: c.ipUnknown,
    rows: slice.map((r) => {
      const key = `${r.collection}:${r.id}`
      return {
        collection: r.collection,
        id: r.id,
        title: titles.get(key) ?? null,
        views: r.views,
        uniques: r.uniques,
        seconds: r.seconds,
        timed: r.timed,
        previous: r.previous,
        locales: r.locales,
        spark: spark(perDay(built.report.dates, grouped.get(key) ?? [], 'views')),
      }
    }),
  }
}

/** A CSV field: quoted when needed; a leading =, +, - or @ is escaped so spreadsheets don't run it. */
export function csvField(value: string | number): string {
  const text = String(value)
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** `summary`: one line per document; `daily`: one per document, day and locale. */
export async function csvOf(
  c: Context,
  q: ReportQuery,
  kind: 'summary' | 'daily',
): Promise<{ name: string; body: string }> {
  const built = await build(c, q)
  const { from, to } = built.report
  let lines: (string | number)[][]
  if (kind === 'summary') {
    const titles = await titlesOf(c, built.all, q.titleLocale)
    const rows = sortRows(built.all, q, (r) => titles.get(`${r.collection}:${r.id}`) ?? r.id)
    lines = [
      ['collection', 'id', 'title', 'views', 'uniques', 'avg_seconds'],
      ...rows.map((r) => {
        const avg = average(r)
        return [
          r.collection,
          r.id,
          titles.get(`${r.collection}:${r.id}`) ?? '',
          r.views,
          r.uniques,
          avg === null ? '' : Math.round(avg),
        ]
      }),
    ]
  } else {
    const rows = await sums(c.cms, {
      collections: built.collections,
      locale: built.locale,
      from,
      to,
      by: ['day', 'collection', 'doc', 'locale'],
    })
    rows.sort(
      (a, b) =>
        (a.day ?? '').localeCompare(b.day ?? '') ||
        (a.collection ?? '').localeCompare(b.collection ?? '') ||
        (a.doc ?? '').localeCompare(b.doc ?? '') ||
        (a.locale ?? '').localeCompare(b.locale ?? ''),
    )
    lines = [
      ['date', 'collection', 'id', 'locale', 'views', 'uniques', 'seconds', 'timed'],
      ...rows
        .filter((r) => r.views)
        .map((r) => [
          r.day ?? '',
          r.collection ?? '',
          r.doc ?? '',
          r.locale ?? '',
          r.views,
          r.uniques,
          r.seconds,
          r.timed,
        ]),
    ]
  }
  const body = `﻿${lines.map((line) => line.map(csvField).join(',')).join('\r\n')}\r\n`
  return { name: `views-${kind}_${from}_${to}.csv`, body }
}
