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
import { analyticsPlugin, analyticsScript, DEFAULT_TEXTS, formatViews } from '../src/index.js'
import { dayOf, daysUpTo, REPEAT, SALTS, syncTotals, VISITORS, viewsJob } from '../src/views.js'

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
    { ip = '203.0.113.1', ua = BROWSER }: { ip?: string | null; ua?: string | null } = {},
  ) =>
    handle(
      new Request('http://site.test/api/cms/analytics/view', {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          origin: 'http://site.test',
          ...(ip ? { 'x-test-ip': ip } : {}),
          ...(ua ? { 'user-agent': ua } : {}),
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
  return { cms, beacon, get, post, totals, loginAs }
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
    expect(rows.docs).toHaveLength(1)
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
    const { beacon, post, totals } = await setup({
      collections: ['posts'],
      rateLimit: { max: 3, window: 60 },
    })
    const docs = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((t) => post(t)))
    for (const doc of docs) await beacon({ c: 'posts', id: doc.id })
    const counted = Object.values(await totals(docs.map((d) => d.id)))
    expect(counted.reduce((a, b) => (a ?? 0) + (b ?? 0), 0)).toBe(3)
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
    expect(await cms.db.count({ collection: VISITORS })).toBe(1)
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
    expect(await cms.db.count({ collection: VISITORS })).toBe(1)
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

  function page(html: string, { views = true, cookie = '', webdriver = false } = {}) {
    const window = new Window({ url: 'https://site.test/blog/hello' })
    windows.push(window)
    const w = window as unknown as Record<string, any>
    // happy-dom says it is automated, as Selenium and Playwright do.
    Object.defineProperty(w.navigator, 'webdriver', { value: webdriver, configurable: true })
    if (cookie) window.document.cookie = cookie
    window.document.body.innerHTML = html
    const sent: { url: string; body: unknown; type: string }[] = []
    w.fetch = vi.fn(
      async (url: string, init: { body: string; credentials: string; headers: object }) => {
        expect(init.credentials).toBe('omit')
        if (url.endsWith('/analytics/view'))
          sent.push({
            url,
            body: JSON.parse(init.body),
            type: (init.headers as Record<string, string>)['content-type'] ?? '',
          })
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
      }),
    )
    return { window, sent }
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

  it('sends nothing without views, for automated browsers or people signed in to the admin', () => {
    expect(page('<span data-easy-view="posts:1"></span>', { views: false }).sent).toEqual([])
    expect(page('<span data-easy-view="posts:1"></span>', { webdriver: true }).sent).toEqual([])
    expect(
      page('<span data-easy-view="posts:1"></span>', { cookie: 'ecms-csrf=abc' }).sent,
    ).toEqual([])
  })
})
