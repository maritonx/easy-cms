import {
  type DataMigration,
  type Logger,
  type MigrationKind,
  type MigrationTransaction,
  SchemaError,
} from '@easy-cms/core'
import type { Dialect, RunInTransaction, Snapshot, SqlRunner, Statement } from './dialect.js'
import { fileExists, joinPath, listDir, makeDir, readUtf8, writeText } from './runtime.js'
import {
  type SchemaLocalization,
  type SchemaModel,
  type SchemaStatistics,
  snake,
  tableModels,
} from './schema.js'

const BREAKPOINT = '--> statement-breakpoint'
const TABLE_PARTS = [
  'columns',
  'indexes',
  'foreignKeys',
  'compositePrimaryKeys',
  'uniqueConstraints',
  'checkConstraints',
  'policies',
]

/**
 * Unions two snapshots: every table, column and index from either side.
 * Diffing prev → union → cur splits a change into "add only" and "drop only"
 * steps, so drizzle-kit never has to ask whether something was renamed.
 */
export function unionSnapshot(prev: Snapshot, cur: Snapshot): Snapshot {
  const merged = structuredClone(cur)
  for (const [name, table] of Object.entries(prev.tables ?? {}) as [string, Snapshot][]) {
    const target = merged.tables[name]
    if (!target) {
      merged.tables[name] = structuredClone(table)
      continue
    }
    for (const key of TABLE_PARTS) {
      if (!(key in table)) continue
      target[key] ??= {}
      for (const [entry, value] of Object.entries(table[key] ?? {})) {
        if (!(entry in target[key])) target[key][entry] = structuredClone(value)
      }
    }
  }
  return merged
}

/** Easy CMS's own notes, kept beside drizzle-kit's data in stored snapshots. */
const META = 'easyCms'

interface SnapshotMeta {
  readonly localization: SchemaLocalization | null
  /** Missing in snapshots from before 1.16: none were made then. */
  readonly statistics?: readonly SchemaStatistics[]
}

const metaOf = (snapshot: Snapshot): SnapshotMeta | undefined => snapshot[META]

function withoutMeta(snapshot: Snapshot): Snapshot {
  const { [META]: _, ...rest } = snapshot
  return rest
}

/** A table in a drizzle-kit snapshot (Postgres keys them by `schema.name`). */
function snapshotTable(snapshot: Snapshot, name: string): Snapshot | undefined {
  return Object.values((snapshot.tables ?? {}) as Record<string, Snapshot>).find(
    (t) => t.name === name,
  )
}

const DESTRUCTIVE = /\b(DROP TABLE|DROP COLUMN)\b|__new_/i

interface MigrationRow {
  name: string
  snapshot: string | null
  hash: string | null
}

interface MigrationFile {
  name: string
  statements: string[]
  hash: string
  snapshot: Snapshot
  /** The data step (`<name>.ts`), when there is one. */
  data: string | null
}

/** The data steps a migration can have, in the order they are looked for. */
const DATA_EXTENSIONS = ['.ts', '.mts', '.js', '.mjs']

const dataTemplate = (name: string) => `import type { DataMigration } from '@easy-cms/core'

// Runs after ${name}.sql, in the same transaction: if it throws, both are rolled back and
// \`easy-cms migrate\` stops. Values in tx.sql are bound parameters.
const migrate: DataMigration = async (tx) => {
  // const rows = await tx.sql\`SELECT id, title FROM ecms_posts WHERE summary IS NULL\`
  // for (const row of rows)
  //   await tx.sql\`UPDATE ecms_posts SET summary = \${String(row.title)} WHERE id = \${row.id}\`
}

export default migrate
`

export interface MigratorOptions {
  readonly dialect: Dialect
  readonly runner: SqlRunner
  readonly schema: SchemaModel
  readonly table: string
  readonly dir: string
  readonly logger: Logger
  readonly interactive: boolean
}

/** Name of the record that stores the schema applied by development push. */
const DEV_PUSH = 'dev'

export class Migrator {
  constructor(private readonly options: MigratorOptions) {}

  private get runner() {
    return this.options.runner
  }

