import { SchemaError } from '@easy-cms/core'
import type { SqlRunner } from './dialect.js'

/** How long a table may be waited for: requests queue behind the wait, so it is kept short. */
const LOCK_TIMEOUT = '5s'

/** Core's `SchemaMove`, spelled out: npm may pair this package with a core that has no such type. */
export interface SchemaMovePlan {
  readonly from: string
  readonly to: string
  readonly tables: readonly string[]
  readonly others: readonly string[]
  readonly withoutPath: readonly string[]
  readonly withoutUsage: readonly string[]
  run(): Promise<void>
}

interface MoveOptions {
  readonly runner: SqlRunner
  readonly from: string
  readonly to: string
  readonly migrationsTable: string
  readonly prefix: string
  /** The tables and statistics the database's last migration has, read from schema `from`. */
  readonly owned: () => Promise<{ tables: readonly string[]; statistics: readonly string[] }>
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`

/**
 * What moving an install's tables from one Postgres schema to another would do; `null` when they
 * are in `to` already. `ALTER TABLE … SET SCHEMA` changes only the catalog, so it takes a moment
 * whatever the size, and takes the table's indexes, sequences and grants along.
 */
export async function planSchemaMove(options: MoveOptions): Promise<SchemaMovePlan | null> {
  const { runner, from, to, migrationsTable, prefix } = options
  if (from === to) throw new SchemaError(`The tables can't move from "${from}" to itself.`)
  const rows = await runner.query(
    'SELECT schemaname, tablename FROM pg_tables WHERE schemaname IN ($1, $2) AND starts_with(tablename, $3) ORDER BY tablename',
    [from, to, prefix],
  )
  const tablesIn = (schema: string) =>
    rows.filter((r) => r.schemaname === schema).map((r) => String(r.tablename))
  const [here, there] = [tablesIn(from), tablesIn(to)]
  if (!here.includes(migrationsTable)) {
    if (there.includes(migrationsTable)) return null
    throw new SchemaError(
      `No Easy CMS tables to move: neither "${from}" nor "${to}" has ${migrationsTable}.\n    → for a new install run \`easy-cms migrate\`; for tables in another schema pass --from <schema>`,
    )
  }

  const owned = await options.owned()
  const names = new Set([...owned.tables, migrationsTable])
  const tables = here.filter((t) => names.has(t))
  const taken = tables.filter((t) => there.includes(t))
  if (taken.length > 0)
    throw new SchemaError(
      `"${to}" already has ${taken.join(', ')}, so nothing was moved.\n    → use another schema, or drop those tables if nothing needs them`,
    )
  const statistics = (
    await runner.query(
      'SELECT stxname FROM pg_statistic_ext s JOIN pg_namespace n ON n.oid = s.stxnamespace WHERE nspname = $1',
      [from],
    )
  )
    .map((r) => String(r.stxname))
    .filter((name) => owned.statistics.includes(name))
  const exists =
    (await runner.query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [to])).length > 0
  const readers = await readersOf(runner, from, migrationsTable, to)

  return {
    from,
    to,
    tables,
    others: here.filter((t) => !names.has(t)),
    withoutPath: readers.filter((r) => !r.path).map((r) => r.name),
    withoutUsage: readers.filter((r) => !r.usage).map((r) => r.name),
    run: async () => {
      try {
        await runner.transaction([
          { sql: `SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'` },
          ...(exists ? [] : [{ sql: `CREATE SCHEMA ${q(to)}` }]),
          ...tables.map((t) => ({ sql: `ALTER TABLE ${q(from)}.${q(t)} SET SCHEMA ${q(to)}` })),
          // Not taken along by their table.
          ...statistics.map((s) => ({
            sql: `ALTER STATISTICS ${q(from)}.${q(s)} SET SCHEMA ${q(to)}`,
          })),
        ])
      } catch (error) {
        const { code, message } = error as { code?: unknown; message: string }
        // lock_not_available, deadlock_detected
        if (code === '55P03' || code === '40P01')
          throw new SchemaError(
            `Another query kept a table busy (${message}), so nothing was moved.\n    → run it again, at a quieter moment`,
          )
        if (code === '42501')
          throw new SchemaError(
            `${message}, so nothing was moved.\n    → run it as the role that owns the tables, which also needs CREATE on ${exists ? `schema "${to}"` : 'the database'}`,
          )
        throw error
      }
    },
  }
}

interface Reader {
  readonly name: string
  /** Its `search_path` has the new schema. */
  readonly path: boolean
  readonly usage: boolean
}

/**
 * The roles an app may connect as: those that can log in and read the tables. Superusers can read
 * everything, so of them only the tables' owner and the current one count.
 */
async function readersOf(
  runner: SqlRunner,
  from: string,
  table: string,
  to: string,
): Promise<Reader[]> {
  const rows = await runner.query(
    `SELECT r.rolname,
       CASE WHEN n.oid IS NULL THEN r.rolsuper OR r.rolname = current_user
         ELSE has_schema_privilege(r.oid, n.oid, 'USAGE') END AS usage,
       (SELECT substr(c, 13) FROM pg_db_role_setting s, unnest(s.setconfig) c
         WHERE c LIKE 'search_path=%' AND s.setrole IN (0, r.oid)
           AND s.setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
         ORDER BY s.setrole = 0, s.setdatabase = 0 LIMIT 1) AS path
     FROM pg_roles r
     JOIN pg_class t ON t.relname = $2 AND t.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = $1)
     LEFT JOIN pg_namespace n ON n.nspname = $3
     WHERE r.rolcanlogin AND has_table_privilege(r.oid, t.oid, 'SELECT')
       AND (NOT r.rolsuper OR r.oid = t.relowner OR r.rolname = current_user)
     ORDER BY r.rolname`,
    [from, table, to],
  )
  return rows.map((row) => {
    const name = String(row.rolname)
    const path = String(row.path ?? '"$user", public')
      .split(',')
      .map((s) => s.trim().replace(/^"|"$/g, ''))
      .map((s) => (s === '$user' ? name : s))
    return { name, path: path.includes(to), usage: row.usage === true }
  })
}
