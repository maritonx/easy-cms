// `easy-cms analytics:import`: daily views counted before Easy CMS counted them (by Umami,
// Plausible, GA…), from a CSV, into the same rows the beacon adds to. The CSV names documents by
// id or slug, so it can be made without the database; the plugin owns how its rows look.
import type { CliCommand, Config, EasyCMS } from '@easy-cms/core'
import { ALL, dayOf, syncTotals, timeZoneOf, VIEWS, type ViewsOptions } from './views.js'

type Row = Record<string, unknown> & { id: string | number }

/** One line of the CSV, checked: what it sets. */
export interface ImportLine {
  /** 1-based, the header being line 1. */
  readonly line: number
  readonly collection: string
  /** The document's id, or `null` with `slug`. */
  readonly doc: string | null
  readonly slug: string | null
  readonly locale: string
  readonly day: string
  readonly views: number
  readonly uniques: number
}

export class ImportError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join('\n'))
  }
}

/** RFC 4180 fields: commas, quotes ("" inside quotes), CRLF or LF; a leading BOM is dropped. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const source = text.replace(/^﻿/, '')
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''))
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (day: string) =>
  DAY.test(day) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day
const COUNT = /^\d{1,9}$/

/**
 * The CSV's lines, checked against the plugin's options: a header naming `collection`, `doc` or
 * `slug`, `day` and `views`, and optionally `locale` and `uniques`. Every problem is reported at
 * once, with its line; with one, nothing is imported.
 */
export function readImport(
  text: string,
  options: ViewsOptions,
  locales: readonly string[],
  today: string,
): ImportLine[] {
  const [header, ...body] = parseCsv(text)
  if (!header) throw new ImportError(['The CSV is empty'])
  const names = header.map((h) => h.trim().toLowerCase())
  const at = (name: string) => names.indexOf(name)
  const missing = ['collection', 'day', 'views'].filter((n) => at(n) < 0)
  if (at('doc') < 0 && at('slug') < 0) missing.push('doc or slug')
  if (missing.length > 0) throw new ImportError([`The header has no ${missing.join(', ')}`])

  const problems: string[] = []
  const lines: ImportLine[] = []
  const seen = new Map<string, number>()
  for (const [i, cells] of body.entries()) {
    const line = i + 2
    const cell = (name: string) => (at(name) < 0 ? '' : (cells[at(name)] ?? '').trim())
    const wrong = (what: string) => {
      problems.push(`Line ${line}: ${what}`)
    }
    const collection = cell('collection')
    const doc = cell('doc') || null
    const slug = doc ? null : cell('slug') || null
    const locale = cell('locale')
    const day = cell('day')
    const views = cell('views')
    const uniques = cell('uniques')
    if (!options.collections.includes(collection)) {
      wrong(`"${collection}" isn't counted (views.collections: ${options.collections.join(', ')})`)
      continue
    }
    if (!doc && !slug) {
      wrong('no doc or slug')
      continue
    }
    if (locale && !locales.includes(locale)) {
      wrong(
        `locale "${locale}" isn't one of the site's (${locales.join(', ') || 'none: leave it empty'})`,
      )
      continue
    }
    if (!isDay(day)) {
      wrong(`day "${day}" isn't a date (YYYY-MM-DD)`)
      continue
    }
    if (day > today) {
      wrong(`day ${day} is after today (${today})`)
      continue
    }
    if (!COUNT.test(views)) {
      wrong(`views "${views}" isn't a whole number`)
      continue
    }
    if (uniques && !COUNT.test(uniques)) {
      wrong(`uniques "${uniques}" isn't a whole number`)
      continue
    }
    if (Number(uniques || 0) > Number(views)) {
      wrong(`more uniques (${uniques}) than views (${views})`)
      continue
    }
    const key = `${collection}:${doc ?? `slug=${slug}`}:${locale}:${day}`
    const before = seen.get(key)
    if (before) {
      wrong(`the same document and day as line ${before}`)
      continue
    }
    seen.set(key, line)
    lines.push({
      line,
      collection,
      doc,
      slug,
      locale,
      day,
      views: Number(views),
      uniques: Number(uniques || 0),
    })
  }
  if (lines.length === 0 && problems.length === 0) problems.push('The CSV has no lines to import')
  if (problems.length > 0) throw new ImportError(problems)
  return lines
}

/** What importing a line did, or would do. */
export interface ImportResult {
  readonly line: ImportLine
  readonly doc: string
  /** `new`: no row yet; `update`: a row with other numbers is replaced (`overwrite`); `same`:
   * nothing to do; `skip`: the day has views already, kept (no `overwrite`). */
  readonly action: 'new' | 'update' | 'same' | 'skip'
  readonly before: { readonly views: number; readonly uniques: number }
}

async function findRow(cms: EasyCMS, key: string): Promise<Row | undefined> {
  const { docs } = await cms.db.find({
    collection: VIEWS,
    where: { key: { equals: key } },
    sort: ['id'],
    limit: 1,
    page: 1,
  })
  return docs[0] as Row | undefined
}

/**
 * Sets each line's day to its numbers, and adds the difference to the document's all-time row,
 * so the totals stay the sum of the days. A day that already has other numbers (counted by Easy
 * CMS, or imported before) is kept unless `overwrite`. Running the same CSV again changes
 * nothing. With `dryRun`, only works out what it would do. Reading time is left as it is.
 */
