import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type Config,
  createEasyCMS,
  createRestHandler,
  defineConfig,
  type EasyCMS,
  silentLogger,
} from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { Window } from 'happy-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AUDIENCE, audienceSums, PAGES } from '../src/audience.js'
import type { AudienceReport } from '../src/audience-report.js'
import { analyticsPlugin, analyticsScript, DEFAULT_TEXTS, formatViews } from '../src/index.js'
import { scanSums, sqlSums } from '../src/report.js'
import {
  dayOf,
  daysUpTo,
  REPEAT,
  SALTS,
  syncTotals,
  VIEWS,
  VISITORS,
  viewsJob,
} from '../src/views.js'

const dirs: string[] = []
const cmses: EasyCMS[] = []
afterEach(async () => {
  vi.useRealTimers()
  for (const cms of cmses.splice(0)) await cms.destroy()
  for (const dir of dirs.splice(0))
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch {
      // The OS cleans its temp directory.
    }
})

const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15'

async function setup(
  views: NonNullable<Parameters<typeof analyticsPlugin>[0]>['views'] = { collections: ['posts'] },
  extra: Partial<Config> = {},
) {
  const config = defineConfig({
    secret: 'x'.repeat(32),
    db: sqlite({ url: 'file:./cms.db' }),
    collections: [
      {
        slug: 'posts',
        useAsTitle: 'title',
        drafts: true,
        versions: true,
        // Visitors read what is published.
        access: { read: () => true },
        fields: [{ name: 'title', type: 'text' }],
      },
    ],
    plugins: [analyticsPlugin({ views })],
    ...extra,
  } as Config)
  const cwd = mkdtempSync(join(tmpdir(), 'easy-cms-views-'))
  dirs.push(cwd)
  const cms = await createEasyCMS(config, {
    cwd,
    schema: 'push',
    logger: silentLogger,
    scheduler: false,
  })
  cmses.push(cms)
  const handle = createRestHandler(cms, {
    getClientIp: (request) => request.headers.get('x-test-ip') ?? undefined,
  })
  const beacon = (
    body: unknown,
    {
      ip = '203.0.113.1',
      ua = BROWSER,
      path = '/analytics/view',
      headers = {},
    }: {
      ip?: string | null
      ua?: string | null
      path?: string
      headers?: Record<string, string>
    } = {},
  ) =>
    handle(
      new Request(`http://site.test/api/cms${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          origin: 'http://site.test',
          ...(ip ? { 'x-test-ip': ip } : {}),
          ...(ua ? { 'user-agent': ua } : {}),
          ...headers,
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    )
  const get = (path: string, headers: Record<string, string> = {}) =>
    handle(new Request(`http://site.test/api/cms${path}`, { headers }))
  const post = async (title: string, status: 'published' | 'draft' = 'published') =>
    (await cms.create('posts' as never, { title, status } as never)) as { id: string | number }
  const totals = async (ids: (string | number)[]) =>
    (
      (await (await get(`/analytics/views?collection=posts&ids=${ids.join(',')}`)).json()) as {
        views: Record<string, number | null>
      }
    ).views
  const loginAs = async (role = 'admin') => {
    const email = `${role}@site.test`
    await cms.create('users' as never, { email, password: 'password123', role } as never)
    const session = await cms.auth.login({ email, password: 'password123' })
    return { authorization: `Bearer ${session.token}` }
  }
  /** A reading time beacon. */
  const time = (body: unknown, options: { ip?: string | null; ua?: string | null } = {}) =>
    beacon(body, { ...options, path: '/analytics/time' })
  return { cms, beacon, time, get, post, totals, loginAs }
}

describe('views', () => {
  it('counts a view once per visitor and half hour, and a visitor once a day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T08:00:00Z'))
    const { beacon, post, totals } = await setup()
    const { id } = await post('Hello')

    expect((await beacon({ c: 'posts', id: String(id) })).status).toBe(204)
    expect(await totals([id])).toEqual({ [String(id)]: 1 })
    // A reload, or the same page opened again a little later: still one.
    await beacon({ c: 'posts', id })
    vi.setSystemTime(new Date('2026-12-10T08:20:00Z'))
    await beacon({ c: 'posts', id })
    expect(await totals([id])).toEqual({ [String(id)]: 1 })
    // Half an hour on: a second view, of the same visitor.
    vi.setSystemTime(new Date(Date.parse('2026-12-10T08:00:00Z') + REPEAT + 1000))
    await beacon({ c: 'posts', id })
    // Someone else.
    await beacon({ c: 'posts', id }, { ip: '198.51.100.7' })
    expect(await totals([id])).toEqual({ [String(id)]: 3 })
  })

  it('keeps no IP address or user agent', async () => {
    const { cms, beacon, post } = await setup()
    const { id } = await post('Hello')
    await beacon({ c: 'posts', id })
    const rows = await cms.db.find({ collection: VISITORS, sort: ['id'], limit: 10, page: 1 })
    // The visitor of the document, and the reader of the collection (ADR-0081).
    expect(rows.docs).toHaveLength(2)
    const stored = JSON.stringify(rows.docs)
    expect(stored).not.toContain('203.0.113.1')
    expect(stored).not.toContain('Safari')
  })

  it('ignores bots, unknown collections, bad IDs, drafts and missing documents', async () => {
    const { beacon, post, totals } = await setup({ collections: ['posts'] }, {
      collections: [
        {
          slug: 'posts',
          drafts: true,
          access: { read: () => true },
          fields: [{ name: 'title', type: 'text' }],
        },
        { slug: 'pages', fields: [{ name: 'title', type: 'text' }] },
      ],
    } as Partial<Config>)
    const { id } = await post('Hello')
    const draft = await post('Secret', 'draft')
    await beacon({ c: 'posts', id }, { ua: 'Googlebot/2.1 (+http://www.google.com/bot.html)' })
    await beacon({ c: 'posts', id }, { ua: null })
    await beacon({ c: 'pages', id })
    await beacon({ c: 'posts', id: '../../etc' })
    await beacon({ c: 'posts', id: draft.id })
    await beacon({ c: 'posts', id: '999999' })
    expect((await beacon('not json')).status).toBe(204)
    expect(await totals([id, draft.id])).toEqual({ [String(id)]: 0 })
  })

  it('counts views without an IP address, but no visitors', async () => {
    const { cms, beacon, post, totals } = await setup()
    const { id } = await post('Hello')
    await beacon({ c: 'posts', id }, { ip: null })
    await beacon({ c: 'posts', id }, { ip: null })
    expect(await totals([id])).toEqual({ [String(id)]: 2 })
    const rows = await cms.db.find({ collection: VISITORS, sort: ['id'], limit: 10, page: 1 })
    expect(rows.docs).toHaveLength(0)
  })

  it('limits views per IP address', async () => {
    // The count starts again every minute, on the clock.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T08:00:59Z'))
    const { beacon, post, totals } = await setup({
      collections: ['posts'],
      rateLimit: { max: 3, window: 60 },
    })
    const docs = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((t) => post(t)))
    for (const doc of docs) await beacon({ c: 'posts', id: doc.id })
    const counted = async () =>
      Object.values(await totals(docs.map((d) => d.id))).reduce((a, b) => (a ?? 0) + (b ?? 0), 0)
    expect(await counted()).toBe(3)
    vi.setSystemTime(new Date('2026-12-10T08:01:00Z'))
    await beacon({ c: 'posts', id: docs[4]?.id })
    expect(await counted()).toBe(4)
  })

  it('answers the public numbers: at most 100, readable ones, and hides small ones', async () => {
    const { beacon, get, post, totals } = await setup({ collections: ['posts'], publicMin: 2 })
    const one = await post('One')
    const two = await post('Two')
    await beacon({ c: 'posts', id: one.id })
    await beacon({ c: 'posts', id: two.id })
    await beacon({ c: 'posts', id: two.id }, { ip: '198.51.100.7' })
    expect(await totals([one.id, two.id])).toEqual({ [String(one.id)]: null, [String(two.id)]: 2 })
    const response = await get(`/analytics/views?collection=posts&ids=${one.id}`)
    expect(response.headers.get('cache-control')).toBe('public, max-age=60')
    expect((await get('/analytics/views?collection=pages&ids=1')).status).toBe(404)
    expect((await get('/analytics/views?collection=posts&ids=')).status).toBe(400)
    const many = Array.from({ length: 101 }, (_, i) => i + 1).join(',')
    expect((await get(`/analytics/views?collection=posts&ids=${many}`)).status).toBe(400)
  })

  it('keeps a count per locale, and the total of every locale', async () => {
    const { cms, beacon, post, totals, get, loginAs } = await setup({ collections: ['posts'] }, {
      localization: { locales: ['en', 'th'], defaultLocale: 'en' },
    } as Partial<Config>)
    const { id } = await post('Hello')
    await beacon({ c: 'posts', id, l: 'en' })
    await beacon({ c: 'posts', id, l: 'th' })
    // Not a locale of the site: counted without one.
    await beacon({ c: 'posts', id, l: 'xx' }, { ip: '198.51.100.7' })
    expect(await totals([id])).toEqual({ [String(id)]: 3 })
    const auth = await loginAs()
    const stats = (await (
      await get(`/analytics/views/stats.json?collection=posts&id=${id}`, auth)
    ).json()) as { total: number; locales: Record<string, number>; views: number[] }
    expect(stats.total).toBe(3)
    expect(stats.locales).toEqual({ en: 1, th: 1 })
    expect(stats.views.at(-1)).toBe(3)
    void cms
  })

  it('writes the totals onto the documents, without a version or a new updatedAt', async () => {
    const { cms, beacon, post } = await setup()
    const { id } = await post('Hello')
    const before = (await cms.findById('posts' as never, id)) as Record<string, unknown>
    const versions = (await cms.findVersions('posts' as never, id)).totalDocs
    await beacon({ c: 'posts', id })
    await beacon({ c: 'posts', id }, { ip: '198.51.100.7' })
    await syncTotals(cms, ['posts'])
    const after = (await cms.findById('posts' as never, id)) as Record<string, unknown>
    expect(after.views).toBe(2)
    expect(after.updatedAt).toBe(before.updatedAt)
    expect((await cms.findVersions('posts' as never, id)).totalDocs).toBe(versions)

    // A value brought back (e.g. by a published draft) is put right on the next run.
    await cms.increment('posts' as never, id, 'views', -2)
    await syncTotals(cms, ['posts'])
    expect(((await cms.findById('posts' as never, id)) as Record<string, unknown>).views).toBe(2)
  })

  it('keeps the field out of reach of editors and the API', async () => {
    const { cms, post } = await setup()
    const { id } = await post('Hello')
    await cms.update(
      'posts' as never,
      id,
      { title: 'Hi', views: 500 } as never,
      {
        overrideAccess: false,
        user: { id: 1, email: 'a@site.test', role: 'admin' },
      } as never,
    )
    expect(((await cms.findById('posts' as never, id)) as Record<string, unknown>).views).toBe(0)
  })

  it('drops the hashes and salts of past days', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T23:50:00Z'))
    const { cms, beacon, post } = await setup()
    const { id } = await post('Hello')
    await beacon({ c: 'posts', id })
    const job = viewsJob({ collections: ['posts'] })
    await job.run({ cms, now: new Date('2026-12-10T23:55:00Z') })
    expect(await cms.db.count({ collection: VISITORS })).toBe(2)
    await job.run({ cms, now: new Date('2026-12-11T00:05:00Z') })
    expect(await cms.db.count({ collection: VISITORS })).toBe(0)
    expect(await cms.db.count({ collection: SALTS })).toBe(0)
  })

  it('shows the numbers only to admin users', async () => {
    const { beacon, get, post, loginAs } = await setup()
    const { id } = await post('Hello')
    await beacon({ c: 'posts', id })
    expect((await get('/analytics/views/stats.json')).status).toBe(401)
    const auth = await loginAs()
    const site = (await (await get('/analytics/views/stats.json?days=7', auth)).json()) as {
      days: number
      views: number[]
      uniques: number[]
      top: { id: string; title: string; views: number }[]
      ipUnknown: boolean
    }
    expect(site.days).toBe(7)
    expect(site.views.reduce((a, b) => a + b, 0)).toBe(1)
    expect(site.uniques.reduce((a, b) => a + b, 0)).toBe(1)
    expect(site.top).toEqual([{ collection: 'posts', id: String(id), title: 'Hello', views: 1 }])
    expect(site.ipUnknown).toBe(false)
  })

  it('adds the field, the admin module and the dashboard panel; refuses wrong collections', async () => {
    const { cms } = await setup({ collections: ['posts'], roles: ['admin'] })
    const posts = cms.config.collections.find((c) => c.slug === 'posts')
    expect(posts?.fields.some((f) => 'name' in f && f.name === 'views')).toBe(true)
    expect(cms.config.admin.modules).toContain('@easy-cms/plugin-analytics/admin')
    expect(cms.config.admin.dashboard).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'analytics-views', roles: ['admin'] }),
      ]),
    )
    expect(() =>
      analyticsPlugin({ views: { collections: ['nope'] } })(
        defineConfig({ secret: 'x'.repeat(32), db: sqlite({ url: ':memory:' }) } as Config),
      ),
    ).toThrow(/no collection "nope"/)
    expect(() =>
      analyticsPlugin({ views: { collections: ['posts'] } })(
        defineConfig({
          secret: 'x'.repeat(32),
          db: sqlite({ url: ':memory:' }),
          collections: [{ slug: 'posts', fields: [{ name: 'views', type: 'number' }] }],
        } as Config),
      ),
    ).toThrow(/already has a field "views"/)
  })

  it('turns the script on only with views', async () => {
    const { get } = await setup()
    expect(await (await get('/analytics.js')).text()).toContain('"views":true')
  })

  it('cuts days in views.timeZone: 01:30 in Bangkok is the next day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // 18:30 UTC on the 10th is 01:30 on the 11th in Bangkok.
    vi.setSystemTime(new Date('2026-12-10T18:30:00Z'))
    const { beacon, get, post, loginAs } = await setup({
      collections: ['posts'],
      timeZone: 'Asia/Bangkok',
    })
    const { id } = await post('Hello')
    await beacon({ c: 'posts', id })
    const auth = await loginAs()
    const stats = (await (
      await get(`/analytics/views/stats.json?days=7&collection=posts&id=${id}`, auth)
    ).json()) as { timeZone: string; dates: string[]; views: number[] }
    expect(stats.timeZone).toBe('Asia/Bangkok')
    expect(stats.dates.at(-1)).toBe('2026-12-11')
    expect(stats.views.at(-1)).toBe(1)
  })

  it('changes the salt and drops the hashes at midnight in views.timeZone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T16:50:00Z')) // 23:50 in Bangkok
    const { cms, beacon, post } = await setup({ collections: ['posts'], timeZone: 'Asia/Bangkok' })
    const { id } = await post('Hello')
    await beacon({ c: 'posts', id })
    const job = viewsJob({ collections: ['posts'], timeZone: 'Asia/Bangkok' })
    // 23:55 UTC is already the 11th in Bangkok: yesterday's hash and salt go.
    await job.run({ cms, now: new Date('2026-12-10T16:55:00Z') })
    expect(await cms.db.count({ collection: VISITORS })).toBe(2)
    await job.run({ cms, now: new Date('2026-12-10T17:05:00Z') })
    expect(await cms.db.count({ collection: VISITORS })).toBe(0)
    expect(await cms.db.count({ collection: SALTS })).toBe(0)
  })

  it('refuses a time zone that is not one', () => {
    expect(() =>
      analyticsPlugin({ views: { collections: ['posts'], timeZone: 'Bangkok' } })(
        defineConfig({
          secret: 'x'.repeat(32),
          db: sqlite({ url: ':memory:' }),
          collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
        } as Config),
      ),
    ).toThrow(/views.timeZone "Bangkok"/)
  })

  it('lists calendar days, also across a change to summer time', () => {
    expect(dayOf(Date.parse('2026-12-10T18:30:00Z'))).toBe('2026-12-10')
    expect(dayOf(Date.parse('2026-12-10T18:30:00Z'), 'Asia/Bangkok')).toBe('2026-12-11')
    // Europe/London moves its clocks on 29 March 2026.
    expect(daysUpTo('2026-03-30', 3)).toEqual(['2026-03-28', '2026-03-29', '2026-03-30'])
  })

  it('adds reading time: no more than the time since the last beacon, nor two minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T08:00:00Z'))
    const { time, get, post, loginAs } = await setup()
    const { id } = await post('Hello')
    const draft = await post('Draft', 'draft')
    const auth = await loginAs()
    const stats = async () =>
      (await (await get(`/analytics/views/stats.json?collection=posts&id=${id}`, auth)).json()) as {
        seconds: number
        timed: number
      }

    expect((await time({ c: 'posts', id: String(id), s: 40, f: 1 })).status).toBe(204)
    // Ten seconds on, a beacon can't bring more than ten (and a second for the network).
    vi.setSystemTime(new Date('2026-12-10T08:00:10Z'))
    await time({ c: 'posts', id: String(id), s: 100 })
    // Much later: at most two minutes a beacon.
    vi.setSystemTime(new Date('2026-12-10T08:30:00Z'))
    await time({ c: 'posts', id: String(id), s: 900 })
    // Another reader's first beacon.
    await time({ c: 'posts', id, s: 7, f: 1 }, { ip: '198.51.100.7' })
    expect(await stats()).toMatchObject({ seconds: 40 + 11 + 120 + 7, timed: 2 })

    // Not counted: bots, nothing or a fraction of a second, drafts, other collections.
    await time({ c: 'posts', id, s: 30, f: 1 }, { ua: 'Googlebot/2.1', ip: '192.0.2.9' })
    await time({ c: 'posts', id, s: 0.5, f: 1 }, { ip: '192.0.2.10' })
    await time({ c: 'posts', id, s: '30', f: 1 }, { ip: '192.0.2.11' })
    await time({ c: 'posts', id: draft.id, s: 30, f: 1 }, { ip: '192.0.2.12' })
    await time({ c: 'users', id, s: 30, f: 1 }, { ip: '192.0.2.13' })
    expect(await stats()).toMatchObject({ seconds: 178, timed: 2 })
  })

  it('limits reading time beacons per IP address, apart from views', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T08:00:00Z'))
    const { cms, beacon, time, post } = await setup({
      collections: ['posts'],
      rateLimit: { max: 1, window: 60 },
    })
    const { id } = await post('Hello')
    await beacon({ c: 'posts', id })
    await beacon({ c: 'posts', id }, { ip: '203.0.113.1' })
    // A second each: no time passes between them. The 121st is over the limit.
    for (let i = 0; i < 121; i++) await time({ c: 'posts', id, s: 1, f: i === 0 ? 1 : 0 })
    const rows = (
      await cms.db.find({
        collection: VIEWS,
        where: { day: { equals: '*' } },
        sort: ['id'],
        limit: 10,
        page: 1,
      })
    ).docs as Record<string, unknown>[]
    expect(rows.map((r) => [r.views, r.seconds, r.timed])).toEqual([[1, 120, 1]])
  })

  it('checks the reading time options', async () => {
    await expect(setup({ collections: ['posts'], idleSeconds: 0 })).rejects.toThrow(/idleSeconds/)
    await expect(setup({ collections: ['posts'], maxSeconds: 1.5 })).rejects.toThrow(/maxSeconds/)
  })

  it('formats numbers for a page', () => {
    expect(formatViews(950)).toBe('950')
    expect(formatViews(1234)).toBe('1.2K')
  })
})

