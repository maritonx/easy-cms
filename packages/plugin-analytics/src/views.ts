// Views of the site's documents, counted by the CMS itself (ADR-0079): no cookie, no IP kept, so
// no consent to ask. A page names the document it shows; `analytics.js` sends a beacon; the
// counts are kept per document, locale and day.
import type {
  AuthUser,
  CollectionConfig,
  Config,
  EasyCMS,
  Endpoint,
  Field,
  JobConfig,
  RequestContext,
} from '@easy-cms/core'
import { hmac, rateKeys } from '@easy-cms/core/internal'
import {
  addAudience,
  browserOf,
  countryHeaders,
  countryOf,
  deviceOf,
  localeOfLang,
  osOf,
  PAGES,
  sourceOf,
} from './audience.js'
import { audienceCsv, audienceQuery, audienceReportOf } from './audience-report.js'
import { csvOf, ReportError, reportOf, reportQuery, sums } from './report.js'

/** Daily counts per document and locale, and one all-time row each (`day` = `*`). */
export const VIEWS = 'analytics-views'
/** Who was counted today: a hash per visitor and document, gone the next day. */
export const VISITORS = 'analytics-visitors'
/** The day's random salt of the visitor hash, gone the next day. */
export const SALTS = 'analytics-salts'
/** The field of the document's all-time views, kept up to date by the job. */
export const FIELD = 'views'
/** The all-time row's `day`. */
export const ALL = '*'
/** The same visitor opening the same document again within this time is one view. */
export const REPEAT = 30 * 60_000
/** Reading time a beacon may add: the page sends at least every two minutes. */
export const MAX_TIME_BEACON = 120
/** Reading-time beacons an IP may send a minute. */
export const TIME_RATE = 120

export interface ViewsOptions {
  /** The collections whose documents are counted; each gets a read-only `views` field. */
  readonly collections: readonly string[]
  /**
   * Below this many views, `GET <api>/analytics/views` answers `null`, so a page can hide a
   * small number. Default 0.
   */
  readonly publicMin?: number
  /** Who sees the numbers in the admin. Default: every admin user who may read the collection. */
  readonly roles?: readonly string[]
  /**
   * Views a visitor's IP may send per `window` seconds. Default 60 a minute; `false`: no limit.
   */
  readonly rateLimit?: { readonly max?: number; readonly window?: number } | false
  /**
   * Where a day starts and ends (an IANA name, e.g. `Asia/Bangkok`): the days views are counted
   * in, and when the visitor hash's salt changes. Default `UTC`. Set it before there are views:
   * changed later, the days before and after are cut at different hours.
   */
  readonly timeZone?: string
  /**
   * Reading time (ADR-0080): a reader who hasn't scrolled, moved the mouse, typed or touched for
   * this many seconds isn't reading. Default 30.
   */
  readonly idleSeconds?: number
  /** Reading time counted of one opening of a document, at most. Default 1,800 (30 minutes). */
  readonly maxSeconds?: number
  /**
   * Who reads (ADR-0081): totals per day of where readers come from (referrer or `utm_source`),
   * and their device, country, browser and OS, for the admin's Audience page. Nothing per
   * visitor. Default `true`; `'content'` counts the same for now; `false`: off.
   */
  readonly audience?: boolean | 'content'
  /**
   * The request headers the visitor's country is read from, first found first. Default:
   * `x-vercel-ip-country` on Vercel, else `cf-ipcountry` and `cloudfront-viewer-country`. Read
   * only when the visitor's IP is known (`trustProxy`, or the platform's own).
   */
  readonly countryHeader?: string | readonly string[]
}

/** Is the Audience page on? */
export const audienceOn = (options: ViewsOptions) => options.audience !== false
/** Are pages that aren't content counted too (`audience: true`, the default)? */
export const pagesOn = (options: ViewsOptions) =>
  options.audience === undefined || options.audience === true

/** The reading time options, checked. */
export function readingOf(options: ViewsOptions): { idle: number; max: number } {
  const idle = options.idleSeconds ?? 30
  const max = options.maxSeconds ?? 1800
  if (!Number.isInteger(idle) || idle < 1)
    throw new Error('analyticsPlugin: views.idleSeconds: a whole number of seconds, at least 1')
  if (!Number.isInteger(max) || max < 1)
    throw new Error('analyticsPlugin: views.maxSeconds: a whole number of seconds, at least 1')
  return { idle, max }
}

const nobody = () => false

