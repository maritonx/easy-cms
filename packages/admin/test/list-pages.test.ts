import { describe, expect, it } from 'vitest'
import {
  fetchPageInParts,
  knownPages,
  PageCursors,
  type PagePart,
  pageLinks,
  pageParts,
  REST_LIMIT,
} from '../app/src/lib/list-pages'

describe('list pages (#279)', () => {
  it('counts the pages a total spans', () => {
    expect(knownPages(null, 20)).toBeNull()
    expect(knownPages({ total: 0, more: false }, 20)).toBe(1)
    expect(knownPages({ total: 41, more: false }, 20)).toBe(3)
    expect(knownPages({ total: 10_000, more: true }, 50)).toBe(200)
  })

  it('links the first, the neighbours and the last page', () => {
    expect(pageLinks(1, 1, false)).toEqual([1])
    expect(pageLinks(1, 3, true)).toEqual([1, 2, 3])
    expect(pageLinks(5, 10, true)).toEqual([1, 'gap', 4, 5, 6, 'gap', 10])
    expect(pageLinks(10, 10, false)).toEqual([1, 'gap', 9, 10])
  })

  it('leaves the last page out while it is unknown, and goes past the counted pages', () => {
    expect(pageLinks(1, null, true)).toEqual([1, 2])
    expect(pageLinks(4, null, true)).toEqual([1, 'gap', 3, 4, 5])
    expect(pageLinks(4, null, false)).toEqual([1, 'gap', 3, 4])
    // Deeper than 10,000 counted: the current page and the next.
    expect(pageLinks(600, null, true)).toEqual([1, 'gap', 599, 600, 601])
  })

  it('keeps the cursors of one query', () => {
    const cursors = new PageCursors()
    cursors.use('a')
    expect(cursors.get(1)).toBe('')
    cursors.set(1, 'c2')
    cursors.set(2, null)
    expect(cursors.get(2)).toBe('c2')
    expect(cursors.get(3)).toBeUndefined()
    cursors.use('a')
    expect(cursors.get(2)).toBe('c2')
    cursors.use('b')
    expect(cursors.get(2)).toBeUndefined()
    cursors.disable()
    expect(cursors.get(1)).toBeUndefined()
  })
})

describe('a page over the REST limit, in parts', () => {
  /** A list of `count` documents as REST reads it: by number or after a cursor, at most 100. */
  function server(count: number) {
    const parts: PagePart[] = []
    const fetchPart = async (part: PagePart) => {
      parts.push(part)
      if (part.limit > REST_LIMIT)
        throw new Error(`limit must be an integer from 1 to ${REST_LIMIT}`)
      const from = 'cursor' in part ? Number(part.cursor || 0) : (part.page - 1) * part.limit
      const docs = Array.from(
        { length: Math.max(0, Math.min(part.limit, count - from)) },
        (_, i) => ({
          id: from + i,
        }),
      )
      const end = from + docs.length
      return {
        docs,
        hasNextPage: end < count,
        hasPrevPage: from > 0,
        nextCursor: end < count ? String(end) : null,
      }
    }
    return { parts, fetchPart }
  }

  it('reads a page of up to 100 in one request, as before', async () => {
    const { parts, fetchPart } = server(500)
    const page = await fetchPageInParts(48, 2, undefined, fetchPart)
    expect(parts).toEqual([{ limit: 48, page: 2 }])
    expect(page.docs.map((d) => d.id)).toEqual(Array.from({ length: 48 }, (_, i) => 48 + i))
  })

  it('reads a layout of 200 in requests of 100 (it used to be refused and show nothing)', async () => {
    const { parts, fetchPart } = server(450)
    const first = await fetchPageInParts(200, 1, '', fetchPart)
    expect(parts).toEqual([
      { limit: 100, cursor: '' },
      { limit: 100, cursor: '100' },
    ])
    expect(first.docs.map((d) => d.id)).toEqual(Array.from({ length: 200 }, (_, i) => i))
    expect(first).toMatchObject({ hasNextPage: true, hasPrevPage: false, nextCursor: '200' })

    // Page 3, after page 2's cursor.
    parts.length = 0
    const last = await fetchPageInParts(200, 3, '400', fetchPart)
    expect(parts).toEqual([{ limit: 100, cursor: '400' }])
    expect(last.docs.map((d) => d.id)).toEqual(Array.from({ length: 50 }, (_, i) => 400 + i))
    expect(last).toMatchObject({ hasNextPage: false, nextCursor: null })
  })

  it('reads any page by number in parts that start at a whole page of their size', async () => {
    for (const limit of [101, 150, 200, 250, 333, 997, 1000])
      for (const page of [1, 2, 3, 7]) {
        const parts = pageParts(limit, page)
        let at = (page - 1) * limit
        for (const part of parts) {
          expect(part.limit).toBeLessThanOrEqual(REST_LIMIT)
          expect((part.page - 1) * part.limit).toBe(at)
          at += part.limit
        }
        expect(at).toBe(page * limit)
      }
    expect(pageParts(200, 2)).toEqual([
      { limit: 100, page: 3 },
      { limit: 100, page: 4 },
    ])
    expect(pageParts(150, 2)).toEqual([
      { limit: 75, page: 3 },
      { limit: 75, page: 4 },
    ])

    const { fetchPart } = server(1000)
    const page = await fetchPageInParts(150, 2, undefined, fetchPart)
    expect(page.docs.map((d) => d.id)).toEqual(Array.from({ length: 150 }, (_, i) => 150 + i))
    expect(page.hasNextPage).toBe(true)
  })

  it('stops when the documents run out', async () => {
    const { parts, fetchPart } = server(120)
    const page = await fetchPageInParts(1000, 1, undefined, fetchPart)
    expect(parts).toHaveLength(2)
    expect(page.docs).toHaveLength(120)
    expect(page.hasNextPage).toBe(false)
  })
})