describe('analytics.js views', () => {
  const windows: Window[] = []
  afterEach(async () => {
    for (const w of windows.splice(0)) await w.happyDOM.close()
  })

  function page(
    html: string,
    {
      views = true,
      cookie = '',
      webdriver = false,
      time = undefined as { idle: number; max: number } | undefined,
      entry = false,
      pages = false,
      lang = '',
      url = 'https://site.test/blog/hello',
      referrer = '',
    } = {},
  ) {
    const window = new Window({ url })
    windows.push(window)
    if (lang) window.document.documentElement.lang = lang
    Object.defineProperty(window.document, 'referrer', { value: referrer, configurable: true })
    const w = window as unknown as Record<string, any>
    // happy-dom says it is automated, as Selenium and Playwright do.
    Object.defineProperty(w.navigator, 'webdriver', { value: webdriver, configurable: true })
    if (cookie) window.document.cookie = cookie
    window.document.body.innerHTML = html
    const sent: { url: string; body: unknown; type: string }[] = []
    const times: unknown[] = []
    // The page's clock and its one-second timer, moved by hand.
    const clock = { now: 1_000_000 }
    const timers: (() => void)[] = []
    w.Date = class extends Date {
      static override now() {
        return clock.now
      }
    }
    w.setInterval = (fn: () => void) => timers.push(fn)
    // The other-page timer (ADR-0081): run by hand with `later()`.
    const pending = new Map<number, () => void>()
    let nextTimer = 0
    if (pages) {
      w.setTimeout = (fn: () => void) => {
        pending.set(++nextTimer, fn)
        return nextTimer
      }
      w.clearTimeout = (id: number) => pending.delete(id)
    }
    const later = () => {
      const due = [...pending.values()]
      pending.clear()
      for (const fn of due) fn()
    }
    w.fetch = vi.fn(
      async (url: string, init: { body: string; credentials: string; headers: object }) => {
        expect(init.credentials).toBe('omit')
        if (url.endsWith('/analytics/view'))
          sent.push({
            url,
            body: JSON.parse(init.body),
            type: (init.headers as Record<string, string>)['content-type'] ?? '',
          })
        if (url.endsWith('/analytics/time')) times.push(JSON.parse(init.body))
        return new Response(null, { status: 204 })
      },
    )
    window.eval(
      analyticsScript({
        gtm: null,
        banner: false,
        record: false,
        region: 'everywhere',
        version: 'v1',
        texts: DEFAULT_TEXTS,
        api: '/api/cms',
        views,
        ...(time ? { time } : {}),
        ...(entry ? { entry } : {}),
        ...(pages ? { pages } : {}),
      }),
    )
    /** `seconds` of the page's timer, a scroll before each when `reading`. */
    const pass = (seconds: number, reading = false) => {
      for (let i = 0; i < seconds; i++) {
        clock.now += 1000
        if (reading) window.dispatchEvent(new window.Event('scroll'))
        for (const fn of timers) fn()
      }
    }
    const visibility = (state: 'hidden' | 'visible') => {
      Object.defineProperty(window.document, 'visibilityState', {
        value: state,
        configurable: true,
      })
      window.document.dispatchEvent(new window.Event('visibilitychange'))
    }
    return { window, sent, times, pass, visibility, later }
  }

  it('sends a beacon for the document on the page, and again when it changes', async () => {
    const { window, sent } = page('<span hidden data-easy-view="posts:42"></span>')
    expect(sent).toEqual([
      { url: '/api/cms/analytics/view', body: { c: 'posts', id: '42' }, type: 'text/plain' },
    ])
    // A client-side navigation to another post, in Thai.
    const span = window.document.querySelector('[data-easy-view]')
    if (!span) throw new Error('no span')
    span.setAttribute('data-easy-view-locale', 'th')
    span.setAttribute('data-easy-view', 'posts:43')
    await new Promise((r) => setTimeout(r, 10))
    expect(sent.at(-1)?.body).toEqual({ c: 'posts', id: '43', l: 'th' })
  })

  it('says where the visitor came from on the first view only (ADR-0081)', async () => {
    const span = '<span hidden data-easy-view="posts:42"></span>'
    const from = (referrer: string, url?: string) =>
      page(span, { entry: true, referrer, ...(url ? { url } : {}) }).sent[0]?.body
    expect(from('https://www.google.com/')).toEqual({
      c: 'posts',
      id: '42',
      e: 1,
      r: 'www.google.com',
    })
    expect(from('')).toEqual({ c: 'posts', id: '42', e: 1 })
    expect(from('', 'https://site.test/blog/hello?utm_source=newsletter')).toEqual({
      c: 'posts',
      id: '42',
      e: 1,
      u: 'newsletter',
    })
    // From another page of this site: not an entry.
    expect(from('https://site.test/')).toEqual({ c: 'posts', id: '42' })
    // Not without the option.
    expect(page(span, { referrer: 'https://google.com/' }).sent[0]?.body).toEqual({
      c: 'posts',
      id: '42',
    })
    // The next document on the same page load is no entry.
    const { window, sent } = page(span, { entry: true, referrer: 'https://google.com/' })
    window.document.querySelector('[data-easy-view]')?.setAttribute('data-easy-view', 'posts:43')
    await new Promise((r) => setTimeout(r, 10))
    expect(sent.at(-1)?.body).toEqual({ c: 'posts', id: '43' })
  })

  it('counts a page without a document a second after it loads or its URL changes (ADR-0081)', async () => {
    const { window, sent, later } = page('<h1>Home</h1>', {
      pages: true,
      entry: true,
      lang: 'th-TH',
      url: 'https://site.test/search?q=somchai',
      referrer: 'https://www.google.com/search?q=private',
    })
    expect(sent).toEqual([])
    later()
    // Its language and where the visitor came from; neither its path nor its query.
    expect(sent).toEqual([
      {
        url: '/api/cms/analytics/view',
        body: { p: 1, l: 'th-TH', e: 1, r: 'www.google.com' },
        type: 'text/plain',
      },
    ])
    const tick = () => new Promise((r) => setTimeout(r, 10))
    const go = async (path: string, html = '<p>page</p>') => {
      window.history.pushState({}, '', path)
      window.document.body.innerHTML = html
      await tick()
      later()
    }
    // A client-side navigation: another page, no longer an entry.
    await go('/about')
    expect(sent.at(-1)?.body).toEqual({ p: 1, l: 'th-TH' })
    // A jump inside the page is the same page.
    await go('/about#team', '<p>team</p>')
    expect(sent).toHaveLength(2)
    // A document: counted as content only.
    await go('/blog/a', '<span hidden data-easy-view="posts:42"></span>')
    expect(sent.map((x) => x.body)).toEqual([
      { p: 1, l: 'th-TH', e: 1, r: 'www.google.com' },
      { p: 1, l: 'th-TH' },
      { c: 'posts', id: '42' },
    ])
    // Back, with no change to the page yet: popstate.
    window.history.pushState({}, '', '/')
    window.dispatchEvent(new window.PopStateEvent('popstate'))
    window.document.body.innerHTML = '<p>home</p>'
    await tick()
    later()
    expect(sent.at(-1)?.body).toEqual({ p: 1, l: 'th-TH' })
    expect(JSON.stringify(sent)).not.toMatch(/search|somchai|about|private/)
  })

  it('counts no other pages without the option, on a document, or for the admin and robots', async () => {
    const quiet = [
      page('<h1>Home</h1>', { pages: false }),
      page('<span hidden data-easy-view="posts:42"></span>', { pages: true }),
      page('<h1>Home</h1>', { pages: true, cookie: 'ecms-csrf=x' }),
      page('<h1>Home</h1>', { pages: true, webdriver: true }),
    ]
    for (const p of quiet) p.later()
    expect(quiet.map((p) => p.sent.map((x) => x.body))).toEqual([
      [],
      [{ c: 'posts', id: '42' }],
      [],
      [],
    ])
  })

  it('sends the reading time as the page is hidden or left; not while idle or hidden', () => {
    const { window, times, pass, visibility } = page(
      '<span hidden data-easy-view="posts:42" data-easy-view-locale="th"></span>',
      { time: { idle: 30, max: 1800 } },
    )
    pass(10)
    visibility('hidden')
    expect(times).toEqual([{ c: 'posts', id: '42', l: 'th', s: 10, f: 1 }])
    // Hidden a minute: nothing. Back, then no scroll or key for 50 seconds: 30 of them count.
    pass(60)
    visibility('visible')
    pass(50)
    window.dispatchEvent(new window.Event('pagehide'))
    expect(times.at(-1)).toEqual({ c: 'posts', id: '42', l: 'th', s: 30 })
    // Left again at once: less than a second, nothing sent.
    window.dispatchEvent(new window.Event('pagehide'))
    expect(times).toHaveLength(2)
  })

  it('sends every two minutes, stops at maxSeconds, and starts again for another document', async () => {
    const { window, times, pass, visibility } = page(
      '<span hidden data-easy-view="posts:42"></span>',
      { time: { idle: 30, max: 150 } },
    )
    pass(200, true)
    window.dispatchEvent(new window.Event('pagehide'))
    expect(times).toEqual([
      { c: 'posts', id: '42', s: 120, f: 1 },
      { c: 'posts', id: '42', s: 30 },
    ])
    // A client-side navigation to another post: a new opening.
    window.document.querySelector('[data-easy-view]')?.setAttribute('data-easy-view', 'posts:43')
    await new Promise((r) => setTimeout(r, 10))
    pass(5, true)
    visibility('hidden')
    expect(times.at(-1)).toEqual({ c: 'posts', id: '43', s: 5, f: 1 })
  })

  it('measures no reading time without the option', () => {
    const { times, pass, visibility } = page('<span hidden data-easy-view="posts:42"></span>')
    pass(10, true)
    visibility('hidden')
    expect(times).toEqual([])
  })

  it('sends nothing without views, for automated browsers or people signed in to the admin', () => {
    expect(page('<span data-easy-view="posts:1"></span>', { views: false }).sent).toEqual([])
    expect(page('<span data-easy-view="posts:1"></span>', { webdriver: true }).sent).toEqual([])
    expect(
      page('<span data-easy-view="posts:1"></span>', { cookie: 'ecms-csrf=abc' }).sent,
    ).toEqual([])
  })
})