/** Crawlers, previews and tools that say who they are. Pages need JavaScript anyway. */
const BOT =
  /bot|crawl|spider|slurp|archiv|facebookexternalhit|embedly|quora link|whatsapp|telegram|discord|preview|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl|wget|python|httpclient|okhttp|go-http|java\/|node-fetch|axios|postman|insomnia|phantom|selenium|puppeteer|playwright/i

export const isBot = (userAgent: string | null) => !userAgent || BOT.test(userAgent)

const formats = new Map<string, Intl.DateTimeFormat>()
/** `YYYY-MM-DD` in `timeZone` (default UTC). */
export function dayOf(time: number, timeZone = 'UTC'): string {
  let format = formats.get(timeZone)
  if (!format) {
    // en-CA writes dates as YYYY-MM-DD.
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    formats.set(timeZone, format)
  }
  return format.format(time)
}

/** The `days` dates up to `last` (`YYYY-MM-DD`), oldest first: calendar days, whatever DST does. */
export function daysUpTo(last: string, days: number): string[] {
  const end = Date.parse(`${last}T00:00:00Z`)
  return Array.from({ length: days }, (_, i) =>
    new Date(end - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10),
  )
}

/** The option's time zone, checked: a wrong name would count every view on no day at all. */
export function timeZoneOf(options: ViewsOptions): string {
  const zone = options.timeZone ?? 'UTC'
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
  } catch {
    throw new Error(
      `analyticsPlugin: views.timeZone "${zone}" is not a time zone (e.g. Asia/Bangkok)`,
    )
  }
  return zone
}

export const ID = /^[A-Za-z0-9_-]{1,64}$/

type Row = Record<string, unknown> & { id: string | number }

export const viewsCollection: CollectionConfig = {
  slug: VIEWS,
  labels: { singular: 'Content view count', plural: 'Content view counts' },
  access: { read: nobody, create: nobody, update: nobody, delete: nobody },
  fields: [
    // `<collection>:<doc>:<locale>:<day>`, one row each.
    { name: 'key', type: 'text', required: true, unique: true },
    { name: 'collection', type: 'text', required: true, index: true },
    { name: 'doc', type: 'text', required: true, index: true },
    { name: 'locale', type: 'text' },
    { name: 'day', type: 'text', required: true, index: true },
    { name: 'views', type: 'number' },
    { name: 'uniques', type: 'number' },
    // Reading time (ADR-0080): seconds read, and the openings they came from.
    { name: 'seconds', type: 'number' },
    { name: 'timed', type: 'number' },
  ],
}

export const visitorsCollection: CollectionConfig = {
  slug: VISITORS,
  labels: { singular: 'Content visitor', plural: 'Content visitors' },
  access: { read: nobody, create: nobody, update: nobody, delete: nobody },
  fields: [
    { name: 'key', type: 'text', required: true, unique: true },
    { name: 'day', type: 'text', required: true, index: true },
    { name: 'lastAt', type: 'text', required: true },
  ],
}

export const saltsCollection: CollectionConfig = {
  slug: SALTS,
  labels: { singular: 'Content view salt', plural: 'Content view salts' },
  access: { read: nobody, create: nobody, update: nobody, delete: nobody },
  fields: [
    { name: 'day', type: 'text', required: true, unique: true },
    { name: 'salt', type: 'text', required: true },
  ],
}

/** The read-only field of each counted collection: in the side column, with its chart. */
export function viewsField(collection: string, adminPath: string): Field {
  return {
    name: FIELD,
    type: 'number',
    defaultValue: 0,
    index: true,
    label: { en: 'Views', th: 'ยอดอ่าน' },
    // Only the job writes it, below the API.
    access: { create: nobody, update: nobody },
    admin: {
      position: 'sidebar',
      column: true,
      component: { tag: 'ecms-views-panel', props: { collection, adminPath } },
    },
  }
}

const now = () => Date.now()

/** Creates a row, or finds the one another request just created (unique `key`). */
async function findOrCreate(
  cms: EasyCMS,
  collection: string,
  key: { name: string; value: string },
  data: Record<string, unknown>,
): Promise<{ row: Row; created: boolean }> {
  const find = async () =>
    (
      await cms.db.find({
        collection,
        where: { [key.name]: { equals: key.value } },
        sort: ['id'],
        limit: 1,
        page: 1,
      })
    ).docs[0] as Row | undefined
  const found = await find()
  if (found) return { row: found, created: false }
  const at = new Date().toISOString()
  try {
    const row = (await cms.db.create({
      collection,
      data: { [key.name]: key.value, ...data, createdAt: at, updatedAt: at },
    })) as Row
    return { row, created: true }
  } catch (error) {
    const again = await find()
    if (again) return { row: again, created: false }
    throw error
  }
}