  private q(name: string) {
    return this.options.dialect.name === 'postgres' ? `"${name}"` : `\`${name}\``
  }

  private async snapshotOf(schema: SchemaModel | null): Promise<Snapshot> {
    const snapshot = await this.options.dialect.snapshot(schema ? schema.tables : {})
    const meta: SnapshotMeta = {
      localization: schema?.localization ?? null,
      statistics: schema?.statistics ?? [],
    }
    return { ...snapshot, [META]: meta }
  }

  /** SQL statements that turn `prev` into `cur`, with the extensions their indexes need. */
  private async diff(prev: Snapshot, cur: Snapshot, interactive: boolean): Promise<string[]> {
    const statements = [
      ...this.statistics(prev, cur, 'drop'),
      ...(await this.changes(prev, cur, interactive)),
      ...this.statistics(prev, cur, 'create'),
    ]
    // `index: 'trigram'` on Postgres: pg_trgm is a trusted extension, which the database's owner
    // can create (Postgres 13 and later).
    return statements.some((s) => s.includes('gin_trgm_ops'))
      ? ['CREATE EXTENSION IF NOT EXISTS pg_trgm', ...statements]
      : statements
  }

  /**
   * Statistics that `cur` adds or `prev` had and `cur` doesn't, on Postgres: dropped before the
   * tables change, made after, then the tables analyzed so the planner has them at once.
   */
  private statistics(prev: Snapshot, cur: Snapshot, step: 'drop' | 'create'): string[] {
    if (this.options.dialect.name !== 'postgres') return []
    const before = metaOf(prev)?.statistics ?? []
    const after = metaOf(cur)?.statistics ?? []
    const q = (name: string) => this.q(name)
    if (step === 'drop')
      return before
        .filter((s) => !after.some((a) => a.name === s.name))
        .map((s) => `DROP STATISTICS IF EXISTS ${q(s.name)}`)
    const added = after.filter((s) => !before.some((b) => b.name === s.name))
    return [
      ...added.map(
        (s) =>
          `CREATE STATISTICS IF NOT EXISTS ${q(s.name)} (mcv) ON ${s.columns.map(q).join(', ')} FROM ${q(s.table)}`,
      ),
      ...[...new Set(added.map((s) => s.table))].map((table) => `ANALYZE ${q(table)}`),
    ]
  }

  /** Renames become drop + add unless interactive. */
  private async changes(prev: Snapshot, cur: Snapshot, interactive: boolean): Promise<string[]> {
    const { dialect } = this.options
    const moves = [
      ...this.localeMoves(prev, metaOf(prev), metaOf(cur)),
      ...this.relationMoves(prev),
    ]
    const [from, to] = [withoutMeta(prev), withoutMeta(cur)]
    if (interactive && moves.length === 0) return dialect.migration(from, to)
    // Columns are added first and dropped last, so values can move between them in the middle.
    const union = unionSnapshot(from, to)
    return [
      ...(await dialect.migration(from, union)),
      ...moves,
      ...(await dialect.migration(union, to)),
    ]
  }