/** Rows of `analytics-views` as the counter would leave them, with the all-time `*` rows. */
async function seed(
  cms: EasyCMS,
  rows: {
    doc: string | number
    locale: string
    day: string
    views: number
    uniques: number
    seconds?: number
    timed?: number
  }[],
  { allTime = true } = {},
) {
  const all = new Map<
    string,
    { doc: string; locale: string; views: number; uniques: number; seconds: number; timed: number }
  >()
  for (const r of rows) {
    const doc = String(r.doc)
    await cms.db.create({
      collection: VIEWS,
      data: {
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        key: `posts:${doc}:${r.locale}:${r.day}`,
        collection: 'posts',
        doc,
        locale: r.locale,
        day: r.day,
        views: r.views,
        uniques: r.uniques,
        seconds: r.seconds ?? 0,
        timed: r.timed ?? 0,
      },
    })
    const k = `${doc}:${r.locale}`
    const a = all.get(k) ?? { doc, locale: r.locale, views: 0, uniques: 0, seconds: 0, timed: 0 }
    a.views += r.views
    a.uniques += r.uniques
    a.seconds += r.seconds ?? 0
    a.timed += r.timed ?? 0
    all.set(k, a)
  }
  if (allTime)
    for (const a of all.values())
      await cms.db.create({
        collection: VIEWS,
        data: {
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          key: `posts:${a.doc}:${a.locale}:*`,
          collection: 'posts',
          doc: a.doc,
          locale: a.locale,
          day: '*',
          views: a.views,
          uniques: a.uniques,
          seconds: a.seconds,
          timed: a.timed,
        },
      })
}