/** Counting, behind the public endpoints. */
export function createCounter(config: Config, options: ViewsOptions) {
  const enabled = new Set(options.collections)
  const locales = config.localization
    ? config.localization.locales.map((l) =>
        typeof l === 'string' ? l : (l as { code: string }).code,
      )
    : []
  const secret = config.secret
  const timeZone = timeZoneOf(options)

  // Per process (a little looser with several servers), keyed by a hash: no IP is kept.
  const limiter = (rate: { max: number; window: number } | null, name: string) => {
    let hits = new Map<string, number>()
    let window = ''
    return (ip: string, at: number) => {
      if (!rate) return false
      const current = String(Math.floor(at / (rate.window * 1000)))
      if (current !== window) {
        window = current
        hits = new Map()
      }
      const key = rateKeys(secret, `${name}:${ip}`, rate.window, at).current
      const n = (hits.get(key) ?? 0) + 1
      hits.set(key, n)
      return n > rate.max
    }
  }
  const limit = limiter(
    options.rateLimit === false ? null : { max: 60, window: 60, ...(options.rateLimit ?? {}) },
    'easy-view-rate',
  )
  const limitTime = limiter({ max: TIME_RATE, window: 60 }, 'easy-time-rate')

  // Documents a visitor may read, remembered a few minutes: a view of a draft isn't counted.
  const readable = new Map<string, { ok: boolean; until: number }>()
  const canRead = async (
    cms: EasyCMS,
    collection: string,
    id: string,
    context: RequestContext,
    at: number,
  ) => {
    const key = `${collection}:${id}`
    const known = readable.get(key)
    if (known && known.until > at) return known.ok
    const doc = await cms
      .findById(collection as never, id, {
        depth: 0,
        overrideAccess: false,
        user: null,
        context,
      } as never)
      .catch(() => null)
    if (readable.size > 5000) readable.clear()
    readable.set(key, { ok: doc !== null, until: at + 5 * 60_000 })
    return doc !== null
  }

  // The day's salt, from the database so every server hashes alike.
  let salt: { day: string; value: string } | null = null
  const saltOf = async (cms: EasyCMS, day: string) => {
    if (salt?.day === day) return salt.value
    const random = globalThis.crypto.randomUUID() + globalThis.crypto.randomUUID()
    const { row } = await findOrCreate(cms, SALTS, { name: 'day', value: day }, { salt: random })
    salt = { day, value: String(row.salt) }
    return salt.value
  }

  /** Adds a view (and a visitor) to the day's row and the all-time row. */
  const add = async (
    cms: EasyCMS,
    collection: string,
    doc: string,
    locale: string,
    day: string,
    unique: boolean,
  ) => {
    for (const d of [day, ALL]) {
      const { row } = await findOrCreate(
        cms,
        VIEWS,
        { name: 'key', value: `${collection}:${doc}:${locale}:${d}` },
        { collection, doc, locale, day: d, views: 0, uniques: 0 },
      )
      await cms.db.increment({ collection: VIEWS, id: row.id, field: 'views', by: 1 })
      if (unique) await cms.db.increment({ collection: VIEWS, id: row.id, field: 'uniques', by: 1 })
    }
  }

  let ipUnknown = false
  let warnedNoIp = false
  const withAudience = audienceOn(options)
  const withPages = pagesOn(options)
  const countryNames = countryHeaders(options.countryHeader)

  /**
   * A visitor's hash seen today: `new` the first time, `again` after `REPEAT`, else `repeat`.
   * The row is claimed before counting, so two requests at once count once.
   */
  const seen = async (
    cms: EasyCMS,
    key: string,
    day: string,
    at: number,
  ): Promise<'new' | 'again' | 'repeat'> => {
    const stamp = new Date(at).toISOString()
    const { row, created } = await findOrCreate(
      cms,
      VISITORS,
      { name: 'key', value: key },
      { day, lastAt: stamp },
    )
    if (created) return 'new'
    const last = Date.parse(String(row.lastAt))
    if (Number.isFinite(last) && at - last < REPEAT) return 'repeat'
    const { id: rowId, ...data } = row
    const claimed = await cms.db.update({
      collection: VISITORS,
      id: rowId,
      data: { ...data, lastAt: stamp, updatedAt: stamp },
      where: { lastAt: { equals: row.lastAt } },
    })
    return claimed ? 'again' : 'repeat'
  }

  /**
   * Who read (ADR-0081): a counted view adds to the reader's device, country, browser and OS,
   * once a day as a unique reader of the collection and locale; the page's first beacon (`e`)
   * adds an entry from its source, at most once in `REPEAT`.
   */
  async function countAudience(a: {
    cms: EasyCMS
    body: { e?: unknown; r?: unknown; u?: unknown } | null
    ip: string | undefined
    userAgent: string
    headers: Headers
    collection: string
    locale: string
    day: string
    at: number
    counted: boolean
  }) {
    const { cms, ip, userAgent, collection, locale, day, at } = a
    const where = { collection, locale, day }
    const salt = ip ? await saltOf(cms, day) : ''
    const hash = (text: string) => hmac(salt, text, 'base64url').slice(0, 32)
    if (a.counted) {
      const unique =
        !!ip &&
        (await seen(
          cms,
          hash(`easy-audience\n${ip}\n${userAgent}\n${collection}\n${locale}`),
          day,
          at,
        )) === 'new'
      await addAudience(
        cms,
        where,
        {
          device: deviceOf(userAgent),
          country: countryOf(a.headers, countryNames, !!ip),
          browser: browserOf(userAgent),
          os: osOf(userAgent),
        },
        unique,
      )
    }
    if (a.body?.e !== 1 && a.body?.e !== true) return
    const referrer = sourceOf(a.body.r, a.body.u)
    if (!ip) {
      await addAudience(cms, where, { referrer }, false)
      return
    }
    const entry = await seen(
      cms,
      hash(`easy-entry\n${ip}\n${userAgent}\n${collection}\n${locale}\n${referrer}`),
      day,
      at,
    )
    if (entry !== 'repeat') await addAudience(cms, where, { referrer }, entry === 'new')
  }

  /**
   * One beacon. Whatever happens the answer is the same (204), so a bot learns nothing from it.
   * Returns what was counted, for the tests.
   */
  async function count(args: {
    cms: EasyCMS
    body: unknown
    ip: string | undefined
    userAgent: string | null
    context: RequestContext
    /** The request's headers, for the country (ADR-0081). */
    headers?: Headers
    at?: number
  }): Promise<'view' | 'unique' | 'repeat' | 'ignored'> {
    const { cms, ip, userAgent, context } = args
    const at = args.at ?? now()
    const body = args.body as {
      c?: unknown
      id?: unknown
      l?: unknown
      e?: unknown
      r?: unknown
      u?: unknown
      p?: unknown
    } | null
    if (body?.p === 1 && body.c === undefined && body.id === undefined)
      return withPages ? countPage({ ...args, body, at }) : 'ignored'
    const collection = typeof body?.c === 'string' ? body.c : ''
    const id = typeof body?.id === 'string' || typeof body?.id === 'number' ? String(body.id) : ''
    if (!enabled.has(collection) || !ID.test(id)) return 'ignored'
    if (isBot(userAgent)) return 'ignored'
    // A locale only where the site has them: anything else would make rows for nothing.
    const locale = typeof body?.l === 'string' && locales.includes(body.l) ? body.l : ''
    if (ip && limit(ip, at)) return 'ignored'
    if (!(await canRead(cms, collection, id, context, at))) return 'ignored'
    const day = dayOf(at, timeZone)
    const done = async (outcome: 'view' | 'unique' | 'repeat') => {
      if (withAudience)
        await countAudience({
          cms,
          body,
          ip,
          userAgent: userAgent ?? '',
          headers: args.headers ?? new Headers(),
          collection,
          locale,
          day,
          at,
          counted: outcome !== 'repeat',
        })
      return outcome
    }

    // The admin warns while views arrive without one; it stops once `trustProxy` is set.
    ipUnknown = !ip
    if (!ip) {
      // Behind a proxy without `trustProxy`: views, but no visitors and no repeats.
      if (!warnedNoIp) {
        warnedNoIp = true
        cms.logger.warn(
          'analyticsPlugin: the client IP is unknown, so views are counted without unique visitors. Set trustProxy behind a proxy.',
        )
      }
      await add(cms, collection, id, locale, day, false)
      return done('view')
    }

    const visitor = hmac(
      await saltOf(cms, day),
      `${ip}\n${userAgent}\n${collection}\n${id}\n${locale}`,
      'base64url',
    ).slice(0, 32)
    const visit = await seen(cms, visitor, day, at)
    if (visit === 'repeat') return done('repeat')
    await add(cms, collection, id, locale, day, visit === 'new')
    return done(visit === 'new' ? 'unique' : 'view')
  }

  /**
   * A page that isn't content (ADR-0081): its reader and entry, under `PAGES`, in the language of
   * its `<html lang>`. Neither the page nor a view of it is kept: every opening counts, as the
   * page isn't known to tell a repeat.
   */
  async function countPage(args: {
    cms: EasyCMS
    body: { l?: unknown; e?: unknown; r?: unknown; u?: unknown }
    ip: string | undefined
    userAgent: string | null
    headers?: Headers
    at: number
  }): Promise<'view' | 'ignored'> {
    const { cms, ip, userAgent, at } = args
    if (isBot(userAgent)) return 'ignored'
    if (ip && limit(ip, at)) return 'ignored'
    ipUnknown = !ip
    await countAudience({
      cms,
      body: args.body,
      ip,
      userAgent: userAgent ?? '',
      headers: args.headers ?? new Headers(),
      collection: PAGES,
      locale: localeOfLang(args.body.l, locales),
      day: dayOf(at, timeZone),
      at,
      counted: true,
    })
    return 'view'
  }

  // When each reader last sent reading time, by a hash, a few minutes: a beacon adds at most the
  // time since the one before.
  const lastTime = new Map<string, number>()

  /**
   * Reading time (ADR-0080): seconds a reader spent on the document since the last beacon, and
   * `first` on the first beacon of an opening. The same filters as a view. Returns the seconds
   * added, for the tests.
   */
  async function time(args: {
    cms: EasyCMS
    body: unknown
    ip: string | undefined
    userAgent: string | null
    context: RequestContext
    at?: number
  }): Promise<number> {
    const { cms, ip, userAgent, context } = args
    const at = args.at ?? now()
    const body = args.body as {
      c?: unknown
      id?: unknown
      l?: unknown
      s?: unknown
      f?: unknown
    } | null
    const collection = typeof body?.c === 'string' ? body.c : ''
    const id = typeof body?.id === 'string' || typeof body?.id === 'number' ? String(body.id) : ''
    let seconds = typeof body?.s === 'number' ? Math.floor(body.s) : 0
    if (!enabled.has(collection) || !ID.test(id) || !(seconds >= 1)) return 0
    if (isBot(userAgent)) return 0
    const locale = typeof body?.l === 'string' && locales.includes(body.l) ? body.l : ''
    if (ip && limitTime(ip, at)) return 0
    if (!(await canRead(cms, collection, id, context, at))) return 0
    seconds = Math.min(seconds, MAX_TIME_BEACON)
    if (ip) {
      const reader = hmac(
        secret,
        `easy-time:${ip}\n${userAgent}\n${collection}\n${id}\n${locale}`,
        'base64url',
      ).slice(0, 32)
      const last = lastTime.get(reader)
      // A second of slack for the network; less time than that passed: nothing to add.
      if (last !== undefined) seconds = Math.min(seconds, Math.floor((at - last) / 1000) + 1)
      if (seconds < 1) return 0
      if (lastTime.size > 20_000)
        for (const [key, when] of lastTime) if (at - when > 5 * 60_000) lastTime.delete(key)
      lastTime.set(reader, at)
    }
    const day = dayOf(at, timeZone)
    for (const d of [day, ALL]) {
      const { row } = await findOrCreate(
        cms,
        VIEWS,
        { name: 'key', value: `${collection}:${id}:${locale}:${d}` },
        { collection, doc: id, locale, day: d, views: 0, uniques: 0, seconds: 0, timed: 0 },
      )
      await cms.db.increment({ collection: VIEWS, id: row.id, field: 'seconds', by: seconds })
      if (body?.f === 1 || body?.f === true)
        await cms.db.increment({ collection: VIEWS, id: row.id, field: 'timed', by: 1 })
    }
    return seconds
  }

  return { count, time, canRead, enabled, ipUnknown: () => ipUnknown }
}

