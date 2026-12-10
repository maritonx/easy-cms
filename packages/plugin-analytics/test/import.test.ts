import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import {
  type Config,
  createEasyCMS,
  createRestHandler,
  defineConfig,
  type EasyCMS,
  resolveConfig,
  silentLogger,
} from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type ImportError, importViews, parseCsv, readImport } from '../src/import.js'
import { analyticsPlugin } from '../src/index.js'
import { dayOf, VIEWS } from '../src/views.js'

const dirs: string[] = []
const cmses: EasyCMS[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  for (const cms of cmses.splice(0)) await cms.destroy()
  for (const dir of dirs.splice(0))
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch {
      // The OS cleans its temp directory.
    }
})

const OPTIONS = { collections: ['posts'] }
const TODAY = '2026-12-10'

async function setup(extra: Partial<Config> = {}) {
  const config = defineConfig({
    secret: 'x'.repeat(32),
    db: sqlite({ url: 'file:./cms.db' }),
    collections: [
      {
        slug: 'posts',
        useAsTitle: 'title',
        access: { read: () => true },
        fields: [
          { name: 'title', type: 'text' },
          { name: 'slug', type: 'text' },
        ],
      },
    ],
    plugins: [analyticsPlugin({ views: OPTIONS })],
    ...extra,
  } as Config)
  const cwd = mkdtempSync(join(tmpdir(), 'easy-cms-import-'))
  dirs.push(cwd)
  const cms = await createEasyCMS(config, {
    cwd,
    schema: 'push',
    logger: silentLogger,
    scheduler: false,
  })
  cmses.push(cms)
  const handle = createRestHandler(cms, { getClientIp: () => '203.0.113.1' })
  const beacon = (id: string | number) =>
    handle(
      new Request('http://site.test/api/cms/analytics/view', {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          origin: 'http://site.test',
          'user-agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15',
        },
        body: JSON.stringify({ c: 'posts', id }),
      }),
    )
  const post = async (title: string, slug: string) =>
    (await cms.create('posts' as never, { title, slug } as never)) as { id: string | number }
  const viewsOf = async (id: string | number) =>
    ((await cms.findById('posts' as never, id)) as Record<string, unknown>).views
  const rows = async () =>
    (await cms.db.find({ collection: VIEWS, sort: ['key'], limit: 0, page: 1 })).docs.map(
      (r) => `${r.key} ${r.views}/${r.uniques}`,
    )
  const command = cms.config.cliCommands.find((c) => c.name === 'analytics:import')
  const run = async (args: string[], flags: Record<string, boolean> = {}) => {
    const log: string[] = []
    const code = await command?.run({ cms, args, flags, log: (line) => log.push(line) })
    return { code, log }
  }
  return { cms, beacon, post, viewsOf, rows, run, cwd }
}

const read = (csv: string) => readImport(csv, OPTIONS, [], TODAY)