type Report = {
  from: string
  to: string
  previous: { from: string; to: string } | null
  totals: { views: number; uniques: number; seconds: number; timed: number; docs: number }
  previousTotals: {
    views: number
    uniques: number
    seconds: number
    timed: number
    docs: number
  } | null
  dates: string[]
  views: number[]
  previousViews: number[] | null
  rows: {
    id: string
    title: string | null
    views: number
    seconds: number
    timed: number
    previous: number | null
    locales: Record<string, number>
    spark: number[]
  }[]
  page: number
  pages: number
  rowCount: number
  locales: string[]
}

describe('the Analytics page', () => {
  const localized = {
    localization: { locales: ['en', 'th'], defaultLocale: 'en' },
  } as Partial<Config>

  async function site() {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T08:00:00Z'))
    const s = await setup({ collections: ['posts'] }, localized)
    const alpha = await s.post('Alpha')
    const beta = await s.post('Beta')
    await seed(s.cms, [
      { doc: alpha.id, locale: 'en', day: '2026-12-09', views: 5, uniques: 4 },
      { doc: alpha.id, locale: 'th', day: '2026-12-09', views: 3, uniques: 3 },
      // The week before.
      { doc: alpha.id, locale: 'en', day: '2026-12-01', views: 2, uniques: 2 },
      { doc: beta.id, locale: 'en', day: '2026-12-10', views: 1, uniques: 1 },
    ])
    const auth = await s.loginAs()
    const report = async (query: string) => {
      const res = await s.get(`/analytics/views/report.json?${query}`, auth)
      return { status: res.status, body: (await res.json()) as Report }
    }
    return { ...s, alpha: String(alpha.id), beta: String(beta.id), auth, report }
  }

  it('compares a range with the one before, per day and per document', async () => {
    const { report, alpha, beta } = await site()
    const { body: r } = await report('range=7')
    expect([r.from, r.to]).toEqual(['2026-12-04', '2026-12-10'])
    expect(r.previous).toEqual({ from: '2026-11-27', to: '2026-12-03' })
    expect(r.totals).toEqual({ views: 9, uniques: 8, seconds: 0, timed: 0, docs: 2 })
    expect(r.previousTotals).toEqual({ views: 2, uniques: 2, seconds: 0, timed: 0, docs: 1 })
    expect(r.views).toEqual([0, 0, 0, 0, 0, 8, 1])
    expect(r.previousViews?.reduce((a, b) => a + b, 0)).toBe(2)
    expect(r.locales).toEqual(['en', 'th'])
    expect(r.rows.map((row) => [row.id, row.title, row.views, row.previous])).toEqual([
      [alpha, 'Alpha', 8, 2],
      [beta, 'Beta', 1, 0],
    ])
    expect(r.rows[0]?.locales).toEqual({ en: 5, th: 3 })
    expect(r.rows[0]?.spark).toEqual([0, 0, 0, 0, 0, 8, 0])
  })

  it('filters by language, sorts, and reads all time from the all-time rows', async () => {
    const { report, alpha, beta } = await site()
    const th = (await report('range=7&locale=th')).body
    expect(th.totals.views).toBe(3)
    expect(th.rows.map((row) => row.id)).toEqual([alpha])

    const byTitle = (await report('range=7&sort=title&dir=desc')).body
    expect(byTitle.rows.map((row) => row.title)).toEqual(['Beta', 'Alpha'])
    const fewest = (await report('range=7&sort=views&dir=asc')).body
    expect(fewest.rows.map((row) => row.id)).toEqual([beta, alpha])

    const all = (await report('range=all')).body
    expect(all.from).toBe('2026-12-01')
    expect(all.previous).toBeNull()
    expect(all.totals.views).toBe(11)
    expect(all.dates).toHaveLength(10)

    // A custom range given backwards, and one in the future, are put right.
    const custom = (await report('range=custom&from=2026-12-31&to=2026-12-09')).body
    expect([custom.from, custom.to]).toEqual(['2026-12-09', '2026-12-10'])
    expect(custom.previous).toEqual({ from: '2026-12-07', to: '2026-12-08' })
  })

  it("shows a deleted document by its id, refuses what it doesn't know, and asks for a login", async () => {
    const { report, cms, beta, get } = await site()
    await cms.delete('posts' as never, beta as never)
    const r = (await report('range=7')).body
    expect(r.rows.find((row) => row.id === beta)?.title).toBeNull()
    expect(r.totals.views).toBe(9)
    expect((await report('range=7&locale=fr')).status).toBe(400)
    expect((await report('range=custom&from=yesterday&to=today')).status).toBe(400)
    expect((await report('collection=pages')).status).toBe(404)
    expect((await get('/analytics/views/report.json')).status).toBe(401)
  })

  it('pages the documents 50 at a time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T08:00:00Z'))
    const { cms, post, get, loginAs } = await setup()
    const rows = []
    for (let i = 1; i <= 52; i++) {
      const { id } = await post(`Post ${i}`)
      rows.push({ doc: id, locale: '', day: '2026-12-10', views: i, uniques: 1 })
    }
    await seed(cms, rows)
    const auth = await loginAs()
    const page2 = (await (
      await get('/analytics/views/report.json?range=7&page=2', auth)
    ).json()) as Report
    expect([page2.page, page2.pages, page2.rowCount]).toEqual([2, 2, 52])
    expect(page2.rows.map((r) => r.title)).toEqual(['Post 2', 'Post 1'])
    const far = (await (
      await get('/analytics/views/report.json?range=7&page=9', auth)
    ).json()) as Report
    expect(far.page).toBe(2)
  })

  it('adds up the same with SQL and without', async () => {
    const { cms } = await site()
    const query = {
      collections: ['posts'],
      from: '0000-01-01',
      to: '2026-12-10',
      by: ['doc', 'locale'] as const,
    }
    const order = (rows: { doc?: string; locale?: string }[]) =>
      [...rows].sort((a, b) => `${a.doc}${a.locale}`.localeCompare(`${b.doc}${b.locale}`))
    const sql = order(await sqlSums(cms, { ...query, by: [...query.by] }))
    expect(sql).toHaveLength(3)
    expect(sql).toEqual(order(await scanSums(cms, { ...query, by: [...query.by] })))
    const th = { ...query, by: ['day'] as 'day'[], locale: 'th' }
    expect(await sqlSums(cms, th)).toEqual(await scanSums(cms, th))
  })

  it('exports CSV: a line per document, or per day and language', async () => {
    const { get, auth, alpha, beta, cms } = await site()
    await cms.update('posts' as never, beta as never, { title: '=HYPERLINK("x")' } as never)
    const summary = await get('/analytics/views/export.csv?range=7&kind=summary', auth)
    expect(summary.headers.get('content-type')).toContain('text/csv')
    expect(summary.headers.get('content-disposition')).toContain(
      'views-summary_2026-12-04_2026-12-10.csv',
    )
    expect((await summary.text()).replace('\ufeff', '').split('\r\n')).toEqual([
      'collection,id,title,views,uniques,avg_seconds',
      `posts,${alpha},Alpha,8,7,`,
      `posts,${beta},"'=HYPERLINK(""x"")",1,1,`,
      '',
    ])
    const daily = await (await get('/analytics/views/export.csv?range=7&kind=daily', auth)).text()
    expect(daily.replace('\ufeff', '').split('\r\n')).toEqual([
      'date,collection,id,locale,views,uniques,seconds,timed',
      `2026-12-09,posts,${alpha},en,5,4,0,0`,
      `2026-12-09,posts,${alpha},th,3,3,0,0`,
      `2026-12-10,posts,${beta},en,1,1,0,0`,
      '',
    ])
    expect((await get('/analytics/views/export.csv?kind=daily')).status).toBe(401)
  })

  it('shows the average reading time, sorts by it, and exports it', async () => {
    const { cms, report, get, auth, alpha, beta } = await site()
    const gamma = String((await cms.create('posts' as never, { title: 'Gamma' } as never)).id)
    await seed(
      cms,
      [
        {
          doc: alpha,
          locale: 'en',
          day: '2026-12-08',
          views: 2,
          uniques: 2,
          seconds: 300,
          timed: 2,
        },
        {
          doc: beta,
          locale: 'en',
          day: '2026-12-08',
          views: 1,
          uniques: 1,
          seconds: 400,
          timed: 1,
        },
        { doc: gamma, locale: 'en', day: '2026-12-08', views: 1, uniques: 1 },
        {
          doc: alpha,
          locale: 'en',
          day: '2026-12-02',
          views: 1,
          uniques: 1,
          seconds: 60,
          timed: 1,
        },
      ],
      { allTime: false },
    )
    const { body: r } = await report('range=7&sort=time')
    expect(r.totals).toMatchObject({ seconds: 700, timed: 3 })
    expect(r.previousTotals).toMatchObject({ seconds: 60, timed: 1 })
    // 400 a reading, 150, then none: last whichever way.
    expect(r.rows.map((row) => [row.id, row.seconds, row.timed])).toEqual([
      [beta, 400, 1],
      [alpha, 300, 2],
      [gamma, 0, 0],
    ])
    const { body: asc } = await report('range=7&sort=time&dir=asc')
    expect(asc.rows.map((row) => row.id)).toEqual([alpha, beta, gamma])

    const summary = await (await get('/analytics/views/export.csv?range=7&sort=time', auth)).text()
    expect(summary.split('\r\n').slice(1, 4)).toEqual([
      `posts,${beta},Beta,2,2,400`,
      `posts,${alpha},Alpha,10,9,150`,
      `posts,${gamma},Gamma,1,1,`,
    ])
    const daily = await (await get('/analytics/views/export.csv?range=7&kind=daily', auth)).text()
    expect(daily).toContain(`2026-12-08,posts,${alpha},en,2,2,300,2`)
    // The edit page's panel: the 30 days' reading time.
    const panel = (await (
      await get(`/analytics/views/stats.json?collection=posts&id=${alpha}`, auth)
    ).json()) as { seconds: number; timed: number }
    expect(panel).toMatchObject({ seconds: 360, timed: 3 })
  })

  it('adds the page to an Analytics menu group, for the roles that see views', async () => {
    const { cms } = await setup({ collections: ['posts'], roles: ['admin'] })
    expect(cms.config.admin.nav).toContainEqual(
      expect.objectContaining({ id: 'analytics', icon: 'chart-line' }),
    )
    const page = cms.config.admin.pages.find((p) => p.path === 'analytics')
    expect(page).toMatchObject({ group: 'analytics', component: { tag: 'ecms-analytics-page' } })
    expect(await page?.access?.({ user: { role: 'admin' } as never })).toBe(true)
    expect(await page?.access?.({ user: { role: 'editor' } as never })).toBe(false)
  })
})