/** All-time views per document of `collection`, every locale together. */
export async function totalsOf(
  cms: EasyCMS,
  collection: string,
  docs?: readonly string[],
): Promise<Map<string, number>> {
  const totals = new Map<string, number>()
  const where = {
    and: [
      { collection: { equals: collection } },
      { day: { equals: ALL } },
      ...(docs ? [{ doc: { in: docs } }] : []),
    ],
  }
  for (let page = 1; ; page++) {
    const result = await cms.db.find({ collection: VIEWS, where, sort: ['id'], limit: 500, page })
    for (const row of result.docs as Row[]) {
      const doc = String(row.doc)
      totals.set(doc, (totals.get(doc) ?? 0) + Number(row.views ?? 0))
    }
    if (result.docs.length < 500) break
  }
  return totals
}

/**
 * Every ten minutes: copies the totals onto the documents' `views` field, and drops the hashes
 * and salts of past days. The total is written as it is, not added to, so a value a published
 * draft or a restored version brought back is put right on the next run.
 */
export function viewsJob(options: ViewsOptions): JobConfig {
  return {
    name: 'analytics:views',
    every: 600,
    async run({ cms, now: when }) {
      const today = dayOf(when.getTime(), timeZoneOf(options))
      for (const collection of [VISITORS, SALTS]) {
        for (;;) {
          const old = await cms.db.find({
            collection,
            where: { day: { lt: today } },
            sort: ['id'],
            limit: 500,
            page: 1,
          })
          for (const row of old.docs as Row[]) await cms.db.delete({ collection, id: row.id })
          if (old.docs.length < 500) break
        }
      }
      await syncTotals(cms, options.collections)
    },
  }
}

