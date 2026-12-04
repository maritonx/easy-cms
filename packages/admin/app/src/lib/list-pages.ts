// Pages of a large list (#279): the page size, the page links, and the cursors behind Next.

export const PAGE_SIZES = [20, 50, 100] as const
const SIZE_KEY = 'easy-cms-page-size'

/** The page size chosen in this browser (20 until one is). */
export function storedPageSize(): number {
  try {
    const n = Number(localStorage.getItem(SIZE_KEY))
    return (PAGE_SIZES as readonly number[]).includes(n) ? n : PAGE_SIZES[0]
  } catch {
    return PAGE_SIZES[0]
  }
}

export function storePageSize(size: number) {
  try {
    localStorage.setItem(SIZE_KEY, String(size))
  } catch {
    // private mode: for this page only
  }
}

export type Density = 'comfortable' | 'compact'
const DENSITY_KEY = 'easy-cms-density'

/** How tall list rows are in this browser (#281): comfortable until compact is chosen. */
export function storedDensity(): Density {
  try {
    return localStorage.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'comfortable'
  } catch {
    return 'comfortable'
  }
}

export function storeDensity(density: Density) {
  try {
    localStorage.setItem(DENSITY_KEY, density)
  } catch {
    // private mode: for this page only
  }
}

/** A list's total from `/admin/ui/total`: exact up to 10,000, then `more`. */
export interface ListTotal {
  total: number
  more: boolean
}

/** The pages a total spans: `null` until it is known. Past 10,000, as many as are counted. */
export function knownPages(total: ListTotal | null, size: number): number | null {
  return total ? Math.max(1, Math.ceil(total.total / size)) : null
}

/**
 * The page links: the first, the current with one either side, and the last when it is known
 * (`last` null: the total is still loading, or there are more than were counted). `'gap'` marks
 * pages left out.
 */
export function pageLinks(
  current: number,
  last: number | null,
  hasNext: boolean,
): (number | 'gap')[] {
  const end = last ?? (hasNext ? current + 1 : current)
  const shown = new Set<number>([1, current])
  if (current > 1) shown.add(current - 1)
  if (current < end) shown.add(current + 1)
  if (last !== null) shown.add(last)
  const pages = [...shown]
    .filter((n) => n >= 1 && n <= Math.max(end, current))
    .sort((a, b) => a - b)
  const links: (number | 'gap')[] = []
  for (const n of pages) {
    const previous = links.at(-1)
    if (typeof previous === 'number' && n - previous > 1) links.push('gap')
    links.push(n)
  }
  return links
}

/**
 * Where each page of one query starts, by cursor: page 1 from the start, then the `nextCursor` of
 * the page before. Next and Previous go by cursor, which stays fast deep in a large list; a page
 * reached otherwise (a link, "go to page") is read by number.
 */
export class PageCursors {
  private key = ''
  private cursors = new Map<number, string>()

  /** Forgets the cursors when the query (filters, sort, page size) changes. */
  use(key: string) {
    if (key === this.key) return
    this.key = key
    this.cursors = new Map([[1, '']])
  }

  get(page: number): string | undefined {
    return this.cursors.get(page)
  }

  /** The cursor of the page after `page`. */
  set(page: number, next: string | null) {
    if (next) this.cursors.set(page + 1, next)
  }

  /** This query can't go by cursor (the server refused one): pages by number only. */
  disable() {
    this.cursors = new Map()
  }
}

/** The most documents one REST list request returns (`MAX_REST_LIMIT` in core). */
export const REST_LIMIT = 100

/** One request of a page loaded in parts: by number, or after a cursor. */
export type PagePart = { limit: number; page: number } | { limit: number; cursor: string }

/** What a REST list request returns that `fetchPageInParts` reads. */
export interface PartPage<T> {
  docs: T[]
  hasNextPage: boolean
  nextCursor?: string | null
}

/**
 * The requests that read page `page` of `limit` documents by number, none over `REST_LIMIT`: each
 * part starts where the one before ended, at a whole page of its own size.
 */
export function pageParts(limit: number, page: number): { limit: number; page: number }[] {
  const end = page * limit
  const parts: { limit: number; page: number }[] = []
  for (let at = (page - 1) * limit; at < end; ) {
    let size = Math.min(REST_LIMIT, end - at)
    while (at % size !== 0) size--
    parts.push({ limit: size, page: at / size + 1 })
    at += size
  }
  return parts
}

/**
 * A page of `limit` documents, read in requests of at most `REST_LIMIT` (a layout's `limit` goes up
 * to 1000): after `cursor` by following each part's `nextCursor`, else by number (`pageParts`). It
 * stops early when the documents run out. The page has the first part's fields, all the documents,
 * and the last part's `hasNextPage` and `nextCursor`.
 */
export async function fetchPageInParts<T, P extends PartPage<T>>(
  limit: number,
  page: number,
  cursor: string | undefined,
  fetchPart: (part: PagePart) => Promise<P>,
): Promise<P> {
  if (limit <= REST_LIMIT)
    return fetchPart(cursor === undefined ? { limit, page } : { limit, cursor })
  const found: P[] = []
  if (cursor === undefined) {
    for (const part of pageParts(limit, page)) {
      const got = await fetchPart(part)
      found.push(got)
      if (got.docs.length < part.limit || !got.hasNextPage) break
    }
  } else {
    let after: string | null | undefined = cursor
    for (let left = limit; left > 0 && typeof after === 'string'; ) {
      const size = Math.min(REST_LIMIT, left)
      const got = await fetchPart({ limit: size, cursor: after })
      found.push(got)
      left -= got.docs.length
      if (got.docs.length < size || !got.hasNextPage) break
      after = got.nextCursor
    }
  }
  const first = found[0] as P
  const last = found.at(-1) as P
  return {
    ...first,
    docs: found.flatMap((part) => part.docs),
    hasNextPage: last.hasNextPage,
    nextCursor: last.nextCursor,
  }
}
