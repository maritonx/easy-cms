import { readdirSync } from 'node:fs'
import {
  type AccessArgs,
  type AuthUser,
  type CollectionAccess,
  defineConfig,
  type EasyCMS,
  type ID,
  silentLogger,
} from '@easy-cms/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, open, SECRET } from './helpers.js'

// `access.checkAfterUpdate` and `EASY_CMS_DEP011` (ADR-0089, #620).

type Check = CollectionAccess['checkAfterUpdate']
type Data = Record<string, unknown>

const user = { id: 7, email: 'a@acme.test', role: 'editor', branch: 'a' } as AuthUser
const as = { overrideAccess: false, user } as const
const ownBranch = ({ user }: { user: AuthUser | null }) =>
  user ? { branch: { equals: user.branch } } : false

const after = vi.fn()
/** What a `beforeChange` hook of `orders` does to the data. */
let hook: (data: Data) => Data = (data) => data

const setup = (check?: Check, update: CollectionAccess['update'] = ownBranch, outbox = false) =>
  open(
    defineConfig({
      secret: SECRET,
      db: db(),
      logger: silentLogger,
      outbox,
      collections: [
        {
          slug: 'orders',
          realtime: true,
          versions: true,
          access: {
            read: () => true,
            update,
            ...(check === undefined ? {} : { checkAfterUpdate: check }),
          },
          hooks: {
            beforeChange: [({ data }: { data: Data }) => hook(data)],
            afterChange: [() => after()],
          },
          fields: [
            { name: 'branch', type: 'text' },
            { name: 'note', type: 'text' },
            { name: 'tags', type: 'select', hasMany: true, options: ['open', 'vip'] },
            { name: 'lines', type: 'array', fields: [{ name: 'item', type: 'text' }] },
          ],
        },
        {
          slug: 'posts',
          drafts: true,
          versions: true,
          schedule: true,
          access: {
            read: () => true,
            update,
            ...(check === undefined ? {} : { checkAfterUpdate: check }),
          },
          fields: [
            { name: 'branch', type: 'text' },
            { name: 'title', type: 'text' },
          ],
        },
      ],
    } as never),
  ) as Promise<EasyCMS>

let emit: ReturnType<typeof vi.spyOn>
const warned = () =>
  (emit.mock.calls as unknown as [string, { code: string }][])
    .filter(([, { code }]) => code === 'EASY_CMS_DEP011')
    .map(([message]) => /"(\w+)"/.exec(message)?.[1])
beforeEach(() => {
  ;(globalThis as { [k: symbol]: Set<string> | undefined })[
    Symbol.for('easy-cms.deprecations')
  ]?.clear()
  emit = vi.spyOn(process, 'emitWarning').mockImplementation(() => {})
  after.mockClear()
  hook = (data) => data
})
afterEach(() => vi.restoreAllMocks())

const outside = { status: 403, code: 'OUTSIDE_ACCESS' }
const order = { branch: 'a', note: 'x', tags: ['open'], lines: [{ item: 'one' }, { item: 'two' }] }
const count = (cms: EasyCMS, collection: string) => cms.db.count({ collection })

