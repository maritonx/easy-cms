import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type Config,
  createEasyCMS,
  defineConfig,
  type Field,
  type SchemaMode,
  silentLogger,
} from '@easy-cms/core'
import { postgres } from '@easy-cms/db-postgres'
import postgresJs from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DIALECT, SECRET, tempProject } from './helpers.js'

// #172: `schema` of postgres() names the schema in every query, whatever the role's search_path,
// and `easy-cms migrate:schema` moves an install made without it. Making roles needs a superuser,
// which CI's pgbouncer job (POSTGRES_SCHEMA) doesn't connect as.
const url = process.env.POSTGRES_URL as string
const TITLE: Field = { name: 'title', type: 'text', index: true }
const TAGS: Field = { name: 'tags', type: 'select', options: ['a', 'b'], hasMany: true }

describe.runIf(DIALECT === 'postgres' && !process.env.POSTGRES_SCHEMA)('the schema option', () => {
  const id = `so${process.pid}`
  const owner = `${id}_owner`
  const app = `${id}_app`
  const schemas: string[] = []
  const prefixes: string[] = []
  let admin: postgresJs.Sql

  /** Names of its own for each test: the tests share one database. */
  function names() {
    const n = schemas.length
    const [schema, prefix] = [`${id}_s${n}`, `${id}_${n}_`]
    schemas.push(schema)
    prefixes.push(prefix)
    return { schema, tablePrefix: prefix }
  }
  const as = (role: string) => {
    const to = new URL(url)
    to.username = role
    to.password = 'test'
    return to.toString()
  }
  const config = (
    db: { schema?: string; tablePrefix: string; url?: string },
    fields: Field[] = [TITLE, TAGS],
  ) =>
    defineConfig({
      secret: SECRET,
      db: postgres({ url, max: 3, ...db }),
      collections: [{ slug: 'posts', drafts: true, fields }],
    })
  const start = (c: Config, cwd: string, schema: SchemaMode) =>
    createEasyCMS(c, { cwd, schema, scheduler: false, logger: silentLogger })
  /** `schema.table` (without the prefix) of every table of an install. */
  const tables = async (prefix: string) =>
    (
      await admin`select schemaname, tablename from pg_tables where starts_with(tablename, ${prefix}) order by 1, 2`
    ).map((r) => `${r.schemaname}.${String(r.tablename).slice(prefix.length)}`)
  const schemasOf = async (prefix: string) => [
    ...new Set((await tables(prefix)).map((t) => t.split('.')[0])),
  ]
  async function installed(db: { tablePrefix: string; url?: string }, cwd: string) {
    const tool = await start(config(db), cwd, 'skip')
    await tool.db.createMigration({ name: 'init' })
    await tool.db.migrate()
    await tool.destroy()
  }

  beforeAll(async () => {
    admin = postgresJs(url, { max: 1, onnotice: () => {} })
    await admin.unsafe(
      `CREATE ROLE ${owner} LOGIN PASSWORD 'test'; CREATE ROLE ${app} LOGIN PASSWORD 'test';
       GRANT CREATE ON SCHEMA public TO ${owner};
       DO $$ BEGIN EXECUTE format('GRANT CREATE ON DATABASE %I TO ${owner}', current_database()); END $$`,
    )
  })
  afterAll(async () => {
    for (const schema of schemas) await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
    for (const prefix of prefixes)
      for (const table of await admin`select tablename from pg_tables where schemaname = 'public' and starts_with(tablename, ${prefix})`)
        await admin.unsafe(`DROP TABLE public."${table.tablename}" CASCADE`)
    await admin.unsafe(`DROP OWNED BY ${owner}, ${app}; DROP ROLE ${owner}, ${app}`)
    await admin.end({ timeout: 5 })
  })

  it('makes the schema and every table in it, from migration files that do not name it', async () => {
    const cwd = tempProject()
    const db = names()
    const tool = await start(config(db), cwd, 'skip')
    await tool.db.createMigration({ name: 'init' })
    expect(await tool.db.migrate()).toHaveLength(1)
    expect(await tool.db.migrate()).toHaveLength(0)
    await tool.destroy()
    expect(await schemasOf(db.tablePrefix)).toEqual([db.schema])

    // A later one, with a data step and SQL that names no schema either.
    await new Promise((r) => setTimeout(r, 1100)) // names are timestamped to the second
    const fields: Field[] = [TITLE, TAGS, { name: 'summary', type: 'text', index: 'trigram' }]
    const next = await start(config(db, fields), cwd, 'skip')
    const created = await next.db.createMigration({ name: 'summary', kind: 'data' })
    writeFileSync(
      created?.dataFile as string,
      `export default async (tx) => {
  await tx.sql\`INSERT INTO ${db.tablePrefix}posts (title, summary, created_at, updated_at, status) VALUES (\${'Old'}, \${'By SQL'}, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'published')\`
}\n`,
    )
    await next.db.migrate()
    await next.destroy()
    const dir = join(cwd, 'easy-cms', 'migrations')
    for (const file of readdirSync(dir))
      expect(readFileSync(join(dir, file), 'utf8')).not.toContain(db.schema)

    const cms = await start(config(db, fields), cwd, 'verify')
    const post = await cms.create('posts', { title: 'Two', tags: ['a', 'b'], status: 'published' })
    await cms.update('posts', post.id, { tags: ['b'] } as never)
    expect(await cms.findById('posts', post.id)).toMatchObject({ title: 'Two', tags: ['b'] })
    const found = await cms.find('posts', { where: { summary: { like: 'SQL' } } as never })
    expect(found.docs.map((d) => d.title)).toEqual(['Old'])
    await cms.db.transfer?.finish()
    expect((await cms.create('posts', { title: 'Three' })).id).toBe(Number(post.id) + 1)
    expect(cms.db.tableSchema).toBe(db.schema)
    await cms.destroy()
    expect(await schemasOf(db.tablePrefix)).toEqual([db.schema])
  })

  it('is made once when several instances start at the same moment', async () => {
    const { schema } = names()
    const prefixesOfEach = Array.from({ length: 5 }, () => names().tablePrefix)
    const started = await Promise.all(
      prefixesOfEach.map((tablePrefix) =>
        start(config({ schema, tablePrefix }), tempProject(), 'push'),
      ),
    )
    for (const cms of started) await cms.destroy()
    for (const prefix of prefixesOfEach) expect(await schemasOf(prefix)).toEqual([schema])
  })

  it('pushes there in development', async () => {
    const cwd = tempProject()
    const db = names()
    await (await start(config(db, [TITLE]), cwd, 'push')).destroy()
    const cms = await start(config(db), cwd, 'push')
    await cms.create('posts', { title: 'One', tags: ['a'] })
    await cms.destroy()
    expect(await schemasOf(db.tablePrefix)).toEqual([db.schema])
  })

  it('refuses to start, push or migrate while the tables are still in public', async () => {
    const cwd = tempProject()
    const db = names()
    await installed({ tablePrefix: db.tablePrefix }, cwd)
    const before = await tables(db.tablePrefix)
    await expect(start(config(db), cwd, 'verify')).rejects.toThrow(/migrate:schema/)
    await expect(start(config(db), cwd, 'push')).rejects.toThrow(/migrate:schema/)
    const tool = await start(config(db), cwd, 'skip')
    await expect(tool.db.migrate()).rejects.toThrow(/still in "public"/)
    await tool.destroy()
    expect(await tables(db.tablePrefix)).toEqual(before)
  })

  it('moves an install while the app runs on it', async () => {
    const cwd = tempProject()
    const db = names()
    const { schema, tablePrefix } = db
    await installed({ tablePrefix, url: as(owner) }, cwd)
    await admin.unsafe(`CREATE TABLE public.${tablePrefix}mine (id int)`)
    // Only this install's: ALL TABLES IN SCHEMA public takes in those of the test files running
    // beside this one, and removing the role then deadlocks with them dropping theirs.
    for (const { relname, relkind } of await admin`
      select relname, relkind from pg_class
      where relnamespace = 'public'::regnamespace and relkind in ('r', 'S') and starts_with(relname, ${tablePrefix})`)
      await admin.unsafe(
        relkind === 'S'
          ? `GRANT USAGE ON SEQUENCE public."${relname}" TO ${app}`
          : `GRANT SELECT, INSERT, UPDATE, DELETE ON public."${relname}" TO ${app}`,
      )
    const before = await tables(tablePrefix)
    const statistics = async () =>
      (
        await admin`select distinct nspname from pg_statistic_ext s join pg_namespace n on n.oid = s.stxnamespace where starts_with(stxname, ${tablePrefix})`
      ).map((r) => r.nspname)
    expect(await statistics()).toEqual(['public'])

    const tool = await start(config({ ...db, url: as(owner) }), cwd, 'skip')
    // Nothing prepared: both roles would lose the tables, the app's for good.
    const early = await tool.db.planSchemaMove?.()
    expect(early).toMatchObject({ from: 'public', to: schema, others: [`${tablePrefix}mine`] })
    expect(early?.withoutPath).toEqual(expect.arrayContaining([owner, app]))
    expect(early?.withoutUsage).toEqual([app])

    // Step 1: the new schema in the app's search_path; the app restarts.
    await admin.unsafe(
      `CREATE SCHEMA ${schema} AUTHORIZATION ${owner}; GRANT USAGE ON SCHEMA ${schema} TO ${app};
       ALTER ROLE ${app} SET search_path = ${schema}, public`,
    )
    const running = await start(config({ tablePrefix, url: as(app) }), cwd, 'verify')
    const post = await running.create('posts', {
      title: 'Before',
      tags: ['a'],
      status: 'published',
    })
    let done = false
    const traffic = (async () => {
      let n = 0
      for (; !done; n++) {
        await running.update('posts', post.id, { title: `Edit ${n}` })
        await running.find('posts')
      }
      return n
    })()

    // Step 2: the move, during requests.
    const move = await tool.db.planSchemaMove?.()
    expect(move?.withoutPath).toEqual([owner])
    expect(move?.withoutUsage).toEqual([])
    await move?.run()
    expect(await tool.db.planSchemaMove?.()).toBeNull()
    await tool.destroy()
    await new Promise((r) => setTimeout(r, 200))
    done = true
    expect(await traffic).toBeGreaterThan(0)
    await running.create('posts', { title: 'After', tags: ['b'], status: 'published' })
    await running.destroy()
    expect(await statistics()).toEqual([schema])
    expect((await tables(tablePrefix)).sort()).toEqual(
      before.map((t) => (t === 'public.mine' ? t : t.replace('public.', `${schema}.`))).sort(),
    )

    // Step 3: the config names it, and search_path no longer matters.
    await admin.unsafe(`ALTER ROLE ${app} RESET search_path`)
    const cms = await start(config({ ...db, url: as(app) }), cwd, 'verify')
    expect((await cms.find('posts', { sort: 'id' })).docs).toMatchObject(
      [
        { title: /Edit/, tags: ['a'] },
        { title: 'After', tags: ['b'] },
      ].map((d) => ({ ...d, title: expect.stringMatching(d.title) })),
    )
    await cms.destroy()
  })

  it('moves everything or nothing', async () => {
    const cwd = tempProject()
    const db = names()
    await installed({ tablePrefix: db.tablePrefix }, cwd)
    const before = await tables(db.tablePrefix)
    const tool = await start(config(db), cwd, 'skip')

    // A long transaction holds one of the tables: the move gives up instead of queueing requests.
    const busy = await admin.reserve()
    await busy.unsafe(`BEGIN; LOCK TABLE public.${db.tablePrefix}posts IN ACCESS SHARE MODE`)
    const move = await tool.db.planSchemaMove?.()
    await expect(move?.run()).rejects.toThrow(/nothing was moved/)
    await busy.unsafe('ROLLBACK')
    busy.release()
    expect(await tables(db.tablePrefix)).toEqual(before)

    // A table of that name there already.
    await admin.unsafe(
      `CREATE SCHEMA ${db.schema}; CREATE TABLE ${db.schema}.${db.tablePrefix}posts (id int)`,
    )
    await expect(tool.db.planSchemaMove?.()).rejects.toThrow(/already has/)
    await tool.destroy()

    // Another role's tables.
    const other = await start(config({ ...db, url: as(app) }), cwd, 'skip')
    await admin.unsafe(
      `DROP SCHEMA ${db.schema} CASCADE; GRANT SELECT ON public.${db.tablePrefix}migrations TO ${app}`,
    )
    const denied = await other.db.planSchemaMove?.()
    await expect(denied?.run()).rejects.toThrow(/role that owns the tables/)
    await other.destroy()
    expect(await tables(db.tablePrefix)).toEqual(before)
  })

  it('says when there is nothing to move', async () => {
    const cwd = tempProject()
    const db = names()
    const fresh = await start(config(db), cwd, 'skip')
    await expect(fresh.db.planSchemaMove?.()).rejects.toThrow(/No Easy CMS tables to move/)
    await fresh.destroy()
    const without = await start(config({ tablePrefix: db.tablePrefix }), cwd, 'skip')
    await expect(without.db.planSchemaMove?.()).rejects.toThrow(/no `schema`/)
    await without.destroy()
  })
})