/** Puts each document's all-time total into its `views` field, where it differs. */
export async function syncTotals(cms: EasyCMS, collections: readonly string[]) {
  for (const collection of collections) {
    const totals = await totalsOf(cms, collection)
    for (const [doc, total] of totals) {
      const current = (await cms
        .findById(collection as never, doc, { depth: 0 } as never)
        .catch(() => null)) as Record<string, unknown> | null
      if (!current) continue
      const value = typeof current[FIELD] === 'number' ? (current[FIELD] as number) : 0
      if (value === total) continue
      // One statement, below hooks, versions and `updatedAt`.
      await cms.increment(collection as never, doc, FIELD, total - value).catch(() => null)
    }
  }
}

/** What the admin's chart and dashboard panel read. */
export interface ViewStats {
  readonly days: number
  /** The days' time zone (`views.timeZone`). */
  readonly timeZone: string
  /** `YYYY-MM-DD` in `timeZone`, oldest first. */
  readonly dates: readonly string[]
  readonly views: readonly number[]
  /** Visitors per day: the same person on two days counts twice. */
  readonly uniques: readonly number[]
  /** One document: all-time views, and the range's views per locale. */
  readonly total?: number
  readonly locales?: Readonly<Record<string, number>>
  /** One document: seconds read in the range, and the openings they came from (ADR-0080). */
  readonly seconds?: number
  readonly timed?: number
  /** The whole site: the documents most viewed in the range. */
  readonly top?: readonly {
    readonly collection: string
    readonly id: string
    readonly title: string
    readonly views: number
  }[]
  /** The last view arrived without the visitor's IP: `trustProxy` is missing. */
  readonly ipUnknown: boolean
}

