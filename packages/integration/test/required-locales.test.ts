import { defineConfig, type EasyCMS, silentLogger } from '@easy-cms/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, open, SECRET } from './helpers.js'

// `requiredLocales` and `EASY_CMS_DEP010` (#587).

const fields = [{ name: 'title', type: 'text', required: true, localized: true }] as const
const setup = (central?: 'default' | 'all' | 'written') =>
  open(
    defineConfig({
      secret: SECRET,
      db: db(),
      logger: silentLogger,
      localization: { locales: ['en', 'th'], ...(central ? { requiredLocales: central } : {}) },
      collections: [
        { slug: 'posts', drafts: true, versions: true, schedule: true, fields },
        { slug: 'notes', fields },
        { slug: 'local', drafts: true, requiredLocales: 'written', fields },
      ],
      globals: [
        { slug: 'site', drafts: true, fields },
        { slug: 'banner', drafts: true, schedule: true, requiredLocales: 'all', fields },
      ],
    } as never),
  ) as Promise<EasyCMS>

let emit: ReturnType<typeof vi.spyOn>
const warned = () =>
  (emit.mock.calls as unknown as [string, { code: string }][])
    .filter(([, { code }]) => code === 'EASY_CMS_DEP010')
    .map(([message]) => message)
beforeEach(() => {
  ;(globalThis as { [k: symbol]: Set<string> | undefined })[
    Symbol.for('easy-cms.deprecations')
  ]?.clear()
  emit = vi.spyOn(process, 'emitWarning').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

const th = { locale: 'th' }
const fieldOf = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e) => e.errors?.map((x: { field: string }) => x.field) ?? e,
  )

describe('requiredLocales', () => {
  it('unset: publishes as before, and warns once for each collection and global', async () => {
    const cms = await setup()
    const draft = await cms.create('posts', { title: 'ก' }, th)
    expect(warned()).toEqual([])
    await cms.update('posts', draft.id, { status: 'published' }, th)
    await cms.create('posts', { title: 'ข', status: 'published' }, th)
    await cms.create('posts', { title: 'A', status: 'published' })
    expect(warned()).toHaveLength(1)
    expect(warned()[0]).toMatch(/collection "posts".*title is empty in the default locale \(en\)/)
    await cms.create('notes', { title: 'ก' }, th)
    await cms.updateGlobal('site', { title: 'ก', status: 'published' }, th)
    // They chose.
    await cms.create('local', { title: 'ก', status: 'published' }, th)
    expect(warned().map((m) => /(collection|global) "\w+"/.exec(m)?.[0])).toEqual([
      'collection "posts"',
      'collection "notes"',
      'global "site"',
    ])
  })

  it('default: refuses to publish without the default locale, whichever way', async () => {
    const cms = await setup('default')
    const draft = await cms.create('posts', { title: 'ก' }, th)
    const publish = (options?: object) =>
      fieldOf(cms.update('posts', draft.id, { status: 'published' }, options))
    expect(await publish(th)).toEqual(['title.en'])
    expect(await publish()).toEqual(['title'])
    expect(await fieldOf(cms.create('notes', { title: 'ก' }, th))).toEqual(['title.en'])
    // A draft goes on, and is published once the default locale has a value, from any locale.
    await cms.update('posts', draft.id, { title: 'A' })
    expect(await publish(th)).toBeNull()
    expect(await fieldOf(cms.create('local', { title: 'ก', status: 'published' }, th))).toBeNull()
    expect(warned()).toEqual([])
  })

  it('all: a global overrides the central setting', async () => {
    const cms = await setup('default')
    const publish = (slug: string, options?: object) =>
      fieldOf(cms.updateGlobal(slug, { title: 'A', status: 'published' }, options))
    expect(await publish('site')).toBeNull()
    expect(await publish('banner')).toEqual(['title.th'])
    await cms.updateGlobal('banner', { title: 'ก', status: 'draft' }, th)
    expect(await publish('banner')).toBeNull()
  })
})

describe('what a scheduled document lacks', () => {
  const at = new Date(Date.now() + 3_600_000)
  const publish = { action: 'publish', at } as const

  it('is what the scheduler will ask for, in the default locale without a user', async () => {
    for (const central of ['default', undefined] as const) {
      const cms = await setup(central)
      const { id } = await cms.create('posts', { title: 'ไทย' }, th)
      const { missing } = await cms.schedule('posts', id, publish)
      expect(missing?.map((e) => e.field)).toEqual(['title'])
      const later = new Date(at.getTime() + 1000)
      expect(await cms.runScheduled(later)).toEqual({ ran: 0, failed: 1 })
      expect(warned()).toEqual([])
    }
  })

  it('names the other locales, for a global too', async () => {
    const cms = await setup('default')
    await cms.updateGlobal('banner', { title: 'English' })
    const { missing } = await cms.scheduleGlobal('banner', publish)
    expect(missing?.map((e) => e.field)).toEqual(['title.th'])
    const [job] = await cms.findGlobalSchedule('banner')
    expect(job?.missing).toEqual(missing)
    await cms.updateGlobal('banner', { title: 'ไทย' }, th)
    expect((await cms.findGlobalSchedule('banner'))[0]?.missing).toBeUndefined()
  })
})
