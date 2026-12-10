// The admin's Audience page (ADR-0081): where readers came from and what they read on, in a
// range, for the counted collections this user may read. Same query as the Views page.
import type { Label } from '@easy-cms/core'
import {
  type AudienceValue,
  audienceSums,
  byDimension,
  DIMENSIONS,
  type Dimension,
  firstAudienceDay,
} from './audience.js'
import {
  type Context,
  csvField,
  localesOf,
  period,
  type Range,
  ReportError,
  type ReportQuery,
  readable,
} from './report.js'
import { dayOf } from './views.js'

export interface AudienceReport {
  readonly timeZone: string
  readonly range: Range
  readonly from: string
  readonly to: string
  readonly today: string
  readonly totals: {
    /** Counted views, and readers once a day per collection and locale. */
    readonly views: number
    readonly uniques: number
    /** Entries into the site: the referrer card's total. */
    readonly entries: number
  }
  readonly dimensions: Readonly<Record<Dimension, readonly AudienceValue[]>>
  readonly collections: readonly { readonly slug: string; readonly label: Label }[]
  readonly locales: readonly string[]
  /** Views arrive without the visitor's IP: no uniques, no country (`trustProxy`). */
  readonly ipUnknown: boolean
  /** The IP is known, yet no view had a country header: the CDN doesn't send one. */
  readonly countryMissing: boolean
}

async function scopeOf(c: Context, q: ReportQuery) {
  const available = await readable(c)
  if (q.collection && !available.includes(q.collection))
    throw new ReportError(`No views of "${q.collection}" here`, 404)
  const collections = q.collection ? [q.collection] : available
  const locales = localesOf(c.config)
  if (q.locale && !locales.includes(q.locale))
    throw new ReportError(`Unknown locale "${q.locale}"`, 400)
  const today = dayOf(c.at, c.timeZone)
  const p = period(q, today)
  const from = p.from ?? (await firstAudienceDay(c.cms, collections)) ?? today
  return { available, collections, locales, locale: q.locale || undefined, today, from, to: p.to }
}

const sumOf = (values: readonly AudienceValue[], key: 'views' | 'uniques') =>
  values.reduce((n, v) => n + v[key], 0)

/** The page's numbers. */
export async function audienceReportOf(
  c: Context & { ipUnknown: boolean },
  q: ReportQuery,
): Promise<AudienceReport> {
  const s = await scopeOf(c, q)
  const sums = await audienceSums(c.cms, {
    from: s.from,
    to: s.to,
    collections: s.collections,
    locale: s.locale,
  })
  const dimensions = byDimension(sums)
  // Every counted view adds one device: its total is the views'.
  const views = sumOf(dimensions.device, 'views')
  const countries = dimensions.country
  return {
    timeZone: c.timeZone,
    range: q.range,
    from: s.from,
    to: s.to,
    today: s.today,
    totals: {
      views,
      uniques: sumOf(dimensions.device, 'uniques'),
      entries: sumOf(dimensions.referrer, 'views'),
    },
    dimensions,
    collections: s.available.map((slug) => {
      const col = c.config.collections?.find((x) => x.slug === slug)
      return { slug, label: col?.labels?.plural ?? slug }
    }),
    locales: s.locales,
    ipUnknown: c.ipUnknown,
    countryMissing: !c.ipUnknown && views > 0 && countries.every((v) => v.value === 'unknown'),
  }
}

/** One line per dimension and value, every referrer host included. */
export async function audienceCsv(
  c: Context,
  q: ReportQuery,
): Promise<{ name: string; body: string }> {
  const s = await scopeOf(c, q)
  const sums = await audienceSums(c.cms, {
    from: s.from,
    to: s.to,
    collections: s.collections,
    locale: s.locale,
  })
  const dimensions = byDimension(sums, true)
  const lines: (string | number)[][] = [['dimension', 'value', 'uniques', 'views']]
  for (const d of DIMENSIONS)
    for (const v of dimensions[d]) lines.push([d, v.value, v.uniques, v.views])
  const body = `﻿${lines.map((line) => line.map(csvField).join(',')).join('\r\n')}\r\n`
  return { name: `audience_${s.from}_${s.to}.csv`, body }
}
