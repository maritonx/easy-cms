import { createRestHandler, defineConfig } from '@easy-cms/core'
import postgresJs from 'postgres'
import { describe, expect, it } from 'vitest'
import { DIALECT, db, open, SECRET, tableRef, tempProject } from './helpers.js'

// A save through the REST API looks up its session before it saves. With `writeConnections`, that
// lookup must not wait for a read connection either (#257 kept only the save itself apart).
describe.runIf(DIALECT === 'postgres')('A save through REST, with writeConnections', () => {
  it('looks up its session on the connections for writes, past a blocked read', async () => {
    const config = defineConfig({
      secret: SECRET,
      db: db({ max: 1, writeConnections: 1 }),
      collections: [
        { slug: 'notes', fields: [{ name: 'text', type: 'text' }] },
        { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
      ],
    })
    const cwd = tempProject()
    const cms = await open(config, cwd)
    const handle = createRestHandler(cms)
    await cms.create('users', { email: 'ed@x.co', password: 'password123', role: 'editor' })
    const { token } = await cms.auth.login({ email: 'ed@x.co', password: 'password123' })
    const post = await cms.create('posts', { title: 'before' })
    const request = (method: string, body?: unknown) =>
      handle(
        new Request(`http://cms.test/api/cms/posts/${post.id}`, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            ...(body ? { 'content-type': 'application/json' } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
      )

    // A read waiting for a lock holds the only read connection, as a slow query would.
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

    const save = request('PATCH', { title: 'after' })
    const first = await Promise.race([
      save.then((response) => response.status),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), 1000)),
    ])
    // A read through REST still uses the read connections, and waits.
    const get = request('GET')
    const firstGet = await Promise.race([
      get.then((response) => response.status),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), 300)),
    ])
    release()
    await Promise.all([lock, read, save, get])
    await locker.end()
    await cms.destroy()
    expect(first).toBe(200)
    expect(firstGet).toBe('timeout')
  })
})