  /**
   * A relationship that gets several collections (#327) keeps its values: the id moves from
   * `<field>` to `<field>_value`, with the first collection of `to` as `<field>_relation_to`
   * (list the collection it had first). Back to one collection, the values of that collection
   * stay and the others are removed, with a warning.
   */
  private relationMoves(prev: Snapshot): string[] {
    const q = (name: string) => this.q(name)
    const text = (value: string) => `'${value.replace(/'/g, "''")}'`
    const statements: string[] = []
    const lost = new Set<string>()
    for (const model of tableModels(this.options.schema)) {
      const old = snapshotTable(prev, model.name)
      if (!old) continue
      const has = (column: string) => Object.hasOwn(old.columns ?? {}, column)
      if (model.kind === 'values' && model.valueField?.type === 'relationship') {
        const to = model.valueField.to
        if (typeof to !== 'string' && !has('relation_to'))
          statements.push(
            `UPDATE ${q(model.name)} SET ${q('relation_to')} = ${text(to[0] as string)} WHERE ${q('relation_to')} IS NULL`,
          )
        if (typeof to === 'string' && has('relation_to')) {
          statements.push(
            `DELETE FROM ${q(model.name)} WHERE ${q('relation_to')} IS NULL OR ${q('relation_to')} <> ${text(to)}`,
          )
          lost.add(model.name)
        }
        continue
      }
      for (const column of model.columns) {
        const { field } = column
        if (field.type !== 'relationship') continue
        if (column.part === 'value' && typeof field.to !== 'string') {
          // `link_value` (or `link_value__en`) was `link` (`link__en`).
          const before = column.column.replace(/_value(?=__|$)/, '')
          const relationTo = column.column.replace(/_value(?=__|$)/, '_relation_to')
          if (has(column.column) || !has(before)) continue
          statements.push(
            `UPDATE ${q(model.name)} SET ${q(column.column)} = ${q(before)}, ${q(relationTo)} = ${text(field.to[0] as string)} WHERE ${q(before)} IS NOT NULL`,
          )
        } else if (column.part === undefined && typeof field.to === 'string') {
          const value = column.column.replace(/(?=__|$)/, '_value')
          const relationTo = column.column.replace(/(?=__|$)/, '_relation_to')
          if (has(column.column) || !has(value) || !has(relationTo)) continue
          statements.push(
            `UPDATE ${q(model.name)} SET ${q(column.column)} = ${q(value)} WHERE ${q(relationTo)} = ${text(field.to)}`,
          )
          lost.add(`${model.name}.${column.column}`)
        }
      }
    }
    if (lost.size > 0)
      this.options.logger.warn(
        `Links to other collections are removed from ${[...lost].join(', ')}: those relationships now have one collection.`,
      )
    return statements
  }

  /**
   * A new default locale changes which locale the plain column holds (`title` is the default
   * locale's, `title__en` another's). Moves the values so every locale keeps its own.
   * Snapshots from before 0.7 do not record the locales, so nothing can be moved for them.
   */
  private localeMoves(
    prev: Snapshot,
    before: SnapshotMeta | undefined,
    after: SnapshotMeta | undefined,
  ): string[] {
    const was = before?.localization
    const now = after?.localization
    if (!was || !now || was.defaultLocale === now.defaultLocale) return []
    const q = (name: string) => this.q(name)
    const statements: string[] = []
    for (const model of tableModels(this.options.schema)) {
      const old = snapshotTable(prev, model.name)
      if (!old) continue // a new table has nothing to move
      const has = (column: string) => Object.hasOwn(old.columns ?? {}, column)
      const keep: string[] = []
      const clear: string[] = []
      const fill: string[] = []
      for (const column of model.columns) {
        if (!column.defaultLocale || !has(column.column)) continue
        const base = column.column
        // The old default locale's values move out of the plain column…
        const moved = model.columns.find(
          (c) =>
            c.path.join('.') === column.path.join('.') &&
            c.part === column.part &&
            c.locale === was.defaultLocale,
        )
        if (moved && !has(moved.column)) keep.push(`${q(moved.column)} = ${q(base)}`)
        // …and the new default locale's move in (empty if it is a new locale).
        clear.push(`${q(base)} = NULL`)
        const incoming = `${base}__${snake(now.defaultLocale)}`
        if (has(incoming)) fill.push(`${q(base)} = ${q(incoming)}`)
      }
      // Cleared first, so unique values never clash while they move.
      for (const set of [keep, clear, fill]) {
        if (set.length > 0) statements.push(`UPDATE ${q(model.name)} SET ${set.join(', ')}`)
      }
    }
    return statements
  }

  async ensureTable() {
    await this.runner.query(this.options.dialect.migrationsTableSQL(this.options.table))
  }