/** May `user` see the numbers at all? */
export function mayView(user: AuthUser | null, options: ViewsOptions) {
  if (!user) return false
  // Site members (auth.members) have no admin.
  if (user.member) return false
  return options.roles ? options.roles.includes(user.role) : true
}

/** The numbers for the admin: one document (`collection` and `id`), or the whole site. */
export async function statsOf(args: {
  cms: EasyCMS
  config: Config
  user: AuthUser
  context: RequestContext
  days: number
  collection?: string
  id?: string
  at?: number
  timeZone?: string
  enabled: ReadonlySet<string>
  ipUnknown: boolean
}): Promise<ViewStats | null> {
  const { cms, user, context, days, enabled } = args
  const at = args.at ?? now()
  const timeZone = args.timeZone ?? 'UTC'
  const dates = daysUpTo(dayOf(at, timeZone), days)
  const index = new Map(dates.map((d, i) => [d, i]))
  const views = new Array<number>(days).fill(0)
  const uniques = new Array<number>(days).fill(0)
  const since = dates[0] as string
  const until = dates[dates.length - 1] as string
  const readAs = { depth: 0, overrideAccess: false, user, context }

  if (args.collection !== undefined && args.id !== undefined) {
    if (!enabled.has(args.collection) || !ID.test(args.id)) return null
    const doc = await cms
      .findById(args.collection as never, args.id, { ...readAs, draft: true } as never)
      .catch(() => null)
    if (!doc) return null
    const locales: Record<string, number> = {}
    let seconds = 0
    let timed = 0
    const rows = await sums(cms, {
      collections: [args.collection],
      docs: [args.id],
      from: since,
      to: until,
      by: ['day', 'locale'],
    })
    for (const row of rows) {
      const i = index.get(row.day ?? '')
      if (i === undefined) continue
      views[i] = (views[i] ?? 0) + row.views
      uniques[i] = (uniques[i] ?? 0) + row.uniques
      if (row.locale) locales[row.locale] = (locales[row.locale] ?? 0) + row.views
      seconds += row.seconds
      timed += row.timed
    }
    const total = (await totalsOf(cms, args.collection, [args.id])).get(args.id) ?? 0
    return {
      days,
      timeZone,
      dates,
      views,
      uniques,
      total,
      locales,
      seconds,
      timed,
      ipUnknown: args.ipUnknown,
    }
  }

  const scope = { collections: [...enabled], from: since, to: until }
  for (const row of await sums(cms, { ...scope, by: ['day'] })) {
    const i = index.get(row.day ?? '')
    if (i === undefined) continue
    views[i] = (views[i] ?? 0) + row.views
    uniques[i] = (uniques[i] ?? 0) + row.uniques
  }
  const perDoc = new Map<string, number>()
  for (const row of await sums(cms, { ...scope, by: ['collection', 'doc'] }))
    if (row.views) perDoc.set(`${row.collection}:${row.doc}`, row.views)
  // The five most viewed that this user may read, with their titles.
  const top: { collection: string; id: string; title: string; views: number }[] = []
  for (const [key, n] of [...perDoc].sort((a, b) => b[1] - a[1])) {
    if (top.length >= 5) break
    const split = key.indexOf(':')
    const collection = key.slice(0, split)
    const id = key.slice(split + 1)
    const doc = (await cms
      .findById(collection as never, id, { ...readAs, draft: true } as never)
      .catch(() => null)) as Record<string, unknown> | null
    if (!doc) continue
    const useAsTitle = args.config.collections?.find((c) => c.slug === collection)?.useAsTitle
    const title = useAsTitle ? doc[useAsTitle] : undefined
    top.push({ collection, id, title: typeof title === 'string' && title ? title : id, views: n })
  }
  return { days, timeZone, dates, views, uniques, top, ipUnknown: args.ipUnknown }
}