export async function importViews(
  cms: EasyCMS,
  lines: readonly ImportLine[],
  { overwrite = false, dryRun = false }: { overwrite?: boolean; dryRun?: boolean } = {},
): Promise<ImportResult[]> {
  // Slugs to ids, and ids checked, once each.
  const docs = new Map<string, string | null>()
  const problems: string[] = []
  for (const line of lines) {
    const ref = `${line.collection}:${line.doc ?? `slug=${line.slug}`}:${line.locale}`
    if (!docs.has(ref)) {
      const found = line.doc
        ? await cms
            .findById(line.collection as never, line.doc, { depth: 0 } as never)
            .catch(() => null)
        : ((
            (
              await cms.find(
                line.collection as never,
                {
                  where: { slug: { equals: line.slug } },
                  limit: 2,
                  depth: 0,
                  ...(line.locale ? { locale: line.locale } : {}),
                } as never,
              )
            ).docs as Row[]
          ).at(0) ?? null)
      docs.set(ref, found ? String((found as Row).id) : null)
    }
    if (docs.get(ref) === null)
      problems.push(
        `Line ${line.line}: no ${line.collection} ${line.doc ? `with id ${line.doc}` : `with slug "${line.slug}"`}`,
      )
  }
  if (problems.length > 0) throw new ImportError(problems)

  const results: ImportResult[] = []
  const at = new Date().toISOString()
  for (const line of lines) {
    const doc = docs.get(
      `${line.collection}:${line.doc ?? `slug=${line.slug}`}:${line.locale}`,
    ) as string
    const prefix = `${line.collection}:${doc}:${line.locale}`
    const row = await findRow(cms, `${prefix}:${line.day}`)
    const before = { views: Number(row?.views ?? 0), uniques: Number(row?.uniques ?? 0) }
    const same = before.views === line.views && before.uniques === line.uniques
    const counted = before.views > 0 || before.uniques > 0
    const action: ImportResult['action'] = !row
      ? 'new'
      : same
        ? 'same'
        : counted && !overwrite
          ? 'skip'
          : 'update'
    results.push({ line, doc, action, before })
    if (dryRun || action === 'same' || action === 'skip') continue

    const numbers = { views: line.views, uniques: line.uniques }
    if (row) {
      const { id, ...data } = row
      await cms.db.update({ collection: VIEWS, id, data: { ...data, ...numbers, updatedAt: at } })
    } else {
      await cms.db.create({
        collection: VIEWS,
        data: {
          key: `${prefix}:${line.day}`,
          collection: line.collection,
          doc,
          locale: line.locale,
          day: line.day,
          ...numbers,
          createdAt: at,
          updatedAt: at,
        },
      })
    }
    const all =
      (await findRow(cms, `${prefix}:${ALL}`)) ??
      ((await cms.db.create({
        collection: VIEWS,
        data: {
          key: `${prefix}:${ALL}`,
          collection: line.collection,
          doc,
          locale: line.locale,
          day: ALL,
          views: 0,
          uniques: 0,
          createdAt: at,
          updatedAt: at,
        },
      })) as Row)
    for (const field of ['views', 'uniques'] as const) {
      const by = numbers[field] - before[field]
      if (by !== 0) await cms.db.increment({ collection: VIEWS, id: all.id, field, by })
    }
  }
  if (!dryRun) await syncTotals(cms, [...new Set(lines.map((l) => l.collection))])
  return results
}

async function readInput(file: string | undefined): Promise<string> {
  if (file && file !== '-') {
    const { readFile } = await import('node:fs/promises')
    return readFile(file, 'utf8')
  }
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

const HELP = `Usage: easy-cms analytics:import [file.csv] [--dry-run] [--overwrite]

Adds daily views counted before Easy CMS counted them (by Umami, Plausible, GA…). Reads the CSV
file, or the standard input without one:

  collection,slug,locale,day,views,uniques
  posts,hello-world,,2026-11-02,41,35

  collection  one of views.collections
  doc | slug  the document's id, or its slug
  locale      the site's locale; empty on a site without locales
  day         YYYY-MM-DD, in views.timeZone
  views       views that day
  uniques     visitors that day (optional, at most views)

Each line sets its day; the document's total follows. A day that has other numbers already
(counted by Easy CMS, or imported before) is kept and reported, unless --overwrite. Running the
same file again changes nothing. --dry-run shows what would change and writes nothing.
`

/** The `analytics:import` command, for a site that counts views. */
export function importCommand(config: Config, options: ViewsOptions): CliCommand {
  const locales = config.localization
    ? config.localization.locales.map((l) =>
        typeof l === 'string' ? l : (l as { code: string }).code,
      )
    : []
  return {
    name: 'analytics:import',
    description: 'Import daily views counted before Easy CMS counted them, from a CSV',
    help: HELP,
    run: async ({ cms, args, flags, log }) => {
      const dryRun = flags.dryRun === true
      const overwrite = flags.overwrite === true
      let results: ImportResult[]
      try {
        const today = dayOf(Date.now(), timeZoneOf(options))
        const lines = readImport(await readInput(args[0]), options, locales, today)
        results = await importViews(cms, lines, { dryRun, overwrite })
      } catch (error) {
        if (!(error instanceof ImportError)) throw error
        for (const problem of error.problems) log(problem)
        log('Nothing was imported.')
        return 1
      }
      for (const r of results) {
        if (!dryRun && r.action === 'same') continue
        const name = `${r.line.collection} ${r.line.slug ?? r.doc}${r.line.locale ? ` (${r.line.locale})` : ''}`
        log(
          `${r.line.day}  ${name}  views ${r.before.views} → ${r.line.views}, uniques ${r.before.uniques} → ${r.line.uniques}  ${r.action}`,
        )
      }
      const count = (action: ImportResult['action']) =>
        results.filter((r) => r.action === action).length
      log(
        `${dryRun ? 'Would import' : 'Imported'}: ${count('new')} new, ${count('update')} replaced, ${count('same')} unchanged, ${count('skip')} kept (the day has views already${overwrite ? '' : '; --overwrite replaces them'}).`,
      )
      return 0
    },
  }
}
