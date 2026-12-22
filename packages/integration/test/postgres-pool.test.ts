import { defineConfig } from '@easy-cms/core'
import postgresJs from 'postgres'
import { describe, expect, it } from 'vitest'
import { DIALECT, db, open, rawQuery, SECRET, tableRef, tempProject } from './helpers.js'

// Through PgBouncer, pg_stat_activity shows the pooler's server connections instead.
describe.runIf(DIALECT === 'postgres' && process.env.POSTGRES_PREPARE !== 'false')(
  'Postgres connections',
  () => {
    it('are named after applicationName', async () => {
      const name = `easy-cms-test-${process.pid}`
      const config = defineConfig({
        secret: SECRET,
        db: db({ applicationName: name }),
        collections: [{ slug: 'notes', fields: [{ name: 'text', type: 'text' }] }],
      })
      const cwd = tempProject()
      const cms = await open(config, cwd)
      await cms.find('notes')
      const rows = await rawQuery(
        cwd,
        `select count(*)::int as n from pg_stat_activity where application_name = '${name}'`,
      )
      expect(rows[0]?.n).toBeGreaterThan(0)
      await cms.destroy()
    })

    // A read waiting for a lock holds the only read connection, as a slow query would.
    const blockedRead = async (writeConnections: number | undefined) => {
      const config = defineConfig({
        secret: SECRET,
        db: db({ max: 1, ...(writeConnections ? { writeConnections } : {}) }),
        collections: [
          { slug: 'notes', fields: [{ name: 'text', type: 'text' }] },
          { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
        ],
      })
      const cwd = tempProject()
      const cms = await open(config, cwd)
      const locker = postgresJs(process.env.POSTGRES_URL as string, { max: 1, onnotice: () => {} })
      let release = () => {}
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      let locked = () => {}
      const lockTaken = new Promise<void>((resolve) => {
        locked = resolve
      })
      const lock = locker.begin(async (sql) => {
        await sql.unsafe(`lock table ${tableRef(cwd, 'notes')} in access exclusive mode`)
        locked()
        await released
      })
      await lockTaken
      const read = cms.find('notes')
      await new Promise((resolve) => setTimeout(resolve, 100))
      const save = cms.create('posts', { title: 'quick' })
      const first = await Promise.race([
        save.then(() => 'save'),
        new Promise((resolve) => setTimeout(() => resolve('timeout'), 1000)),
      ])
      release()
      await Promise.all([lock, read, save])
      await locker.end()
      await cms.destroy()
      return first
    }

    it('keep some for writes with writeConnections, so saves pass a blocked read (#257)', async () => {
      expect(await blockedRead(1)).toBe('save')
      // Without them, the save waits for the read's connection.
      expect(await blockedRead(undefined)).toBe('timeout')
    })

    it('name the writeConnections after applicationName with -write', async () => {
      const name = `easy-cms-test-${process.pid}-w`
      const config = defineConfig({
        secret: SECRET,
        db: db({ applicationName: name, writeConnections: 1 }),
        collections: [{ slug: 'notes', fields: [{ name: 'text', type: 'text' }] }],
      })
      const cwd = tempProject()
      const cms = await open(config, cwd)
      await cms.find('notes')
      await cms.create('notes', { text: 'a' })
      const rows = await rawQuery(
        cwd,
        `select application_name as name, count(*)::int as n from pg_stat_activity
         where application_name in ('${name}', '${name}-write') group by 1 order by 1`,
      )
      expect(rows.map((row) => row.name)).toEqual([name, `${name}-write`])
      await cms.destroy()
    })

    // Two reads blocked by locks hold both connections; the lock on the second is let go after
    // 500 ms. Two more reads must both take that connection when it frees. With every connection
    // busy, postgres.js sends a query it doesn't need to describe first down a busy connection,
    // behind whatever runs there (a 3 s lock here). Drizzle sends queries unprepared, so
    // postgres.js describes each one with parameters first and keeps it in the pool's queue
    // instead. This keeps it so.
    it('give a query the first connection to come free, not one behind a blocked query', async () => {
      const config = defineConfig({
        secret: SECRET,
        db: db({ max: 2 }),
        collections: ['notes', 'posts', 'tags'].map((slug) => ({
          slug,
          fields: [{ name: 'text', type: 'text' }],
        })),
      })
      const cwd = tempProject()
      const cms = await open(config, cwd)
      const lockers: ReturnType<typeof postgresJs>[] = []
      const hold = async (slug: string, ms: number) => {
        const locker = postgresJs(process.env.POSTGRES_URL as string, {
          max: 1,
          onnotice: () => {},
        })
        lockers.push(locker)
        let locked = () => {}
        const lockTaken = new Promise<void>((resolve) => {
          locked = resolve
        })
        const done = locker.begin(async (sql) => {
          await sql.unsafe(`lock table ${tableRef(cwd, slug)} in access exclusive mode`)
          locked()
          await new Promise((resolve) => setTimeout(resolve, ms))
        })
        await lockTaken
        // In an object: an async function returning the promise itself would wait for it.
        return { done }
      }
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
      // As in a server running a while: both connections open, every statement prepared on
      // both. postgres.js queues only a prepared statement behind another query.
      for (const slug of ['notes', 'posts', 'tags'])
        await Promise.all([1, 2].map(() => cms.find(slug, { count: false })))
      const first = await hold('notes', 3000)
      const second = await hold('posts', 500)
      const blocked = cms.find('notes', { count: false })
      await wait(100)
      const freedSoon = cms.find('posts', { count: false })
      await wait(100)
      const started = Date.now()
      const quick = Promise.all([1, 2].map(() => cms.find('tags', { count: false })))
      const winner = await Promise.race([
        quick.then(() => 'quick'),
        wait(2000).then(() => 'timeout'),
      ])
      const took = Date.now() - started
      await Promise.all([first.done, second.done, blocked, freedSoon, quick])
      await Promise.all(lockers.map((locker) => locker.end()))
      await cms.destroy()
      expect(winner).toBe('quick')
      // About when the second lock went (500 ms after it was taken), not when the first did.
      expect(took).toBeLessThan(1000)
    })
  },
)