/** The endpoints: the beacon, the public numbers and the admin's. */
export function viewsEndpoints(config: Config, options: ViewsOptions): Endpoint[] {
  const counter = createCounter(config, options)
  const publicMin = options.publicMin ?? 0

  const beacon: Endpoint = {
    path: '/analytics/view',
    method: 'post',
    handler: async ({ request, text, ip, cms, context }) => {
      // Sent as text/plain: a simple request, no CORS preflight from a frontend elsewhere.
      const body = await text()
        .then((t) => (t.length > 1000 ? null : JSON.parse(t)))
        .catch(() => null)
      await counter.count({
        cms,
        body,
        ip,
        userAgent: request.headers.get('user-agent'),
        headers: request.headers,
        context,
      })
      return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
    },
  }

  const numbers: Endpoint = {
    path: '/analytics/views',
    method: 'get',
    handler: async ({ url, cms, context }) => {
      const collection = url.searchParams.get('collection') ?? ''
      const ids = [
        ...new Set(
          (url.searchParams.get('ids') ?? '')
            .split(',')
            .map((s) => s.trim())
            .filter((s) => ID.test(s)),
        ),
      ]
      if (!counter.enabled.has(collection))
        return Response.json(
          { errors: [{ message: `Views are not counted for "${collection}"` }] },
          { status: 404 },
        )
      if (ids.length === 0 || ids.length > 100)
        return Response.json(
          { errors: [{ message: 'ids: 1 to 100 document IDs, comma-separated' }] },
          { status: 400 },
        )
      // Only what a visitor may read: the numbers don't tell that a draft exists.
      const visible = await cms
        .find(
          collection as never,
          {
            where: { id: { in: ids } },
            limit: 100,
            depth: 0,
            overrideAccess: false,
            user: null,
            context,
          } as never,
        )
        .catch(() => ({ docs: [] }))
      const shown = (visible.docs as { id: string | number }[]).map((d) => String(d.id))
      const totals = shown.length > 0 ? await totalsOf(cms, collection, shown) : new Map()
      const views: Record<string, number | null> = {}
      for (const id of shown) {
        const n = totals.get(id) ?? 0
        views[id] = n < publicMin ? null : n
      }
      return Response.json(
        { views },
        { headers: { 'cache-control': 'public, max-age=60', vary: 'origin' } },
      )
    },
  }

  const stats: Endpoint = {
    path: '/analytics/views/stats.json',
    method: 'get',
    handler: async ({ url, user, cms, context }) => {
      if (!user)
        return Response.json({ errors: [{ message: 'Log in to see views' }] }, { status: 401 })
      if (!mayView(user, options))
        return Response.json({ errors: [{ message: 'Not allowed' }] }, { status: 403 })
      const days = url.searchParams.get('days') === '7' ? 7 : 30
      const collection = url.searchParams.get('collection') ?? undefined
      const id = url.searchParams.get('id') ?? undefined
      const result = await statsOf({
        cms,
        config,
        user,
        context,
        days,
        ...(collection !== undefined && id !== undefined ? { collection, id } : {}),
        timeZone: timeZoneOf(options),
        enabled: counter.enabled,
        ipUnknown: counter.ipUnknown(),
      })
      if (!result) return Response.json({ errors: [{ message: 'Not found' }] }, { status: 404 })
      return Response.json(result, { headers: { 'cache-control': 'no-store' } })
    },
  }

  const time: Endpoint = {
    path: '/analytics/time',
    method: 'post',
    handler: async ({ request, text, ip, cms, context }) => {
      // As the view's beacon: text/plain, and the same answer whatever happens.
      const body = await text()
        .then((t) => (t.length > 1000 ? null : JSON.parse(t)))
        .catch(() => null)
      await counter.time({
        cms,
        body,
        ip,
        userAgent: request.headers.get('user-agent'),
        context,
      })
      return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
    },
  }

  /** The admin's Analytics page (ADR-0080): its numbers, and the same as CSV. */
  const reportContext = async (
    user: AuthUser | null,
    cms: EasyCMS,
    context: RequestContext,
  ): Promise<Response | Parameters<typeof csvOf>[0]> => {
    if (!user)
      return Response.json({ errors: [{ message: 'Log in to see views' }] }, { status: 401 })
    if (!mayView(user, options))
      return Response.json({ errors: [{ message: 'Not allowed' }] }, { status: 403 })
    return {
      cms,
      config,
      user,
      context,
      enabled: counter.enabled,
      timeZone: timeZoneOf(options),
      at: now(),
    }
  }
  const failed = (error: unknown) => {
    if (error instanceof ReportError)
      return Response.json({ errors: [{ message: error.message }] }, { status: error.status })
    throw error
  }

  const report: Endpoint = {
    path: '/analytics/views/report.json',
    method: 'get',
    handler: async ({ url, user, cms, context }) => {
      const c = await reportContext(user, cms, context)
      if (c instanceof Response) return c
      try {
        const result = await reportOf(
          { ...c, ipUnknown: counter.ipUnknown() },
          reportQuery(url.searchParams),
        )
        return Response.json(result, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        return failed(error)
      }
    },
  }

  const csv: Endpoint = {
    path: '/analytics/views/export.csv',
    method: 'get',
    handler: async ({ url, user, cms, context }) => {
      const c = await reportContext(user, cms, context)
      if (c instanceof Response) return c
      const kind = url.searchParams.get('kind') === 'daily' ? 'daily' : 'summary'
      try {
        const { name, body } = await csvOf(c, reportQuery(url.searchParams), kind)
        return new Response(body, {
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': `attachment; filename="${name}"`,
            'cache-control': 'no-store',
          },
        })
      } catch (error) {
        return failed(error)
      }
    },
  }

  /** The admin's Audience page (ADR-0081). */
  const audienceReport: Endpoint = {
    path: '/analytics/audience/report.json',
    method: 'get',
    handler: async ({ url, user, cms, context }) => {
      const c = await reportContext(user, cms, context)
      if (c instanceof Response) return c
      try {
        const result = await audienceReportOf(
          { ...c, ipUnknown: counter.ipUnknown(), pages: pagesOn(options) },
          audienceQuery(url.searchParams),
        )
        return Response.json(result, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        return failed(error)
      }
    },
  }
  const audienceExport: Endpoint = {
    path: '/analytics/audience/export.csv',
    method: 'get',
    handler: async ({ url, user, cms, context }) => {
      const c = await reportContext(user, cms, context)
      if (c instanceof Response) return c
      try {
        const { name, body } = await audienceCsv(
          { ...c, pages: pagesOn(options) },
          audienceQuery(url.searchParams),
        )
        return new Response(body, {
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': `attachment; filename="${name}"`,
            'cache-control': 'no-store',
          },
        })
      } catch (error) {
        return failed(error)
      }
    },
  }

  return [
    beacon,
    time,
    numbers,
    stats,
    report,
    csv,
    ...(audienceOn(options) ? [audienceReport, audienceExport] : []),
  ]
}

/** `1234` → `1.2K` (or `1.2 พัน` in Thai): for a page that shows a document's views. */
export function formatViews(n: number, locale = 'en'): string {
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}
