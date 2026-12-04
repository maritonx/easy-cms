import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import {
  type AdminBackups,
  type AdminStatus,
  type Config,
  createEasyCMS,
  createRestHandler,
  defineConfig,
  type RestHandler,
  silentLogger,
} from '@easy-cms/core'
import { decryptBackup } from '@easy-cms/core/internal'
import { dropMemoryDatabase, memory } from '@easy-cms/db-memory'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { DIALECT, db, open, SECRET, tempProject } from './helpers.js'

/** Backups from the admin: SQLite copies itself; Postgres (PGlite here) goes through `sqlite`. */
let cwd: string
let cms: Awaited<ReturnType<typeof open>>
let handle: RestHandler
let admin: Record<string, string>
let editor: Record<string, string>

const config = () =>
  defineConfig({
    secret: SECRET,
    db: db(),
    admin: { brand: { name: 'My Site' } },
    backups: { frequency: 'daily', at: '03:00', keep: 2, sqlite },
    collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
  })

beforeAll(async () => {
  cwd = tempProject()
  cms = await open(config(), cwd)
  handle = createRestHandler(cms)
  await cms.create('users', { email: 'admin@x.co', password: 'password123', role: 'admin' })
  await cms.create('users', { email: 'editor@x.co', password: 'password123', role: 'editor' })
  for (const title of ['One', 'Two', 'สาม']) await cms.create('posts', { title })
  const bearer = async (email: string) => ({
    authorization: `Bearer ${(await cms.auth.login({ email, password: 'password123' })).token}`,
  })
  admin = await bearer('admin@x.co')
  editor = await bearer('editor@x.co')
})
afterAll(() => cms.destroy())

const call = (path: string, method = 'GET', headers = admin) =>
  handle(new Request(`http://cms.test/api/cms/admin/backups${path}`, { method, headers }))
const list = async () => (await (await call('')).json()) as AdminBackups