describe('checkAfterUpdate: true', () => {
  it.each([false, true])(
    'refuses a change that leaves the rule, and keeps nothing (outbox %s)',
    async (outbox) => {
      const cms = await setup(true, ownBranch, outbox)
      const { id } = await cms.create('orders', order)
      if (outbox) await cms.flushOutbox()
      const before = await cms.db.findById({ collection: 'orders', id })
      const slugs = ['document-versions', 'realtime-events', ...(outbox ? ['outbox'] : [])]
      const rows = () => Promise.all(slugs.map((slug) => count(cms, slug)))
      const kept = await rows()
      after.mockClear()

      const change = { branch: 'b', note: 'y', tags: ['vip'], lines: [{ item: 'three' }] }
      await expect(cms.update('orders', id, change, as)).rejects.toMatchObject(outside)
      expect(await cms.db.findById({ collection: 'orders', id })).toEqual(before)
      expect(await rows()).toEqual(kept)
      expect(after).not.toHaveBeenCalled()

      // Inside the rule, and your own code, as before.
      await cms.update('orders', id, { note: 'y' }, as)
      expect(await cms.update('orders', id, { branch: 'b' })).toMatchObject({
        branch: 'b',
        note: 'y',
      })
      expect(warned()).toEqual([])
    },
  )

  it('takes rules only the database can answer', async () => {
    const cms = await setup(true, () => ({
      and: [
        { note: { like: 'keep' } },
        { tags: { equals: 'open' } },
        { 'lines.item': { equals: 'one' } },
      ],
    }))
    const { id } = await cms.create('orders', { ...order, note: 'to keep' })
    const change = (data: Data) => cms.update('orders', id, data as never, as)
    await expect(change({ note: 'other' })).rejects.toMatchObject(outside)
    await expect(change({ tags: ['vip'] })).rejects.toMatchObject(outside)
    await expect(change({ lines: [{ item: 'two' }] })).rejects.toMatchObject(outside)
    await change({
      note: 'keep it',
      tags: ['vip', 'open'],
      lines: [{ item: 'two' }, { item: 'one' }],
    })
  })

  it('checks what the hooks leave', async () => {
    const cms = await setup(true)
    const { id } = await cms.create('orders', order)
    hook = (data) => ({ ...data, branch: 'b' })
    await expect(cms.update('orders', id, { note: 'y' }, as)).rejects.toMatchObject(outside)
    hook = (data) => ({ ...data, branch: 'a' })
    expect(await cms.update('orders', id, { branch: 'b' }, as)).toMatchObject({ branch: 'a' })
  })

  it('rolls back only its own write in a transaction that goes on', async () => {
    const cms = await setup(true)
    const { id } = await cms.create('orders', order)
    await cms.transaction(async (tx) => {
      await tx.update('orders', id, { note: 'kept' }, as)
      await expect(tx.update('orders', id, { branch: 'b' }, as)).rejects.toMatchObject(outside)
    })
    expect(await cms.findById('orders', id)).toMatchObject({ branch: 'a', note: 'kept' })
  })

  it('checks restoring a version, and tells the REST client', async () => {
    const cms = await setup(true)
    const { id } = await cms.create('orders', { ...order, branch: 'b' })
    await cms.update('orders', id, { branch: 'a' })
    const { docs } = await cms.findVersions('orders', id)
    const first = docs.at(-1)?.id as ID
    await expect(cms.restoreVersion('orders', id, first, as)).rejects.toMatchObject(outside)
    expect(await cms.findById('orders', id)).toMatchObject({ branch: 'a' })
  })
})

