import { createRestHandler, defineConfig, isStaff } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

const config = defineConfig({
  secret: SECRET,
  db: db(),
  cronSecret: 'cron-secret-value-0123456789abcdef',
  collections: [
    {
      slug: 'posts',
      drafts: true,
      versions: true,
      schedule: true,
      access: { read: () => true, update: isStaff },
      fields: [
        { name: 'title', type: 'text' },
        { name: 'summary', type: 'text', required: true },
      ],
    },
    { slug: 'notes', fields: [{ name: 'text', type: 'text' }] },
  ],
  globals: [
    { slug: 'banner', drafts: true, schedule: true, fields: [{ name: 'text', type: 'text' }] },
  ],
})

const past = () => new Date(Date.now() - 60_000)
const future = () => new Date(Date.now() + 3_600_000)

describe('scheduled publishing (FR-SCH)', () => {
  it('publishes and unpublishes when the time comes (FR-SCH-01)', async () => {
    const cms = await open(config)
    const post = await cms.create('posts', { title: 'Soon', summary: 's' })
    const job = await cms.schedule('posts', post.id, { action: 'publish', at: past() })
    expect(job).toMatchObject({ action: 'publish', state: 'pending' })
    await cms.schedule('posts', post.id, { action: 'unpublish', at: future() })

    expect(await cms.runScheduled()).toEqual({ ran: 1, failed: 0 })
    expect((await cms.findById('posts', post.id))?.title).toBe('Soon')
    // The unpublish is still ahead; running again does nothing new.
    expect((await cms.findSchedule('posts', post.id)).map((j) => j.action)).toEqual(['unpublish'])
    expect(await cms.runScheduled()).toEqual({ ran: 0, failed: 0 })

    expect(await cms.runScheduled(new Date(Date.now() + 7_200_000))).toEqual({ ran: 1, failed: 0 })
    expect(await cms.findById('posts', post.id)).toBeNull()
    await cms.destroy()
  })

  it('publishes the pending draft of a published document (FR-SCH-02)', async () => {
    const cms = await open(config)
    const post = await cms.create('posts', { title: 'Live', summary: 's', status: 'published' })
    await cms.update('posts', post.id, { title: 'Next week', status: 'draft' })
    await cms.schedule('posts', post.id, { action: 'publish', at: past() })
    expect((await cms.findById('posts', post.id))?.title).toBe('Live')
    await cms.runScheduled()
    expect((await cms.findById('posts', post.id))?.title).toBe('Next week')
    await cms.destroy()
  })

  it('replaces, cancels and records failures', async () => {
    const cms = await open(config)
    // No summary: saving the draft works, publishing fails validation.
    const post = await cms.create('posts', { title: 'x' } as never)
    await cms.schedule('posts', post.id, { action: 'publish', at: future() })
    const replaced = await cms.schedule('posts', post.id, { action: 'publish', at: past() })
    expect((await cms.findSchedule('posts', post.id)).map((j) => j.id)).toEqual([replaced.id])

    expect(await cms.runScheduled()).toEqual({ ran: 0, failed: 1 })
    expect(await cms.findSchedule('posts', post.id)).toEqual([])

    const later = await cms.schedule('posts', post.id, { action: 'unpublish', at: future() })
    await cms.cancelSchedule('posts', post.id, later.id)
    expect(await cms.findSchedule('posts', post.id)).toEqual([])

    await expect(
      cms.schedule('posts', post.id, { action: 'nope' as never, at: 'not a date' }),
    ).rejects.toMatchObject({
      errors: [
        { field: 'action', message: 'must be "publish" or "unpublish"' },
        { field: 'at', message: 'must be a valid date' },
      ],
    })
    const note = await cms.create('notes', { text: 'x' })
    await expect(cms.findSchedule('notes', note.id)).rejects.toThrow(/has no schedule/)
    await expect(
      cms.findSchedule('posts', post.id, { overrideAccess: false, user: null }),
    ).rejects.toMatchObject({ status: 401 })

    // Deleting a document removes its jobs.
    await cms.schedule('posts', post.id, { action: 'unpublish', at: past() })
    await cms.delete('posts', post.id)
    expect(await cms.runScheduled()).toEqual({ ran: 0, failed: 0 })
    await cms.destroy()
  })

  it('says what a scheduled document still lacks', async () => {
    const cms = await open(config)
    const missing = [{ field: 'summary', message: 'is required', rule: 'required' }]
    const post = await cms.create('posts', { title: 'x' } as never)
    // It can be scheduled all the same, and filled in before the time comes.
    const job = await cms.schedule('posts', post.id, { action: 'publish', at: future() })
    expect(job.missing).toEqual(missing)
    await cms.schedule('posts', post.id, { action: 'unpublish', at: new Date(Date.now() + 7e6) })
    const jobs = () => cms.findSchedule('posts', post.id)
    expect((await jobs()).map((j) => j.missing)).toEqual([missing, undefined])

    await cms.update('posts', post.id, { summary: 's' })
    expect((await jobs()).some((j) => 'missing' in j)).toBe(false)
    expect(await cms.runScheduled(new Date(Date.now() + 3_700_000))).toEqual({ ran: 1, failed: 0 })

    // The pending draft of a published document is what will be published.
    await cms.update('posts', post.id, { summary: '', status: 'draft' })
    const again = await cms.schedule('posts', post.id, { action: 'publish', at: future() })
    expect(again.missing).toEqual(missing)
    expect(await cms.findById('posts', post.id)).toMatchObject({ summary: 's' })
    await cms.destroy()
  })

  it('lists upcoming jobs across collections and globals, for users who may update them', async () => {
    const cms = await open(config)
    const post = await cms.create('posts', { title: 'Later', summary: 's' })
    await cms.schedule('posts', post.id, { action: 'publish', at: future() })
    await cms.updateGlobal('banner', { text: 'Soon' })
    await cms.scheduleGlobal('banner', { action: 'publish', at: new Date(Date.now() + 60_000) })

    const all = await cms.upcomingSchedules()
    expect(all.map((j) => j.global ?? j.collection)).toEqual(['banner', 'posts'])
    expect(all[1]).toMatchObject({ collection: 'posts', doc: post.id, action: 'publish' })
    // Visitors may not update posts (isStaff) or the banner (default: logged in).
    expect(await cms.upcomingSchedules({ overrideAccess: false, user: null })).toEqual([])

    const handle = createRestHandler(cms)
    const admin = await cms.create('users', {
      email: 'jobs@x.test',
      password: 'password123',
      role: 'admin',
    } as never)
    const { token } = await cms.auth.createSession(admin.id)
    const res = await handle(
      new Request('http://cms.test/api/cms/admin/ui/scheduled', {
        headers: { authorization: `Bearer ${token}` },
      }),
    )
    const jobs = (await res.json()) as { action: string }[]
    expect(jobs.map((j) => j.action)).toEqual(['publish', 'publish'])

    // A range, for the Calendar page (#272): the banner in a minute, not the post in an hour.
    const at = (ms: number) => new Date(Date.now() + ms).toISOString()
    const ranged = await cms.upcomingSchedules({ from: at(30_000), to: at(120_000) })
    expect(ranged.map((j) => j.global ?? j.collection)).toEqual(['banner'])
    const get = (query: string) =>
      handle(
        new Request(`http://cms.test/api/cms/admin/ui/scheduled?${query}`, {
          headers: { authorization: `Bearer ${token}` },
        }),
      )
    const inRange = await get(
      `from=${encodeURIComponent(at(1_800_000))}&to=${encodeURIComponent(at(7_200_000))}`,
    )
    expect(((await inRange.json()) as { collection?: string }[]).map((j) => j.collection)).toEqual([
      'posts',
    ])
    expect((await get('from=soon')).status).toBe(400)

    // A list page's jobs (#303): by collection, and by its ids.
    const other = await cms.create('posts', { title: 'Other', summary: 's' })
    await cms.schedule('posts', other.id, { action: 'publish', at: future() })
    const ofPosts = await cms.upcomingSchedules({ collection: 'posts' })
    expect(ofPosts.map((j) => j.doc).sort()).toEqual([post.id, other.id].sort())
    const page = await get(`collection=posts&docs=${other.id}`)
    expect(((await page.json()) as { doc: number }[]).map((j) => j.doc)).toEqual([other.id])
    const tooMany = Array.from({ length: 501 }, (_, i) => i + 1).join(',')
    expect((await get(`collection=posts&docs=${tooMany}`)).status).toBe(400)

    // The Calendar page is in the menu, right after Content.
    const schema = (await (
      await handle(
        new Request('http://cms.test/api/cms/admin/ui/schema', {
          headers: { authorization: `Bearer ${token}` },
        }),
      )
    ).json()) as {
      views: { calendar: boolean }
      nav: { kind: string; id?: string; view?: string }[]
    }
    expect(schema.views.calendar).toBe(true)
    const top = schema.nav.map((n) => n.id ?? n.view)
    expect(top.indexOf('calendar')).toBe(top.indexOf('content') + 1)
    await cms.destroy()
  })

  it('schedules globals', async () => {
    const cms = await open(config)
    await cms.updateGlobal('banner', { text: 'Sale' })
    await cms.scheduleGlobal('banner', { action: 'publish', at: past() })
    expect((await cms.findGlobalSchedule('banner')).length).toBe(1)
    await cms.runScheduled()
    expect((await cms.findGlobal('banner')).status).toBe('published')
    await cms.destroy()
  })

  it('is available over REST, with a cron endpoint', async () => {
    const cms = await open(config)
    const handle = createRestHandler(cms)
    const admin = await cms.create('users', {
      email: 'admin@x.test',
      password: 'password123',
      role: 'admin',
    } as never)
    const { token } = await cms.auth.createSession(admin.id)
    const call = async (method: string, path: string, body?: unknown, auth = `Bearer ${token}`) => {
      const response = await handle(
        new Request(`http://cms.test/api/cms${path}`, {
          method,
          headers: { authorization: auth, 'content-type': 'application/json' },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
      )
      return { status: response.status, json: JSON.parse(await response.text()) }
    }
    const post = await cms.create('posts', { title: 'REST', summary: 's' })
    const created = await call('POST', `/posts/${post.id}/schedule`, {
      action: 'publish',
      at: past().toISOString(),
    })
    expect(created.status).toBe(201)
    expect((await call('GET', `/posts/${post.id}/schedule`)).json).toHaveLength(1)

    // The cron endpoint needs the cron secret (or an admin).
    expect((await call('GET', '/jobs/run', undefined, '')).status).toBe(401)
    expect((await call('GET', '/jobs/run', undefined, 'Bearer wrong')).status).toBe(401)
    expect(
      (await call('GET', '/jobs/run', undefined, 'Bearer cron-secret-value-0123456789abcdef')).json,
    ).toEqual({
      scheduled: { ran: 1, failed: 0 },
      webhooks: { sent: 0, failed: 0 },
      emails: { sent: 0, failed: 0 },
      jobs: { ran: 0, failed: 0 },
      outbox: { ran: 0, failed: 0 },
      tasks: { ran: 0, failed: 0 },
      effects: { ran: 0, failed: 0 },
      bulk: { steps: 0 },
    })
    expect((await call('POST', '/jobs/run')).json).toMatchObject({
      scheduled: { ran: 0, failed: 0 },
    })
    // Signed in with the session cookie: POST only, so a link can't run jobs.
    const login = await handle(
      new Request('http://cms.test/api/cms/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://cms.test' },
        body: JSON.stringify({ email: 'admin@x.test', password: 'password123' }),
      }),
    )
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] as string
    const viaCookie = await handle(
      new Request('http://cms.test/api/cms/jobs/run', { headers: { cookie } }),
    )
    expect(viaCookie.status).toBe(405)
    expect(viaCookie.headers.get('allow')).toBe('POST')

    const job = (
      await call('POST', `/posts/${post.id}/schedule`, {
        action: 'unpublish',
        at: future().toISOString(),
      })
    ).json
    expect((await call('DELETE', `/posts/${post.id}/schedule/${job.id}`)).status).toBe(200)
    expect((await call('GET', `/posts/${post.id}/schedule`)).json).toEqual([])
    expect(
      (await call('POST', '/globals/banner/schedule', { action: 'publish', at: 'x' })).status,
    ).toBe(400)
    await cms.destroy()
  })
})
