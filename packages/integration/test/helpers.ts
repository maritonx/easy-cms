import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type Config,
  createEasyCMS,
  type Database,
  type DatabaseAdapter,
  type SchemaMode,
  silentLogger,
} from '@easy-cms/core'
import { dropMemoryDatabase, memory } from '@easy-cms/db-memory'
import { type PostgresAdapterOptions, postgres } from '@easy-cms/db-postgres'
import { sqlite } from '@easy-cms/db-sqlite'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { createClient } from '@libsql/client'
import postgresJs from 'postgres'
import { afterAll, afterEach, expect, vi } from 'vitest'

/** Temp cleanup: Windows may still hold SQLite files for a moment after close; retry, then give up quietly. */
function removeTemp(path: string) {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {
    // leave it to the OS temp cleaner
  }
}

export type Dialect = 'sqlite' | 'pglite' | 'postgres' | 'memory'
export const DIALECT = (process.env.EASY_CMS_TEST_DIALECT ?? 'sqlite') as Dialect
/** SQLite, on a file or in memory (`@easy-cms/db-memory`): the same SQL. */
export const SQLITE = DIALECT === 'sqlite' || DIALECT === 'memory'
// Random-looking: in production, secrets that look like examples or patterns are refused.
export const SECRET = '9b2e7c41d8f05a63e1c4b7d92a0f6e38'

/** The Postgres schema the tables are in, when the suites run with the `schema` option. */
export const TABLE_SCHEMA = process.env.POSTGRES_TABLE_SCHEMA

/** Directories made inside a test, removed after it. */
const dirs: string[] = []
/** Directories made in `beforeAll`: a CMS opened there uses its database until the file ends. */
const fileDirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await removeProject(dir)
})
afterAll(async () => {
  for (const dir of fileDirs.splice(0)) await removeProject(dir)
})

async function removeProject(dir: string) {
  removeTemp(dir)
  if (memories.delete(dir)) await dropMemoryDatabase(dir)
}

/**
 * A fresh temporary project directory: removed after the test that made it, or, when made in
 * `beforeAll`, after the file's tests. (Removing a SQLite file a running CMS uses works until it
 * opens another connection, which then fails with SQLITE_CANTOPEN.)
 */
export function tempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), 'easy-cms-it-'))
  const inTest = expect.getState().currentTestName !== undefined
  ;(inTest ? dirs : fileDirs).push(dir)
  return dir
}

// Postgres: one database per test file, each project gets its own table prefix.
let pglite: PGlite | undefined
let server: postgresJs.Sql | undefined
const prefixes = new Map<string, string>()

function prefixFor(cwd: string): string {
  if (DIALECT === 'sqlite' || DIALECT === 'memory') return 'ecms_' // every project has its own
  let prefix = prefixes.get(cwd)
  if (!prefix) {
    prefix = `t${process.pid}_${prefixes.size}_`
    prefixes.set(cwd, prefix)
  }
  return prefix
}

afterAll(async () => {
  await pglite?.close()
  if (server) {
    // Leave the shared server clean for the next file.
    for (const prefix of prefixes.values()) {
      const tables =
        await server`select tablename from pg_tables where schemaname = current_schema() and tablename like ${`${prefix}%`}`
      for (const { tablename } of tables)
        await server.unsafe(`drop table if exists "${tablename}" cascade`)
    }
    await server.end({ timeout: 5 })
  }
})

/**
 * The database adapter under test. Each project directory gets isolated tables. `server` options
 * apply to a Postgres server only.
 */
export function db(server: Partial<PostgresAdapterOptions> = {}): DatabaseAdapter {
  return {
    // As the adapters name themselves: telemetry tells SQLite from Postgres by the name.
    name: `test-${DIALECT === 'memory' ? 'sqlite-memory' : DIALECT}`,
    init(args) {
      const tablePrefix = prefixFor(args.cwd)
      if (DIALECT === 'sqlite') return sqlite({ url: 'file:./cms.db', tablePrefix }).init(args)
      if (DIALECT === 'memory') {
        // One database per project, kept while the test runs, as a file would be.
        const database = memory({ name: args.cwd, tablePrefix }).init(args)
        memories.set(args.cwd, database)
        return database
      }
      if (DIALECT === 'pglite') {
        pglite ??= new PGlite({ extensions: { pg_trgm } })
        return postgres({ pglite, tablePrefix }).init(args)
      }
      return postgres({
        url: process.env.POSTGRES_URL as string,
        max: 3,
        // CI also runs the suites through PgBouncer in transaction mode, without prepared statements.
        prepare: process.env.POSTGRES_PREPARE !== 'false',
        // The `schema` option (ADR-0055), with a role whose search_path doesn't have it.
        ...(TABLE_SCHEMA ? { schema: TABLE_SCHEMA } : {}),
        ...server,
        tablePrefix,
      }).init(args)
    },
  }
}

/** The in-memory database of each project, for `rawQuery`. */
const memories = new Map<string, Promise<Database>>()

/** A table name as created for a project, e.g. `table(cwd, 'posts__tags')`. */
export function table(cwd: string, name: string): string {
  return `${prefixFor(cwd)}${name}`
}

/** `table()` as the CMS's own connections have to name it: with the schema when there is one. */
export function tableRef(cwd: string, name: string): string {
  return `${TABLE_SCHEMA ? `${TABLE_SCHEMA}.` : ''}${table(cwd, name)}`
}

/** Runs raw SQL against the project's database, to check what is actually stored. */
export async function rawQuery(cwd: string, sql: string): Promise<Record<string, unknown>[]> {
  if (DIALECT === 'sqlite') {
    const client = createClient({ url: `file:${join(cwd, 'cms.db')}` })
    try {
      return (await client.execute(sql)).rows as unknown as Record<string, unknown>[]
    } finally {
      client.close()
    }
  }
  if (DIALECT === 'pglite')
    return (await (pglite as PGlite).query(sql)).rows as Record<string, unknown>[]
  if (DIALECT === 'memory') {
    const database = await memories.get(cwd)
    if (!database?.query) throw new Error(`No in-memory database for ${cwd}`)
    return database.query([sql], [])
  }
  server ??= postgresJs(process.env.POSTGRES_URL as string, {
    max: 2,
    onnotice: () => {},
    // Tests name tables without the schema; the CMS under test doesn't get this.
    ...(TABLE_SCHEMA ? { connection: { search_path: `${TABLE_SCHEMA}, public` } } : {}),
  })
  return [...(await server.unsafe(sql))] as Record<string, unknown>[]
}

export async function open<const C extends Config>(
  config: C,
  cwd: string = tempProject(),
  schema: SchemaMode = 'push',
) {
  const cms = await createEasyCMS(config, { cwd, schema, logger: silentLogger })
  return Object.assign(cms, { cwd })
}

/**
 * Runs `fn` with `Date.now()` standing still. For a code of an authenticator app from one step ago,
 * the oldest the server takes: a new step starting between making it and checking it (seconds, on
 * a busy CI runner) would make it too old.
 */
export async function clockHeld<T>(fn: () => Promise<T>): Promise<T> {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  try {
    return await fn()
  } finally {
    clock.mockRestore()
  }
}