/** Starts a backup and waits for it to finish. */
async function backUp() {
  const started = await call('', 'POST')
  expect(started.status).toBe(202)
  const { id } = (await started.json()) as { id: number }
  for (let i = 0; i < 400; i++) {
    const row = (await list()).backups.find((b) => b.id === id)
    if (row && (row.state === 'done' || row.state === 'failed')) return row
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('backup did not finish')
}

describe('backups in the admin', () => {
  it('backs up the whole database to a compressed SQLite file, and downloads it', async () => {
    const backup = await backUp()
    expect(backup.error).toBeNull()
    expect(backup).toMatchObject({ state: 'done', trigger: 'manual', author: 'admin@x.co' })
    expect(backup.filename).toMatch(/^my-site-\d{4}-\d{2}-\d{2}-\d{4}\.db\.gz$/)
    // Stored privately in backups/, not in uploads.
    expect(readdirSync(join(cwd, 'backups'))).toContain(backup.filename)

    const download = await call(`/${backup.id}/download`)
    expect(download.status).toBe(200)
    expect(download.headers.get('content-disposition')).toContain(String(backup.filename))
    const file = join(cwd, 'restored.db')
    writeFileSync(file, gunzipSync(new Uint8Array(await download.arrayBuffer())))
    // The file opens as a SQLite database with every post and user.
    const restored = await createEasyCMS(
      // Opened with the same table prefix as the database it was copied from.
      {
        ...config(),
        db: sqlite({ url: `file:${file}`, tablePrefix: cms.db.tablePrefix ?? 'ecms_' }),
      },
      { cwd, schema: 'skip', logger: silentLogger, scheduler: false },
    )
    try {
      expect((await restored.find('posts', { sort: 'title' })).docs.map((p) => p.title)).toEqual([
        'One',
        'Two',
        'สาม',
      ])
      expect(await restored.count('users')).toBe(2)
      // The copy was made while its own record said "running": the restored database has it as
      // done instead, so it doesn't show as running or block a new backup (409) for 30 minutes.
      const own = await restored.db.findById({ collection: 'database-backups', id: backup.id })
      expect(own).toMatchObject({ state: 'done', filename: backup.filename, error: null })
      expect(own?.finishedAt).toEqual(expect.any(String))
      const { docs: unfinished } = await restored.db.find({
        collection: 'database-backups',
        where: { state: { in: ['pending', 'running'] } },
        sort: ['id'],
        limit: 0,
        page: 1,
      })
      expect(unfinished).toEqual([])
    } finally {
      await restored.destroy()
    }
    // Who downloaded it is recorded.
    expect((await list()).backups[0]).toMatchObject({ downloadedBy: 'admin@x.co' })
  })

  it('runs one at a time, and keeps the newest', async () => {
    await backUp()
    // While one is in progress, another can't start.
    const first = await call('', 'POST')
    expect(first.status).toBe(202)
    expect((await call('', 'POST')).status).toBe(409)
    for (let i = 0; i < 400 && (await list()).backups.some((b) => b.state !== 'done'); i++)
      await new Promise((resolve) => setTimeout(resolve, 50))
    const { backups, settings } = await list()
    expect(settings).toMatchObject({ frequency: 'daily', at: '03:00', keep: 2, storage: 'local' })
    expect(backups.filter((b) => b.state === 'done')).toHaveLength(2)
    expect(readdirSync(join(cwd, 'backups'))).toHaveLength(2)
  })

  it('backs up on schedule when jobs run', async () => {
    // A run after 03:00 with no scheduled backup yet in that slot starts one. 04:00 of a day
    // that has already reached it: backups are stamped with the real time, which must be after
    // the slot (before 04:00, today's would be in the future).
    const now = new Date()
    if (now.getHours() < 4) now.setDate(now.getDate() - 1)
    now.setHours(4, 0, 0, 0)
    await cms.runJobs(now)
    for (let i = 0; i < 400; i++) {
      const scheduled = (await list()).backups.find((b) => b.trigger === 'scheduled')
      if (scheduled?.state === 'done') break
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect((await list()).backups.find((b) => b.trigger === 'scheduled')?.state).toBe('done')
    // Not again in the same slot.
    await cms.runJobs(now)
    expect((await list()).backups.filter((b) => b.trigger === 'scheduled')).toHaveLength(1)
  })

  it('makes a backup the process never started, a few minutes on, when jobs run', async () => {
    // A serverless function stopped before it could start: the record stays pending.
    const asked = new Date(Date.now() - 3 * 60_000).toISOString()
    const row = await cms.db.create({
      collection: 'database-backups',
      data: {
        state: 'pending',
        trigger: 'manual',
        filename: null,
        size: null,
        startedAt: null,
        finishedAt: null,
        error: null,
        author: null,
        downloadedBy: null,
        downloadedAt: null,
        createdAt: asked,
        updatedAt: asked,
      },
    })
    await cms.runJobs(new Date())
    const done = (await list()).backups.find((b) => b.id === row.id)
    expect(done).toMatchObject({ state: 'done' })
  })

  it('tells admins on the dashboard when the scheduled backup failed', async () => {
    const stamp = new Date().toISOString()
    await cms.db.create({
      collection: 'database-backups',
      data: {
        state: 'failed',
        trigger: 'scheduled',
        error: 'disk full',
        createdAt: stamp,
        updatedAt: stamp,
      },
    })
    const status = (await (
      await handle(new Request('http://cms.test/api/cms/admin/status', { headers: admin }))
    ).json()) as AdminStatus
    expect(status.attention).toContainEqual(
      expect.objectContaining({ id: 'backups', failed: true }),
    )
  })

  it('deletes backups with their file, for admins only', async () => {
    const done = (await list()).backups.find((b) => b.state === 'done')
    expect((await call(`/${done?.id}`, 'DELETE')).status).toBe(200)
    expect(existsSync(join(cwd, 'backups', String(done?.filename)))).toBe(false)
    expect((await call('', 'GET', editor)).status).toBe(403)
    expect((await call('', 'POST', editor)).status).toBe(403)
    expect((await call(`/${done?.id}/download`, 'GET', {})).status).toBe(401)
  })
})

describe('the scheduler on a long-running server', () => {
  /** Whether a CMS started with `config` runs scheduled jobs on its own, a minute on. */
  async function ticks(config: Config, cwd = tempProject()) {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      const started = await createEasyCMS(config, { cwd, logger: silentLogger })
      const runJobs = vi.spyOn(started, 'runJobs').mockResolvedValue({} as never)
      vi.advanceTimersByTime(60_000)
      await started.destroy()
      return runJobs.mock.calls.length > 0
    } finally {
      vi.useRealTimers()
    }
  }
  const posts = [{ slug: 'posts', fields: [{ name: 'title', type: 'text' as const }] }]

  it('starts when backups are the only scheduled thing in the config', async () => {
    const config = defineConfig({
      secret: SECRET,
      db: db(),
      backups: { frequency: 'daily', at: '03:00', keep: 7, sqlite },
      collections: posts,
    })
    expect(await ticks(config)).toBe(true)
  })

  it.runIf(DIALECT === 'sqlite')(
    'starts for a SQLite database without `backups`: admins set the schedule in Settings → Backups',
    async () => {
      expect(await ticks(defineConfig({ secret: SECRET, db: db(), collections: posts }))).toBe(true)
    },
  )

  it("doesn't start when nothing is scheduled and the database can't make backups", async () => {
    const cwd = tempProject()
    const config = defineConfig({ secret: SECRET, db: memory({ name: cwd }), collections: posts })
    try {
      expect(await ticks(config, cwd)).toBe(false)
    } finally {
      await dropMemoryDatabase(cwd)
    }
  })
})

describe('encrypted backups (backups.encryptionKey)', () => {
  it('stores them encrypted, downloads them decrypted', async () => {
    const dir = tempProject()
    const key = 'k'.repeat(16) + 'e'.repeat(16)
    const own = await open(
      defineConfig({ ...config(), backups: { sqlite, encryptionKey: key } }),
      dir,
    )
    try {
      await own.create('users', { email: 'admin@x.co', password: 'password123', role: 'admin' })
      const { token } = await own.auth.login({ email: 'admin@x.co', password: 'password123' })
      const headers = { authorization: `Bearer ${token}` }
      const ownHandle = createRestHandler(own)
      const req = (path: string, method = 'GET') =>
        ownHandle(new Request(`http://cms.test/api/cms/admin/backups${path}`, { method, headers }))
      const { id } = (await (await req('', 'POST')).json()) as { id: number }
      let filename = ''
      for (let i = 0; i < 400 && !filename; i++) {
        const row = ((await (await req('')).json()) as AdminBackups).backups.find(
          (b) => b.id === id,
        )
        if (row?.state === 'done') filename = String(row.filename)
        else await new Promise((resolve) => setTimeout(resolve, 50))
      }
      expect(filename).toMatch(/\.db\.gz\.enc$/)
      const stored = readFileSync(join(dir, 'backups', filename))
      // Not gzip, not readable.
      expect(stored.subarray(0, 8).toString()).toBe('ECMSBAK1')
      expect(() => decryptBackup(stored, 'x'.repeat(32))).toThrow(/could not be decrypted/)
      const download = await req(`/${id}/download`)
      expect(download.headers.get('content-disposition')).toContain(filename.replace(/\.enc$/, ''))
      const db = gunzipSync(new Uint8Array(await download.arrayBuffer()))
      expect(db.subarray(0, 15).toString()).toBe('SQLite format 3')
      expect(gunzipSync(decryptBackup(stored, key))).toEqual(db)
    } finally {
      await own.destroy()
    }
  })
})
