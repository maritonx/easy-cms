import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEasyCMS, createRestHandler, defineConfig, silentLogger } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mcpPlugin } from '../src/index.js'

const config = defineConfig({
  secret: 'x'.repeat(32),
  db: sqlite({ url: 'file:./cms.db' }),
  apiKeys: true,
  collections: [
    {
      slug: 'posts',
      drafts: true,
      versions: true,
      schedule: true,
      fields: [{ name: 'title', type: 'text' }],
    },
    // Its own tools must not share a name with those for the schedule of posts.
    { slug: 'schedule_posts', fields: [{ name: 'title', type: 'text' }] },
    { slug: 'pages', drafts: true, fields: [{ name: 'title', type: 'text' }] },
    {
      slug: 'tickets',
      fields: [{ name: 'title', type: 'text' }],
      stateMachine: {
        initial: 'open',
        states: { open: {}, closed: {} },
        transitions: {
          close: {
            from: 'open',
            to: 'closed',
            fields: [{ name: 'reason', type: 'text', required: true }],
          },
          reopen: { from: 'closed', to: 'open' },
        },
      },
    },
  ],
  globals: [
    { slug: 'banner', drafts: true, versions: true, fields: [{ name: 'text', type: 'text' }] },
  ],
  plugins: [mcpPlugin()],
})

type Cms = Awaited<ReturnType<typeof createEasyCMS<typeof config>>>
type Answer = { error: boolean; text: string; json: Record<string, unknown>; note?: string }
type Call = (name: string, args?: Record<string, unknown>) => Promise<Answer>
let dir: string
let cms: Cms
let call: Call
/** The same user's key, which may not publish. */
let writer: Call

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'easy-cms-mcp-answers-'))
  cms = await createEasyCMS(config, {
    cwd: dir,
    schema: 'push',
    logger: silentLogger,
    scheduler: false,
  })
  const handle = createRestHandler(cms)
  const admin = await cms.create('users', {
    email: 'admin@x.co',
    password: 'password123',
    role: 'admin',
  })
  const as = async (actions: string[]): Promise<Call> => {
    const collections = Object.fromEntries(
      ['posts', 'schedule_posts', 'pages', 'tickets'].map((slug) => [slug, actions]),
    )
    const { key } = await cms.createApiKey({
      name: actions.join(),
      user: admin.id,
      permissions: { collections, globals: { banner: actions } } as never,
    })
    return async (name, args = {}) => {
      const response = await handle(
        new Request('http://cms.test/api/cms/mcp', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${key}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        }),
      )
      const { result } = (await response.json()) as {
        result: { isError?: boolean; content: { text: string }[] }
      }
      const text = result.content[0]?.text ?? ''
      const note = result.content[1]?.text
      return {
        error: result.isError === true,
        text,
        json: result.isError ? {} : JSON.parse(text),
        ...(note === undefined ? {} : { note }),
      }
    }
  }
  call = await as(['read', 'create', 'update', 'publish'])
  writer = await as(['read', 'create', 'update'])
})
afterAll(async () => {
  await cms.destroy()
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {
    // Windows may still hold the SQLite file; the OS cleans temp.
  }
})

describe('changing a published document', () => {
  const LIVE = 'The published version is still on the site, without these changes'

  it('says that the published version stays, and what puts the change live', async () => {
    const { id } = (await call('create_posts', { data: { title: 'A' } })).json
    // Never published: there is nothing on the site to speak of.
    expect((await call('update_posts', { id, data: { title: 'B' } })).note).toBeUndefined()

    await call('publish_posts', { id })
    const changed = await call('update_posts', { id, data: { title: 'C' } })
    expect(changed.json).toMatchObject({ id, title: 'C', status: 'draft' })
    expect(changed.note).toBe(`Saved as a draft. ${LIVE}; publish_posts puts them live.`)
    expect(await cms.findById('posts', id as number)).toMatchObject({ title: 'B' })

    // This key has no publish_posts to point to.
    const byWriter = await writer('update_posts', { id, data: { title: 'D' } })
    expect(byWriter.note).toBe(
      `Saved as a draft. ${LIVE}; someone who may publish has to put them live.`,
    )

    await call('unpublish_posts', { id })
    expect((await call('update_posts', { id, data: { title: 'E' } })).note).toBeUndefined()
  })

  it('says nothing without versions, where the page does go off the site', async () => {
    const { id } = (await call('create_pages', { data: { title: 'A' } })).json
    await call('publish_pages', { id })
    const changed = await call('update_pages', { id, data: { title: 'B' } })
    expect(changed.json.status).toBe('draft')
    expect(changed.note).toBeUndefined()
  })

  it('says so for globals too', async () => {
    expect((await call('update_global_banner', { data: { text: 'A' } })).note).toBeUndefined()
    await call('publish_global_banner')
    expect((await call('update_global_banner', { data: { text: 'B' } })).note).toBe(
      `Saved as a draft. ${LIVE}; publish_global_banner puts them live.`,
    )
  })

  it('answers as usual when the note fails: the change is saved', async () => {
    const { id } = (await call('create_posts', { data: { title: 'A' } })).json
    const find = vi.spyOn(cms, 'findById').mockRejectedValue(new Error('gone'))
    const changed = await call('update_posts', { id, data: { title: 'B' } })
    find.mockRestore()
    expect(changed).toMatchObject({ error: false, json: { title: 'B' } })
    expect(changed.note).toBeUndefined()
  })
})