const IPHONE_LINE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0'

describe('the Audience page (ADR-0081)', () => {
  async function site(
    views: Parameters<typeof setup>[0] = { collections: ['posts'] },
    extra: Partial<Config> = {},
  ) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T08:00:00Z'))
    const s = await setup(views, extra)
    const a = String((await s.post('Alpha')).id)
    const b = String((await s.post('Beta')).id)
    const rows = async (collection = 'posts', locale?: string) =>
      Object.fromEntries(
        (
          await audienceSums(s.cms, {
            from: '2026-12-10',
            to: '2026-12-10',
            collections: [collection],
            ...(locale ? { locale } : {}),
          })
        )
          .map((r) => [`${r.dimension}:${r.value}`, [r.views, r.uniques]] as const)
          .sort(([x], [y]) => x.localeCompare(y)),
      )
    return { ...s, a, b, rows }
  }

  it('counts device, country, browser and OS per view; a reader once a day', async () => {
    const { beacon, a, b, rows } = await site()
    const thai = { headers: { 'cf-ipcountry': 'TH' } }
    await beacon({ c: 'posts', id: a }, thai)
    // A reload: not counted, as the view isn't.
    await beacon({ c: 'posts', id: a }, thai)
    // Another post of the same reader: a view, the same reader.
    await beacon({ c: 'posts', id: b }, thai)
    // Someone else, on a phone, in LINE.
    await beacon({ c: 'posts', id: a }, { ip: '198.51.100.7', ua: IPHONE_LINE })
    expect(await rows()).toEqual({
      'browser:line': [1, 1],
      // The tests' user agent has no Version/: not a real Safari.
      'browser:other': [2, 1],
      'country:TH': [2, 1],
      'country:unknown': [1, 1],
      'device:desktop': [2, 1],
      'device:mobile': [1, 1],
      'os:ios': [1, 1],
      'os:macos': [2, 1],
    })
  })

  it('counts an entry by its source, once a half hour; no IP, no reader nor country', async () => {
    const { beacon, a, b, rows } = await site()
    await beacon({ c: 'posts', id: a, e: 1, r: 'www.google.co.th' })
    // The same visitor, entering again soon: once.
    await beacon({ c: 'posts', id: b, e: 1, r: 'www.google.co.th' })
    await beacon({ c: 'posts', id: a, e: 1, u: 'newsletter' }, { ip: '198.51.100.7' })
    await beacon({ c: 'posts', id: b, e: true }, { ip: null, headers: { 'cf-ipcountry': 'TH' } })
    const r = await rows()
    expect(r['referrer:google']).toEqual([1, 1])
    expect(r['referrer:newsletter']).toEqual([1, 1])
    expect(r['referrer:direct']).toEqual([1, 0])
    // Without an IP the header could come from anyone.
    expect(r['country:unknown']).toEqual([4, 2])
    expect(r['country:TH']).toBeUndefined()
  })

  it('keeps nothing per visitor: no IP, user agent or referrer address', async () => {
    const { beacon, cms, a } = await site()
    await beacon(
      { c: 'posts', id: a, e: 1, r: 'blog.example.com' },
      { headers: { 'cf-ipcountry': 'TH' } },
    )
    const { docs } = await cms.db.find({
      collection: AUDIENCE,
      sort: ['id'],
      limit: 100,
      page: 1,
    })
    const text = JSON.stringify(docs)
    expect(docs.length).toBe(5)
    expect(text).not.toContain('203.0.113.1')
    expect(text).not.toContain('Macintosh')
  })

  it('answers the page: totals, cards, other sites, warnings; refuses unknown collections', async () => {
    const { beacon, get, loginAs, a } = await site()
    await beacon(
      { c: 'posts', id: a, e: 1, r: 'spam.example' },
      { headers: { 'cf-ipcountry': 'TH' } },
    )
    for (const ip of ['198.51.100.1', '198.51.100.2', '198.51.100.3'])
      await beacon(
        { c: 'posts', id: a, e: 1, r: 'blog.example' },
        { ip, headers: { 'cf-ipcountry': 'JP' } },
      )
    const auth = await loginAs()
    const res = await get('/analytics/audience/report.json?range=7', auth)
    expect(res.status).toBe(200)
    const r = (await res.json()) as AudienceReport
    expect([r.from, r.to]).toEqual(['2026-12-04', '2026-12-10'])
    expect(r.totals).toEqual({ views: 4, uniques: 4, entries: 4 })
    expect(r.dimensions.referrer.map((v) => v.value)).toEqual(['blog.example', '*other'])
    expect(r.dimensions.country.map((v) => [v.value, v.uniques])).toEqual([
      ['JP', 3],
      ['TH', 1],
    ])
    expect(r.ipUnknown).toBe(false)
    expect(r.countryMissing).toBe(false)
    // All time starts at the first day with a count.
    const all = (await (
      await get('/analytics/audience/report.json?range=all', auth)
    ).json()) as AudienceReport
    expect(all.from).toBe('2026-12-10')
    expect((await get('/analytics/audience/report.json?collection=nope', auth)).status).toBe(404)
    expect((await get('/analytics/audience/report.json')).status).toBe(401)
  })

  it('says when no view has a country', async () => {
    const { beacon, get, loginAs, a } = await site()
    await beacon({ c: 'posts', id: a })
    const r = (await (
      await get('/analytics/audience/report.json', await loginAs())
    ).json()) as AudienceReport
    expect(r.countryMissing).toBe(true)
  })

  it('exports every value as CSV, other sites included', async () => {
    const { beacon, get, loginAs, a } = await site()
    await beacon({ c: 'posts', id: a, e: 1, r: 'spam.example' })
    const res = await get('/analytics/audience/export.csv?range=all', await loginAs())
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="audience_2026-12-10_2026-12-10.csv"',
    )
    const lines = (await res.text())
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n')
    expect(lines[0]).toBe('dimension,value,uniques,views')
    expect(lines).toContain('referrer,spam.example,1,1')
    expect(lines).toContain('device,desktop,1,1')
  })

  it('counts pages that are not content under @pages: readers and entries, no views', async () => {
    const { beacon, cms, rows } = await site({ collections: ['posts'] }, {
      localization: { locales: ['en', 'th'], defaultLocale: 'en' },
    } as Partial<Config>)
    await beacon({ p: 1, l: 'th-TH', e: 1, r: 'www.google.co.th' })
    // Every opening counts, as the page isn't known; the reader once a day.
    await beacon({ p: 1, l: 'th' })
    await beacon({ p: 1, l: 'fr' }, { ip: '198.51.100.7' })
    await beacon({ p: 1 }, { ua: 'Googlebot/2.1' })
    expect(await rows(PAGES, 'th')).toEqual({
      'browser:other': [2, 1],
      'country:unknown': [2, 1],
      'device:desktop': [2, 1],
      'os:macos': [2, 1],
      'referrer:google': [1, 1],
    })
    // Not a language of the site: counted without one.
    expect((await rows(PAGES))['device:desktop']).toEqual([3, 2])
    // Nothing on the Views page, nothing for a beacon that names a document too.
    expect(
      (await cms.db.find({ collection: VIEWS, sort: ['id'], limit: 10, page: 1 })).totalDocs,
    ).toBe(0)
    expect(await rows('posts')).toEqual({})
  })

  it("shows the whole site or content only; 'content' counts content only", async () => {
    const { beacon, get, loginAs, a } = await site()
    await beacon({ p: 1, e: 1, r: 'www.google.com' })
    await beacon({ c: 'posts', id: a }, { ip: '198.51.100.7' })
    const auth = await loginAs()
    const report = async (q = '') =>
      (await (await get(`/analytics/audience/report.json${q}`, auth)).json()) as AudienceReport
    const site_ = await report()
    expect([site_.pages, site_.scope, site_.totals]).toEqual([
      true,
      'site',
      { views: 2, uniques: 2, entries: 1 },
    ])
    expect(site_.collections).toContainEqual({
      slug: PAGES,
      label: { en: 'Other pages', th: 'หน้าอื่น ๆ' },
    })
    expect((await report('?scope=content')).totals).toEqual({ views: 1, uniques: 1, entries: 0 })
    expect((await report(`?collection=${PAGES}`)).totals).toEqual({
      views: 1,
      uniques: 1,
      entries: 1,
    })
    const csv = await (await get('/analytics/audience/export.csv?scope=content', auth)).text()
    expect(csv).not.toContain('referrer')

    const content = await site({ collections: ['posts'], audience: 'content' })
    await content.beacon({ p: 1, e: 1 })
    const auth2 = await content.loginAs()
    const r = (await (
      await content.get('/analytics/audience/report.json', auth2)
    ).json()) as AudienceReport
    expect([r.pages, r.scope, r.totals.views]).toEqual([false, 'content', 0])
    expect(r.collections.some((c) => c.slug === PAGES)).toBe(false)
    expect(
      (await content.get(`/analytics/audience/report.json?collection=${PAGES}`, auth2)).status,
    ).toBe(404)
  })

  it('adds the page next to Views; views.audience: false leaves it all out', async () => {
    const on = await site()
    const page = on.cms.config.admin.pages.find((p) => p.path === 'audience')
    expect(page).toMatchObject({ group: 'analytics', component: { tag: 'ecms-audience-page' } })
    expect(on.cms.config.collections.some((c) => c.slug === AUDIENCE)).toBe(true)

    const off = await setup({ collections: ['posts'], audience: false })
    expect(off.cms.config.admin.pages.some((p) => p.path === 'audience')).toBe(false)
    expect(off.cms.config.collections.some((c) => c.slug === AUDIENCE)).toBe(false)
    expect((await off.get('/analytics/audience/report.json', await off.loginAs())).status).toBe(404)
    const { id } = await off.post('Hello')
    expect((await off.beacon({ c: 'posts', id: String(id), e: 1 })).status).toBe(204)
    await expect(setup({ collections: ['posts'], audience: 'yes' as never })).rejects.toThrow(
      /views.audience/,
    )
  })
})