  private record(
    name: string,
    hash: string | null,
    snapshot: Snapshot,
    upsert: boolean,
  ): Statement {
    const p = (n: number) => this.options.dialect.param(n)
    const table = this.q(this.options.table)
    const conflict = upsert
      ? ' ON CONFLICT(name) DO UPDATE SET hash = excluded.hash, snapshot = excluded.snapshot, applied_at = excluded.applied_at'
      : ''
    return {
      sql: `INSERT INTO ${table} (name, hash, snapshot, applied_at) VALUES (${p(1)}, ${p(2)}, ${p(3)}, ${p(4)})${conflict}`,
      params: [name, hash, JSON.stringify(snapshot), new Date().toISOString()],
    }
  }

  private async applied(): Promise<MigrationRow[]> {
    const rows = await this.runner.query(
      `SELECT name, hash, snapshot FROM ${this.q(this.options.table)} ORDER BY id`,
    )
    return rows.map((r) => ({
      name: String(r.name),
      hash: r.hash === null ? null : String(r.hash),
      snapshot: r.snapshot === null ? null : String(r.snapshot),
    }))
  }

  /**
   * The migrations applied, only reading: none when there is no migrations table yet. In
   * production the app's role may have no right to make one (#173); `migrate` makes it.
   */
  private async appliedSoFar(): Promise<MigrationRow[]> {
    try {
      return await this.applied()
    } catch (error) {
      if (isMissingTable(error)) return []
      if (isDenied(error))
        throw new SchemaError(
          `${(error as Error).message}.\n    → grant this database role its rights, at least: GRANT SELECT ON ${this.q(this.options.table)} TO <role>`,
        )
      throw error
    }
  }

  /** The schema the database is currently in, according to the migrations table. */
  private async currentSnapshot(rows: MigrationRow[]): Promise<Snapshot> {
    const last = [...rows].reverse().find((r) => r.snapshot !== null)
    return last?.snapshot ? JSON.parse(last.snapshot) : this.snapshotOf(null)
  }

  /** Development: bring the database in line with the config without migration files. */
  async push() {
    await this.ensureTable()
    const rows = await this.applied()
    const devRow = rows.find((r) => r.name === DEV_PUSH)
    if (devRow?.hash === this.options.schema.hash) return

    const prev = await this.currentSnapshot(devRow ? [devRow] : rows)
    const cur = await this.snapshotOf(this.options.schema)
    const statements = await this.diff(prev, cur, false)
    // Set up by migrations and already in line: nothing to push, and no development row, which
    // would make `migrate` refuse this database from then on.
    if (!devRow && rows.length > 0 && statements.length === 0) return
    if (!devRow && rows.length > 0) {
      this.options.logger.warn(
        `Schema push on a database set up by migrations (${statements.length} statements): \`easy-cms migrate\` refuses it from now on. Run with NODE_ENV=production to use migrations here, or migrate:create for these changes.`,
      )
    }
    if (statements.some((s) => DESTRUCTIVE.test(s))) {
      this.options.logger.warn('Schema push drops tables or columns; data in them is lost.')
    }
    try {
      await this.runner.transaction([
        ...statements.map((sql) => ({ sql })),
        this.record(DEV_PUSH, this.options.schema.hash, cur, true),
      ])
    } catch (error) {
      const hint = extensionHint(error)
      if (hint) throw new SchemaError(`${(error as Error).message}${hint}`)
      throw error
    }
    if (statements.length > 0)
      this.options.logger.info(`Schema pushed (${statements.length} statements).`)
  }

  /** Production: refuse to start when the database or migrations lag behind the config. */
  async verify() {
    const files = await this.files()
    const applied = await this.appliedSoFar()
    const appliedNames = new Set(applied.map((r) => r.name))

    const last = files.at(-1)
    if (!last) {
      // No migration files to read, e.g. on Cloudflare Workers, which has no disk (ADR-0067):
      // the database's last migration says whether it matches the config.
      // (A development push after it is ignored, as with files.)
      const latest = applied.filter((r) => r.name !== DEV_PUSH).at(-1)
      if (latest) {
        if (latest.hash === this.options.schema.hash) return
        throw new SchemaError(
          `The config changed since the database's last migration (${latest.name}).\n    → run \`easy-cms migrate:create <name>\`, then \`easy-cms migrate\``,
        )
      }
      throw new SchemaError(
        `No migrations found in ${this.options.dir}.\n    → run \`easy-cms migrate:create init\` and deploy the generated files`,
      )
    }
    const pending = files.filter((f) => !appliedNames.has(f.name))
    if (pending.length > 0) {
      throw new SchemaError(
        `${pending.length} pending migration(s): ${pending.map((f) => f.name).join(', ')}.\n    → run \`easy-cms migrate\``,
      )
    }
    if (last.hash !== this.options.schema.hash) {
      throw new SchemaError(
        'The config changed since the last migration.\n    → run `easy-cms migrate:create <name>` and deploy it',
      )
    }
  }