describe('false and functions', () => {
  it('false hands documents over', async () => {
    const cms = await setup(false)
    const { id } = await cms.create('orders', order)
    expect(await cms.update('orders', id, { branch: 'b' }, as)).toMatchObject({ branch: 'b' })
    await expect(cms.update('orders', id, { note: 'y' }, as)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
    expect(warned()).toEqual([])
  })

  it('a function says what must match then, for a rule about the status', async () => {
    const drafts = (args: { user: AuthUser | null }) => ({
      and: [ownBranch(args), { status: { equals: 'draft' } }],
    })
    const check = vi.fn(ownBranch)
    const cms = await setup(check, drafts as never)
    const { id } = await cms.create('posts', { branch: 'a', title: 'x' })
    await expect(
      cms.update('posts', id, { branch: 'b', status: 'published' }, as),
    ).rejects.toMatchObject(outside)
    expect(await cms.update('posts', id, { status: 'published' }, as)).toMatchObject({
      status: 'published',
    })
    expect(check).toHaveBeenLastCalledWith(
      expect.objectContaining({ user, id, data: { status: 'published' } }),
    )
    const strict = await setup(true, drafts as never)
    const post = await strict.create('posts', { branch: 'a' })
    await expect(
      strict.update('posts', post.id, { status: 'published' }, as),
    ).rejects.toMatchObject(outside)
  })

  it('a function may allow or refuse, also when `update` allows everything', async () => {
    const cms = await setup(
      ({ data }: AccessArgs) => data?.note !== 'no',
      () => true,
    )
    const { id } = await cms.create('orders', order)
    await cms.update('orders', id, { branch: 'b' }, as)
    await expect(cms.update('orders', id, { note: 'no' }, as)).rejects.toMatchObject(outside)
    expect(await cms.findById('orders', id)).toMatchObject({ note: 'x' })
  })
})

describe('drafts of a published document', () => {
  const live = async (check?: Check) => {
    const cms = await setup(check)
    const { id } = await cms.create('posts', { branch: 'a', title: 'x', status: 'published' })
    return { cms, id }
  }
  const at = new Date(Date.now() + 3_600_000)

  it('are kept outside the rule, and refused when they would go live', async () => {
    const { cms, id } = await live(true)
    await cms.update('posts', id, { branch: 'b', status: 'draft' }, as)
    const publish = cms.update('posts', id, { status: 'published' }, as)
    await expect(publish).rejects.toMatchObject(outside)
    await expect(cms.unpublish('posts', id, as)).rejects.toMatchObject(outside)
    for (const action of ['publish', 'unpublish'] as const)
      await expect(cms.schedule('posts', id, { action, at }, as)).rejects.toMatchObject(outside)
    expect(await cms.findSchedule('posts', id)).toEqual([])
    expect(await cms.findById('posts', id)).toMatchObject({ branch: 'a', status: 'published' })
    // Your own code schedules what it likes.
    await cms.schedule('posts', id, { action: 'publish', at })
  })

  it('are checked while a schedule waits for them, and nothing is written', async () => {
    const { cms, id } = await live(true)
    await cms.update('posts', id, { title: 'y', status: 'draft' }, as)
    await cms.schedule('posts', id, { action: 'publish', at }, as)
    const before = await cms.db.findById({ collection: 'posts', id })
    const versions = await count(cms, 'document-versions')
    const change = { branch: 'b', status: 'draft' as const }
    await expect(cms.update('posts', id, change, as)).rejects.toMatchObject(outside)
    expect(await count(cms, 'document-versions')).toBe(versions)
    await cms.update('posts', id, { title: 'z', status: 'draft' }, as)
    expect(await cms.db.findById({ collection: 'posts', id })).toEqual(before)
    await cms.runScheduled(new Date(at.getTime() + 1000))
    expect(await cms.findById('posts', id)).toMatchObject({ branch: 'a', title: 'z' })
  })

  it('unset: scheduled as before, with the warning', async () => {
    const { cms, id } = await live()
    await cms.update('posts', id, { branch: 'b', status: 'draft' }, as)
    expect(warned()).toEqual([])
    await cms.schedule('posts', id, { action: 'publish', at }, as)
    expect(warned()).toEqual(['posts'])
  })
})

describe('EASY_CMS_DEP011', () => {
  it('unset: saves as before, and warns once for each collection', async () => {
    const cms = await setup()
    for (const collection of ['orders', 'orders', 'posts'] as const) {
      const { id } = await cms.create(collection, { branch: 'a' })
      await cms.update(collection, id, { branch: 'a' }, as)
      await cms.update(collection, id, { branch: 'c' })
      await cms.update(collection, id, { branch: 'a' })
      await cms.update(collection, id, { branch: 'b' }, as)
    }
    expect(warned()).toEqual(['orders', 'posts'])
  })

  it('says nothing about a rule it cannot answer in memory', async () => {
    const cms = await setup(undefined, () => ({
      or: [{ 'lines.item': { equals: 'one' } }, { note: { like: 'x' } }],
    }))
    const { id } = await cms.create('orders', order)
    await cms.update('orders', id, { note: 'y' }, as)
    expect(warned()).toEqual([])
  })
})

it('deletes the copies of a file that was to move to the other storage', async () => {
  const cms = (await open(
    defineConfig({
      secret: SECRET,
      db: db(),
      logger: silentLogger,
      upload: { folders: true },
      collections: [
        {
          slug: 'media',
          fields: [],
          access: { update: () => ({ alt: { equals: 'a' } }), checkAfterUpdate: true },
        },
      ],
    } as never),
  )) as unknown as EasyCMS & { cwd: string }
  const folder = await cms.create('media-folders', { name: 'Staff', private: true } as never)
  const file = { data: new TextEncoder().encode('%PDF-1.4\n'), name: 'a.pdf' }
  const doc = (await cms.upload(file, { alt: 'a' } as never)) as unknown as {
    id: ID
    filename: string
  }
  const files = () =>
    readdirSync(cms.cwd, { recursive: true })
      .map(String)
      .filter((name) => name.endsWith('.pdf'))
  const before = files()
  expect(before).toHaveLength(1)
  const admin = { overrideAccess: false, user: { ...user, role: 'admin' } } as const
  const move = (alt: string) =>
    cms.update('media', doc.id, { folder: folder.id, alt } as never, admin)
  await expect(move('b')).rejects.toMatchObject(outside)
  expect(files()).toEqual(before)
  expect(await move('a')).toMatchObject({ private: true })
  expect(files()).toHaveLength(1)
  expect(files()).not.toEqual(before)
})
