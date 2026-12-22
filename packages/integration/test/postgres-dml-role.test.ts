import {
  type Config,
  createEasyCMS,
  createRestHandler,
  defineConfig,
  type Field,
  silentLogger,
} from '@easy-cms/core'
import { postgres } from '@easy-cms/db-postgres'
import postgresJs from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DIALECT, SECRET, tempProject } from './helpers.js'

// #173: `easy-cms migrate` runs as the schema's owner, the app as a role that can only read and
// write data, both set up as the docs show (Database isolation). Making the roles needs a
// superuser, which CI's pgbouncer job (POSTGRES_SCHEMA) doesn't connect as.
const url = process.env.POSTGRES_URL as string

describe.runIf(DIALECT === 'postgres' && !process.env.POSTGRES_SCHEMA)(
  'a role that can only read and write data',
  () => {
    const schema = `dml_${process.pid}`
    const owner = `${schema}_owner`
    const app = `${schema}_app`
    let admin: postgresJs.Sql

    const as = (role: string) => {
      const to = new URL(url)
      to.username = role
      to.password = 'test'
      return to.toString()
    }
    const config = (role: string, fields: Field[] = []) =>
      defineConfig({
        secret: SECRET,
        db: postgres({ url: as(role), max: 3 }),
        collections: [
          { slug: 'posts', drafts: true, fields: [{ name: 'title', type: 'text' }, ...fields] },
        ],
      })
    const TAGS: Field = { name: 'tags', type: 'select', options: ['a', 'b'], hasMany: true }
    const open = (c: Config, cwd: string, mode: 'skip' | 'verify') =>
      createEasyCMS(c, { cwd, schema: mode, scheduler: false, logger: silentLogger })

    beforeAll(async () => {
      admin = postgresJs(url, { max: 1, onnotice: () => {} })
      await admin.unsafe(`
        CREATE ROLE ${owner} LOGIN PASSWORD 'test';
        CREATE ROLE ${app} LOGIN PASSWORD 'test';
        CREATE SCHEMA ${schema} AUTHORIZATION ${owner};
        ALTER ROLE ${owner} SET search_path = ${schema};
        ALTER ROLE ${app} SET search_path = ${schema};
        GRANT USAGE ON SCHEMA ${schema} TO ${app};
        ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA ${schema}
          GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${app};
        ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} IN SCHEMA ${schema}
          GRANT USAGE ON SEQUENCES TO ${app};
      `)
    })

    afterAll(async () => {
      await admin.unsafe(`
        DROP SCHEMA IF EXISTS ${schema} CASCADE;
        DROP OWNED BY ${owner}, ${app};
        DROP ROLE ${owner}, ${app};
      `)
      await admin.end({ timeout: 5 })
    })

    it('says to migrate before there are tables, runs the app after, and never migrates', async () => {
      const cwd = tempProject()
      const tool = await open(config(owner), cwd, 'skip')
      const init = await tool.db.createMigration({ name: 'init' })

      // Nothing migrated yet: no table to read, and none made.
      await expect(open(config(app), cwd, 'verify')).rejects.toThrow(/pending migration/)
      const early = await open(config(app), cwd, 'skip')
      expect(await early.db.migrationStatus()).toEqual([
        { name: init?.name, applied: false, data: false },
      ])
      await expect(early.db.migrate()).rejects.toThrow(/run it as the role that owns the schema/)
      await early.destroy()
      expect(await admin`select 1 from pg_tables where schemaname = ${schema}`).toHaveLength(0)

      await tool.db.migrate()
      await tool.destroy()

      const cms = await open(config(app), cwd, 'verify')
      const session = await cms.auth.registerFirstUser({
        email: 'admin@example.com',
        password: 'correct horse battery',
      })
      expect((await cms.auth.verify(session.token))?.role).toBe('admin')
      const post = await cms.create('posts', { title: 'One', status: 'published' })
      await cms.update('posts', post.id, { title: 'Two' })
      expect((await cms.find('posts')).docs[0]?.title).toBe('Two')
      await cms.runJobs()
      const ready = await createRestHandler(cms)(new Request('http://cms.test/api/cms/readyz'))
      expect(await ready.json()).toEqual({
        status: 'ok',
        checks: { database: 'ok', migrations: 'ok' },
      })
      await cms.delete('posts', post.id)
      await cms.destroy()

      // A later migration's tables are granted too (ALTER DEFAULT PRIVILEGES).
      await new Promise((r) => setTimeout(r, 1100)) // names are timestamped to the second
      const next = await open(config(owner, [TAGS]), cwd, 'skip')
      await next.db.createMigration({ name: 'tags' })
      await next.db.migrate()
      await next.destroy()
      const upgraded = await open(config(app, [TAGS]), cwd, 'verify')
      const tagged = await upgraded.create('posts', {
        title: 'Three',
        tags: ['a'],
        status: 'published',
      } as never)
      expect(await upgraded.findById('posts', tagged.id)).toMatchObject({ tags: ['a'] })
      await upgraded.destroy()

      // The role really can't change tables.
      const sql = postgresJs(as(app), { max: 1, onnotice: () => {} })
      await expect(sql.unsafe('ALTER TABLE ecms_posts ADD COLUMN x text')).rejects.toThrow(
        /must be owner/,
      )
      await expect(sql.unsafe('CREATE TABLE x (id int)')).rejects.toThrow(/permission denied/)
      await sql.end({ timeout: 5 })
    })

    it('says which rights are missing when the role may not read the migrations table', async () => {
      const cwd = tempProject()
      const tool = await open(config(owner), cwd, 'skip')
      await tool.db.migrate()
      await admin.unsafe(`REVOKE SELECT ON ${schema}.ecms_migrations FROM ${app}`)
      await expect(open(config(app), cwd, 'verify')).rejects.toThrow(/GRANT SELECT/)
      await tool.destroy()
    })
  },
)