  /**
   * Writes a migration: the SQL for the config's changes (`changes`); an empty SQL file to write
   * yourself, which leaves the schema where the last migration left it (`empty`); or the changes
   * with a data step (`data`). `changes` writes nothing when nothing changed.
   */
  async create(
    name: string,
    kind: MigrationKind = 'changes',
  ): Promise<{ name: string; file: string; statements: string[]; dataFile?: string } | null> {
    const files = await this.files()
    const last = files.at(-1)
    const prev = last ? last.snapshot : await this.snapshotOf(null)
    const empty = kind === 'empty'
    const cur = empty ? prev : await this.snapshotOf(this.options.schema)
    const statements = empty ? [] : await this.diff(prev, cur, this.options.interactive)
    if (kind === 'changes' && statements.length === 0 && last?.hash === this.options.schema.hash)
      return null
    // An empty migration keeps the last one's schema: the config's changes still need their own.
    const hash = empty ? (last?.hash ?? null) : this.options.schema.hash

    const safeName =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'migration'
    const fullName = `${timestamp()}_${safeName}`
    await makeDir(this.options.dir)
    const file = joinPath(this.options.dir, `${fullName}.sql`)
    const header = empty
      ? `-- Easy CMS migration ${fullName} (${this.options.dialect.name})\n-- Written by hand: runs with the other migrations, in its own transaction.\n-- Separate statements with a line: ${BREAKPOINT}\n`
      : `-- Easy CMS migration ${fullName} (${this.options.dialect.name})\n-- Generated from the config; review before deploying.\n`
    await writeText(file, `${header}${statements.join(`\n${BREAKPOINT}\n`)}\n`)
    await writeText(
      joinPath(this.options.dir, `${fullName}.json`),
      `${JSON.stringify({ dialect: this.options.dialect.name, hash, snapshot: cur }, null, 2)}\n`,
    )
    if (kind !== 'data') return { name: fullName, file, statements }
    const dataFile = joinPath(this.options.dir, `${fullName}.ts`)
    await writeText(dataFile, dataTemplate(fullName))
    return { name: fullName, file, statements, dataFile }
  }

  /** What a data step gets: `sql` in the migration's transaction. */
  private transactionFor(run: RunInTransaction): MigrationTransaction {
    const p = (n: number) => this.options.dialect.param(n)
    return {
      sql: (strings, ...values) =>
        run(
          strings.reduce((text, part, i) => (i === 0 ? part : `${text}${p(i)}${part}`), ''),
          values,
        ),
    }
  }

  private async loadData(migration: MigrationFile): Promise<DataMigration | null> {
    if (!migration.data) return null
    const fn = await importDefault(migration.data)
    if (typeof fn !== 'function')
      throw new SchemaError(
        `${migration.data} has no default export function.\n    → export default async (tx) => { … }`,
      )
    return fn as DataMigration
  }

