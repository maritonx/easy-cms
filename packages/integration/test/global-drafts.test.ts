import { createEasyCMS, createRestHandler, defineConfig, silentLogger } from '@easy-cms/core'
import { describe, expect, it, vi } from 'vitest'
import { db, SECRET, tempProject } from './helpers.js'

const fields = [
  { name: 'name', type: 'text' },
  { name: 'theme', type: 'text', defaultValue: 'light' },
] as const

const config = defineConfig({
  secret: SECRET,
  db: db(),
  collections: [],
  globals: [
    { slug: 'site', drafts: true, access: { read: () => true }, fields },
    { slug: 'banner', drafts: true, versions: true, access: { read: () => true }, fields },
    { slug: 'footer', access: { read: () => true }, fields },
  ],
})

async function start() {
  const warn = vi.fn()
  const cms = await createEasyCMS(config, {
    cwd: tempProject(),
    schema: 'push',
    logger: { ...silentLogger, warn },
  })
  const handle = createRestHandler(cms)
  const visitor = async (slug: string, query = '') =>
    (await (
      await handle(new Request(`http://cms.test/api/cms/globals/${slug}${query}`))
    ).json()) as {
      name: string | null
      theme: string
      status?: string
      updatedAt: string | null
    }
  const hidden = () => warn.mock.calls.filter(([message]) => String(message).includes('is a draft'))
  return { cms, visitor, hidden }
}

/** What a global that was never saved reads as: its defaults. */
const EMPTY = { name: null, theme: 'light', status: 'draft', updatedAt: null }

describe('drafts of globals stay hidden', () => {
  for (const slug of ['site', 'banner'] as const) {
    it(`until published, and again once unpublished (${slug})`, async () => {
      const { cms, visitor } = await start()
      await cms.updateGlobal(slug, { name: 'Secret', theme: 'dark' })
      expect(await visitor(slug)).toEqual(EMPTY)
      expect(await visitor(slug, '?draft=true')).toEqual(EMPTY)
      expect(await cms.findGlobal(slug)).toEqual(EMPTY)
      expect(await cms.findGlobal(slug, { draft: true })).toMatchObject({
        name: 'Secret',
        status: 'draft',
      })

      await cms.updateGlobal(slug, { status: 'published' })
      expect(await visitor(slug)).toMatchObject({ name: 'Secret', theme: 'dark' })

      await cms.unpublishGlobal(slug)
      expect(await visitor(slug)).toEqual(EMPTY)
      expect((await cms.findGlobal(slug, { draft: true })).name).toBe('Secret')
      await cms.destroy()
    })
  }

  it('from site members, who may ask for drafts but never get them', async () => {
    const { cms } = await start()
    await cms.updateGlobal('site', { name: 'Secret' })
    const user = { id: 1, email: 'm@x.co', role: 'member', member: true } as never
    const read = { user, overrideAccess: false, draft: true } as const
    expect(await cms.findGlobal('site', read)).toEqual(EMPTY)
    await cms.destroy()
  })

  it('without versions a draft of a published global takes it off the site', async () => {
    const { cms, visitor } = await start()
    await cms.updateGlobal('site', { name: 'Live', status: 'published' })
    await cms.updateGlobal('site', { name: 'Next', status: 'draft' })
    expect(await visitor('site')).toEqual(EMPTY)
    // With versions there are two copies: the published one stays.
    await cms.updateGlobal('banner', { name: 'Live', status: 'published' })
    await cms.updateGlobal('banner', { name: 'Next', status: 'draft' })
    expect((await visitor('banner')).name).toBe('Live')
    await cms.destroy()
  })

  it('still shows what was saved before the global had drafts, and globals without drafts', async () => {
    const { cms, visitor, hidden } = await start()
    const updatedAt = new Date().toISOString()
    await cms.db.updateGlobal({ slug: 'site', data: { name: 'Before drafts', updatedAt } })
    expect((await visitor('site')).name).toBe('Before drafts')
    await cms.updateGlobal('footer', { name: 'Footer' })
    expect((await visitor('footer')).name).toBe('Footer')
    expect(hidden()).toHaveLength(0)
    await cms.destroy()
  })

  it('says once in the log which global is hidden, and how to publish it', async () => {
    const { cms, visitor, hidden } = await start()
    await visitor('site') // Never saved: nothing is hidden.
    await cms.updateGlobal('site', { name: 'Secret' })
    await cms.findGlobal('site', { draft: true })
    expect(hidden()).toHaveLength(0)
    await visitor('site')
    await visitor('site')
    expect(hidden()).toHaveLength(1)
    expect(hidden()[0]?.[0]).toMatch(/global "site" is a draft.*[Pp]ublish/)
    expect(hidden()[0]?.[0]).not.toContain('Secret')
    await cms.destroy()
  })
})