describe('analytics:import', () => {
  it('reads CSV: quotes, commas and quotes in quotes, CRLF, a BOM and blank lines', () => {
    expect(parseCsv('﻿a,"b,c","d ""e"""\r\n\r\n1,2,3\n')).toEqual([
      ['a', 'b,c', 'd "e"'],
      ['1', '2', '3'],
    ])
  })

  it('checks every line and reports every problem with its line, writing nothing', () => {
    expect(() => read('collection,slug,day\nposts,a,2026-11-01\n')).toThrow(
      'The header has no views',
    )
    let problems: readonly string[] = []
    try {
      read(
        [
          'collection,slug,locale,day,views,uniques',
          'pages,a,,2026-11-01,1,1',
          'posts,,,2026-11-01,1,1',
          'posts,a,th,2026-11-01,1,1',
          'posts,a,,2026-11-31,1,1',
          'posts,a,,2026-12-11,1,1',
          'posts,a,,2026-11-01,1.5,1',
          'posts,a,,2026-11-01,3,4',
          'posts,b,,2026-11-01,3,2',
          'posts,b,,2026-11-01,5,2',
        ].join('\n'),
      )
    } catch (error) {
      problems = (error as ImportError).problems
    }
    expect(problems).toEqual([
      'Line 2: "pages" isn\'t counted (views.collections: posts)',
      'Line 3: no doc or slug',
      'Line 4: locale "th" isn\'t one of the site\'s (none: leave it empty)',
      'Line 5: day "2026-11-31" isn\'t a date (YYYY-MM-DD)',
      'Line 6: day 2026-12-11 is after today (2026-12-10)',
      'Line 7: views "1.5" isn\'t a whole number',
      'Line 8: more uniques (4) than views (3)',
      'Line 10: the same document and day as line 9',
    ])
  })

  it('sets each day by slug or id, with the total and the views field following', async () => {
    const { cms, post, viewsOf, rows } = await setup()
    const a = await post('A', 'post-a')
    const b = await post('B', 'post-b')
    const lines = read(
      [
        'collection,slug,doc,day,views,uniques',
        'posts,post-a,,2026-11-01,10,8',
        'posts,post-a,,2026-11-02,5,5',
        `posts,,${b.id},2026-11-02,7,`,
      ].join('\n'),
    )
    const results = await importViews(cms, lines)
    expect(results.map((r) => r.action)).toEqual(['new', 'new', 'new'])
    expect(await viewsOf(a.id)).toBe(15)
    expect(await viewsOf(b.id)).toBe(7)
    expect(await rows()).toEqual([
      `posts:${a.id}::* 15/13`,
      `posts:${a.id}::2026-11-01 10/8`,
      `posts:${a.id}::2026-11-02 5/5`,
      `posts:${b.id}::* 7/0`,
      `posts:${b.id}::2026-11-02 7/0`,
    ])

    // The same file again changes nothing.
    const again = await importViews(cms, lines)
    expect(again.map((r) => r.action)).toEqual(['same', 'same', 'same'])
    expect(await viewsOf(a.id)).toBe(15)
  })

  it('keeps a day that has views already, unless overwrite; the total stays the sum', async () => {
    const { cms, beacon, post, viewsOf } = await setup()
    const { id } = await post('A', 'post-a')
    await beacon(id)
    const today = dayOf(Date.now())
    const lines = readImport(
      `collection,slug,day,views,uniques\nposts,post-a,2026-11-01,4,4\nposts,post-a,${today},9,9\n`,
      OPTIONS,
      [],
      today,
    )
    const kept = await importViews(cms, lines)
    expect(kept.map((r) => r.action)).toEqual(['new', 'skip'])
    expect(kept[1]?.before).toEqual({ views: 1, uniques: 1 })
    expect(await viewsOf(id)).toBe(5)

    const replaced = await importViews(cms, lines, { overwrite: true })
    expect(replaced.map((r) => r.action)).toEqual(['same', 'update'])
    expect(await viewsOf(id)).toBe(13)
  })

  it('writes nothing on a dry run, nor when a document is not found', async () => {
    const { cms, post, viewsOf, rows } = await setup()
    const { id } = await post('A', 'post-a')
    const dry = await importViews(
      cms,
      read('collection,slug,day,views\nposts,post-a,2026-11-01,4\n'),
      {
        dryRun: true,
      },
    )
    expect(dry.map((r) => r.action)).toEqual(['new'])
    expect(await rows()).toEqual([])

    await expect(
      importViews(
        cms,
        read('collection,slug,day,views\nposts,post-a,2026-11-01,4\nposts,gone,2026-11-01,2\n'),
      ),
    ).rejects.toThrow('Line 3: no posts with slug "gone"')
    expect(await rows()).toEqual([])
    expect(await viewsOf(id)).toBe(0)
  })

  it('runs as `easy-cms analytics:import file.csv`, and fails on a problem', async () => {
    const { post, viewsOf, run, cwd } = await setup()
    const { id } = await post('A', 'post-a')
    const file = join(cwd, 'views.csv')
    writeFileSync(file, 'collection,slug,day,views,uniques\nposts,post-a,2026-11-01,4,3\n')

    const dry = await run([file], { dryRun: true })
    expect(dry.code).toBe(0)
    expect(dry.log).toEqual([
      '2026-11-01  posts post-a  views 0 → 4, uniques 0 → 3  new',
      'Would import: 1 new, 0 replaced, 0 unchanged, 0 kept (the day has views already; --overwrite replaces them).',
    ])
    expect(await viewsOf(id)).toBe(0)

    expect((await run([file])).code).toBe(0)
    expect(await viewsOf(id)).toBe(4)

    writeFileSync(file, 'collection,slug,day,views\nposts,post-a,someday,4\n')
    const bad = await run([file])
    expect(bad.code).toBe(1)
    expect(bad.log).toEqual([
      'Line 2: day "someday" isn\'t a date (YYYY-MM-DD)',
      'Nothing was imported.',
    ])
  })

  it('reads the standard input without a file, as in `docker compose exec -T … < views.csv`', async () => {
    const { post, viewsOf, run } = await setup()
    const { id } = await post('A', 'post-a')
    vi.spyOn(process, 'stdin', 'get').mockReturnValue(
      Readable.from([
        Buffer.from('collection,slug,day,views\nposts,post-a,2026-11-01,6\n'),
      ]) as never,
    )
    expect((await run([])).code).toBe(0)
    expect(await viewsOf(id)).toBe(6)
  })

  it('is there only with views', async () => {
    const config = defineConfig({
      secret: 'x'.repeat(32),
      db: sqlite({ url: 'file:./cms.db' }),
      collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
      plugins: [analyticsPlugin({})],
    } as Config)
    const names = async (on: boolean) =>
      (
        await resolveConfig({ ...config, plugins: [analyticsPlugin(on ? { views: OPTIONS } : {})] })
      ).cliCommands.map((c) => c.name)
    expect(await names(false)).not.toContain('analytics:import')
    expect(await names(true)).toContain('analytics:import')
  })
})