  async migrate(): Promise<string[]> {
    try {
      await this.ensureTable()
    } catch (error) {
      if (!isDenied(error)) throw error
      throw new SchemaError(
        `${(error as Error).message}.\n    → \`easy-cms migrate\` changes tables: run it as the role that owns the schema (another connection string than the app's)`,
      )
    }
    const rows = await this.applied()
    if (rows.some((r) => r.name === DEV_PUSH)) {
      throw new SchemaError(
        'This database was set up by development schema push, so migrations cannot be applied to it.\n    → run migrations against a fresh database, or reset the development database',
      )
    }
    const appliedNames = new Set(rows.map((r) => r.name))
    const pending = (await this.files()).filter((f) => !appliedNames.has(f.name))

    for (const migration of pending) {
      const data = await this.loadData(migration)
      try {
        // One transaction per migration, its data step after its SQL: a failure is rolled back
        // and not recorded.
        await this.runner.transaction([
          ...migration.statements.map((sql) => ({ sql })),
          ...(data
            ? [(run: RunInTransaction) => Promise.resolve(data(this.transactionFor(run)))]
            : []),
          this.record(migration.name, migration.hash, migration.snapshot, false),
        ])
      } catch (error) {
        throw new SchemaError(
          `Migration ${migration.name} failed and was rolled back: ${(error as Error).message}${extensionHint(error)}`,
        )
      }
      this.options.logger.info(`Applied ${migration.name}`)
    }
    return pending.map((m) => m.name)
  }

  async status(): Promise<{ name: string; applied: boolean; data: boolean }[]> {
    const appliedNames = new Set((await this.appliedSoFar()).map((r) => r.name))
    return (await this.files()).map((f) => ({
      name: f.name,
      applied: appliedNames.has(f.name),
      data: f.data !== null,
    }))
  }

  private async files(): Promise<MigrationFile[]> {
    let entries: string[]
    try {
      entries = await listDir(this.options.dir)
    } catch {
      return []
    }
    const names = entries
      .filter((e) => e.endsWith('.sql'))
      .map((e) => e.slice(0, -4))
      .sort()
    return Promise.all(
      names.map(async (name) => {
        const sqlText = await readUtf8(joinPath(this.options.dir, `${name}.sql`))
        const meta = JSON.parse(await readUtf8(joinPath(this.options.dir, `${name}.json`)))
        if (meta.dialect && meta.dialect !== this.options.dialect.name) {
          throw new SchemaError(
            `Migration ${name} was created for ${meta.dialect}, but the database is ${this.options.dialect.name}.`,
          )
        }
        const statements = sqlText
          .split(BREAKPOINT)
          .map((s) =>
            s
              .split('\n')
              .filter((line) => !line.startsWith('--'))
              .join('\n')
              .trim(),
          )
          .filter((s) => s.length > 0)
        const data =
          DATA_EXTENSIONS.map((ext) => joinPath(this.options.dir, `${name}${ext}`)).find((file) =>
            fileExists(file),
          ) ?? null
        return { name, statements, hash: meta.hash, snapshot: meta.snapshot, data }
      }),
    )
  }
}

/** The table isn't there: Postgres' `undefined_table`, or SQLite's message (it has no code for it). */
const isMissingTable = (error: unknown) =>
  (error as { code?: unknown })?.code === '42P01' ||
  /no such table/i.test((error as Error)?.message ?? '')

/** Postgres' `insufficient_privilege`: the role may not do this. */
const isDenied = (error: unknown) => (error as { code?: unknown })?.code === '42501'

function timestamp() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`
}

/**
 * A role that doesn't own the database can't create an extension (`index: 'trigram'` needs
 * pg_trgm): what to ask whoever runs it.
 */
function extensionHint(error: unknown): string {
  const match = /permission denied to create extension "([^"]+)"/.exec(
    (error as Error)?.message ?? '',
  )
  if (!match) return ''
  return `. Ask the database's owner to run, once: CREATE EXTENSION IF NOT EXISTS ${match[1]} (with SCHEMA <yours> when this role's search_path is a schema of its own).`
}

/**
 * `importDefault` of `@easy-cms/core`, looked up when used: it is new in core 1.50, and a static
 * import would stop this package from loading beside an older core (npm installs the newest
 * @easy-cms/drizzle with a pinned core).
 */
async function importDefault(file: string): Promise<unknown> {
  const internal: { importDefault?: (file: string) => Promise<unknown> } = await import(
    '@easy-cms/core/internal'
  )
  if (!internal.importDefault)
    throw new Error(
      `Loading ${file} needs @easy-cms/core 1.50 or later: upgrade every @easy-cms/* package together.`,
    )
  return internal.importDefault(file)
}