it('says what a transition saved', async () => {
  const { id } = (await call('create_tickets', { data: { title: 'T' } })).json
  const closed = await call('transition_tickets', {
    id,
    transition: 'close',
    input: { reason: 'Fixed' },
  })
  expect(closed.json).toMatchObject({ id, state: 'closed' })
  expect(closed.note).toBe(
    'The transition "close" is saved in the document\'s history with {"reason":"Fixed"}.',
  )
  const [saved] = await cms.transitionHistory('tickets', id as number)
  expect(saved).toMatchObject({ transition: 'close', input: { reason: 'Fixed' } })

  const reopened = await call('transition_tickets', { id, transition: 'reopen' })
  expect(reopened.note).toBe('The transition "reopen" is saved in the document\'s history.')
  // Refused: nothing is saved, and nothing says it was.
  const refused = await call('transition_tickets', { id, transition: 'close' })
  expect(refused).toMatchObject({ error: true })
  expect(refused.note).toBeUndefined()
})

describe('the schedule of a document', () => {
  const at = '2040-01-31T09:00:00+07:00'
  const runAt = '2040-01-31T02:00:00.000Z'

  it('is set, listed and cancelled, by the ids of the document and the job', async () => {
    // Its id differs from the job's.
    for (const title of ['A', 'B']) await call('create_posts', { data: { title } })
    const { id } = (await call('create_posts', { data: { title: 'C' } })).json
    expect((await call('list_schedule_posts', { id })).json).toEqual([])

    const set = await call('schedule_posts', { id, action: 'unpublish', at })
    expect(set.json).toMatchObject({ collection: 'posts', id, action: 'unpublish', runAt })
    const [job] = await cms.findSchedule('posts', id as number)
    expect(set.json.job).toBe(job?.id)
    expect((await call('list_schedule_posts', { id })).json).toEqual([set.json])

    // The job of another document is not this one's to cancel.
    const other = (await call('create_posts', { data: { title: 'D' } })).json.id
    const wrong = await call('cancel_schedule_posts', { id: other, job: set.json.job })
    expect(wrong).toMatchObject({
      error: true,
      text: `No job ${set.json.job} is waiting for posts ${other}; list_schedule_posts shows those that are`,
    })

    const cancelled = await call('cancel_schedule_posts', { id, job: set.json.job })
    expect(cancelled.json).toEqual({ ...set.json, state: 'cancelled' })
    expect(await cms.findSchedule('posts', id as number)).toEqual([])
    expect((await call('cancel_schedule_posts', { id, job: set.json.job })).error).toBe(true)
  })

  it('needs a key that may publish', async () => {
    const { id } = (await call('create_posts', { data: { title: 'E' } })).json
    expect((await writer('list_schedule_posts', { id })).text).toContain('Unknown tool')
    expect((await writer('cancel_schedule_posts', { id, job: 1 })).text).toContain('Unknown tool')
  })

  it('leaves the tools of a collection named like them alone', async () => {
    await call('create_schedule_posts', { data: { title: 'Mine' } })
    expect((await call('find_schedule_posts')).json).toMatchObject({ docs: [{ title: 'Mine' }] })
  })
})
