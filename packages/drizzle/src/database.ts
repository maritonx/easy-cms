import type {
  Database,
  DatabaseInitArgs,
  DatabaseTransfer,
  FindAfterArgs,
  FindArgs,
  ID,
  KeysetPage,
  MigrationKind,
  OutboxRow,
  PaginatedDocs,
  RawDocument,
  UncountedDocs,
  Where,
} from '@easy-cms/core'
import { OutsideAccessError, QueryError } from '@easy-cms/core'
import {
  and,
  asc,
  count,
  eq,
  getTableColumns,
  getTableName,
  inArray,
  type SQL,
  sql,
} from 'drizzle-orm'
import type { AnyColumn, AnyTable, Dialect, DrizzleDb, SqlRunner } from './dialect.js'
import {
  deleteDocument,
  hydrate,
  insertDocument,
  matchesRow,
  replaceDocument,
  replaceRowIn,
  toDocument,
} from './documents.js'
import { Migrator } from './migrations.js'
import { WhereBuilder } from './query.js'
import { createContext, resolvePath } from './runtime.js'
import {
  buildSchema,
  type CollectionModel,
  migrationsTableName,
  type SchemaModel,
} from './schema.js'
import { uniqueError } from './unique.js'

/** Thrown to roll back a write that was only to be checked. */
const DRY_RUN = Symbol('dry run')

export const DEFAULT_TABLE_PREFIX = 'ecms_'
export const DEFAULT_MIGRATION_DIR = 'easy-cms/migrations'

export interface DrizzleAdapterOptions {
  /** Prefix for every table Easy CMS creates. Default `ecms_`. */
  readonly tablePrefix?: string
  /** Where migration files live, relative to the project root. Default `easy-cms/migrations`. */
  readonly migrationDir?: string
}

/** A driver connection an adapter opened. */
export interface Connection {
  readonly db: DrizzleDb
  /** Connections kept for writes (`Database.writing`), when the adapter opened some. */
  readonly writeDb?: DrizzleDb | undefined
  readonly runner: SqlRunner
  /**
   * With a single-writer dialect: identifies the database (e.g. the SQLite file), so every
   * instance in this process that writes to it shares one queue.
   */
  readonly writeQueue?: string
  close(): Promise<void>
}

/** Writes in progress per single-writer database, shared by instances in this process. */
const writeQueues = new Map<string, Promise<unknown>>()

/** How long a write on Cloudflare Workers waits for the one before it, in ms. */
const WORKERS_TURN = 10_000

/**
 * The end of the write before. Workers stops a request's work once it has answered, and a write
 * stopped so never ends (or rejects, in newer runtimes): there, only so long. The database has
 * its own lock, for other copies of the Worker too.
 */
function turnAfter(before: Promise<unknown>): Promise<unknown> {
  if (globalThis.navigator?.userAgent !== 'Cloudflare-Workers') return before
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, WORKERS_TURN)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    before.then(done, done)
  })
}

/** What the copy of a backup is attached as, to write its own record (`backup(file, options)`). */
const SNAPSHOT = 'ecms_snapshot'

/**
 * Core's `BackupFileOptions`, spelled out: core 1.61.2 and older don't have the type, and npm may
 * pair this package with one.
 */
interface BackupOptions {
  readonly replace?: {
    readonly collection: string
    readonly id: ID
    readonly data: Record<string, unknown>
  }
}

/**
 * Builds the schema for the config, pushes or verifies it, and returns a `Database`.
 * Closes the connection if startup fails.
 */
export async function connectDatabase(
  dialect: Dialect,
  connection: Connection,
  args: DatabaseInitArgs,
  options: DrizzleAdapterOptions = {},
): Promise<Database> {
  const prefix = options.tablePrefix ?? DEFAULT_TABLE_PREFIX
  try {
    const schema = buildSchema(args.config, prefix, dialect)
    const migrator = new Migrator({
      dialect,
      runner: connection.runner,
      schema: dialect.unqualified ? buildSchema(args.config, prefix, dialect.unqualified) : schema,
      prefix,
      table: migrationsTableName(prefix),
      dir: resolvePath(args.cwd, options.migrationDir ?? DEFAULT_MIGRATION_DIR),
      logger: args.logger,
      interactive: args.interactive ?? false,
    })
    if (args.schema === 'push') await migrator.push()
    else if (args.schema === 'verify') await migrator.verify()
    if (dialect.name === 'postgres' && usesTrigram(args.config)) await checkCtype(connection, args)
    const countCacheMs = (args.config.countCacheSeconds ?? 5) * 1000
    return new DrizzleDatabase(dialect, connection, schema, migrator, prefix, countCacheMs)
  } catch (error) {
    await connection.close().catch(() => {})
    throw error
  }
}

class DrizzleDatabase implements Database {
  private readonly builders = new Map<string, WhereBuilder>()
  /**
   * Totals of recent paginated finds, by collection and query, for `countCacheSeconds`: counting
   * can't use an index, and many people open the same lists. Writes don't clear them (on a busy
   * site they would all the time), so a total is up to that old, on every instance alike.
   */
  private readonly counts = new Map<string, { total: Promise<number>; until: number }>()
  /** Set inside `writing`: queries there use the connections for writes. */
  private readonly writes = createContext<true>()
  /**
   * Set inside `transaction`: every query made there, by any code, runs in it. `open` turns false
   * when it ends, so work started inside and still running afterwards uses the connection again.
   * `queue` keeps its writes one after another: each is a savepoint, which must not interleave.
   */
  private readonly tx = createContext<{
    db: DrizzleDb
    open: boolean
    queue: Promise<unknown>
  }>()

  constructor(
    private readonly dialect: Dialect,
    private readonly connection: Connection,
    private readonly schema: SchemaModel,
    private readonly migrator: Migrator,
    readonly tablePrefix: string,
    private readonly countCacheMs = 0,
  ) {
    for (const [slug, model] of schema.collections) {
      this.builders.set(
        slug,
        new WhereBuilder(connection.db, dialect, model.config.drafts === true, schema.localization),
      )
    }
  }

  private get db(): DrizzleDb {
    const tx = this.tx.getStore()
    if (tx?.open) return tx.db
    const { writeDb } = this.connection
    return writeDb && this.writes.getStore() ? writeDb : this.connection.db
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    // Inside a transaction already: join it.
    if (this.tx.getStore()?.open) return fn()
    const db = this.connection.writeDb ?? this.connection.db
    return this.write(() =>
      db.transaction(async (handle: DrizzleDb) => {
        const store = { db: handle, open: true, queue: Promise.resolve() as Promise<unknown> }
        try {
          return await this.tx.run(store, fn)
        } finally {
          store.open = false
        }
      }),
    )
  }

  async query(
    strings: readonly string[],
    values: readonly unknown[],
  ): Promise<Record<string, unknown>[]> {
    const query = sql.empty()
    strings.forEach((text, i) => {
      query.append(sql.raw(text))
      // A value is always a bound parameter, never part of the SQL text.
      if (i < values.length) query.append(sql`${values[i]}`)
    })
    // May write: queued like the other writes (SQLite's single writer, a transaction's savepoints).
    return this.write(() => this.rows(query))
  }

  /** The rows a statement returns, on the connection or transaction in use. */
  private async rows(query: SQL): Promise<Record<string, unknown>[]> {
    const db = this.db
    if (this.dialect.name === 'sqlite') return (await db.all(query)) as Record<string, unknown>[]
    const result = await db.execute(query)
    return (Array.isArray(result) ? result : result.rows) as Record<string, unknown>[]
  }

  writing<T>(fn: () => Promise<T>): Promise<T> {
    return this.connection.writeDb ? this.writes.run(true, fn) : fn()
  }

  private model(slug: string): CollectionModel {
    const model = this.schema.collections.get(slug)
    if (!model) throw new QueryError(`Unknown collection "${slug}"`)
    return model
  }

  private builder(slug: string): WhereBuilder {
    return this.builders.get(slug) as WhereBuilder
  }

  private where(slug: string, where: Where | undefined) {
    return this.builder(slug).build(this.model(slug).root, where)
  }

  private async load(
    model: CollectionModel,
    rows: Record<string, unknown>[],
  ): Promise<RawDocument[]> {
    const docs = await hydrate(this.db, model.root, rows)
    return rows.map((row, i) => toDocument(row, docs[i] ?? {}, model.config.drafts === true))
  }

  async find(args: FindArgs): Promise<PaginatedDocs<RawDocument>> {
    const { model, rows } = await this.findRows(args, args.limit)
    const totalDocs =
      args.limit > 0 && (args.page > 1 || rows.length === args.limit)
        ? await this.cachedCount(args.collection, args.where)
        : (args.page - 1) * args.limit + rows.length
    const totalPages = args.limit > 0 ? Math.max(1, Math.ceil(totalDocs / args.limit)) : 1

    return {
      docs: await this.load(model, rows),
      totalDocs,
      limit: args.limit,
      page: args.page,
      totalPages,
      hasNextPage: args.page < totalPages,
      hasPrevPage: args.page > 1,
    }
  }

  async findPage(args: FindArgs): Promise<UncountedDocs<RawDocument>> {
    // One row more says whether there is a next page.
    const { model, rows } = await this.findRows(args, args.limit + 1)
    const more = rows.length > args.limit
    return {
      docs: await this.load(model, more ? rows.slice(0, args.limit) : rows),
      totalDocs: null,
      limit: args.limit,
      page: args.page,
      totalPages: null,
      hasNextPage: more,
      hasPrevPage: args.page > 1,
    }
  }

  async findAfter(args: FindAfterArgs): Promise<KeysetPage> {
    const model = this.model(args.collection)
    const builder = this.builder(args.collection)
    const keys = builder.keyset(model.root, args.sort)
    const condition = this.where(args.collection, args.where)
    const after = args.after ? builder.after(keys, args.after) : undefined
    // The row object's property for each key column, to read the last row's keys back.
    const columns = Object.entries(getTableColumns(model.root.table as never)) as [
      string,
      AnyColumn,
    ][]
    const names = keys.map(({ column }) => columns.find(([, c]) => c === column)?.[0] as string)
    const rows = (await this.db
      .select()
      .from(model.root.table)
      .where(and(condition, after))
      .orderBy(...builder.orderBy(model.root, args.sort))
      .limit(args.limit + 1)) as Record<string, unknown>[]
    const more = rows.length > args.limit
    const page = more ? rows.slice(0, args.limit) : rows
    const last = page.at(-1)
    return {
      docs: await this.load(model, page),
      hasNextPage: more,
      next: last ? names.map((name) => last[name] ?? null) : null,
    }
  }

  private async findRows(args: FindArgs, take: number) {
    const model = this.model(args.collection)
    const condition = this.where(args.collection, args.where)
    const orderBy = this.builder(args.collection).orderBy(model.root, args.sort)
    const offset = args.limit > 0 ? (args.page - 1) * args.limit : 0
    if (offset === 0) {
      let query = this.db
        .select()
        .from(model.root.table)
        .where(condition)
        .orderBy(...orderBy)
        .$dynamic()
      if (args.limit > 0) query = query.limit(take)
      return { model, rows: (await query) as Record<string, unknown>[] }
    }
    // A deferred join: the rows before the page are skipped by id alone, which an index holding
    // the sort, `id` and the filter can do without reading the table; then only the page's rows
    // are read whole.
    const table = model.root.table as AnyTable
    const columns = getTableColumns(table as never) as Record<string, AnyColumn>
    const id = columns.id as AnyColumn
    const page = this.db
      .select({ id })
      .from(table as never)
      .where(condition)
      .orderBy(...orderBy)
      .limit(take)
      .offset(offset)
      .as('page')
    const rows = await this.db
      .select(columns as never)
      .from(table as never)
      .innerJoin(page, eq(id, page.id))
      .orderBy(...orderBy)
    return { model, rows: rows as Record<string, unknown>[] }
  }

  async findById(args: { collection: string; id: ID }): Promise<RawDocument | null> {
    const [doc] = await this.findByIds({ collection: args.collection, ids: [args.id] })
    return doc ?? null
  }

  async findByIds(args: { collection: string; ids: readonly ID[] }): Promise<RawDocument[]> {
    if (args.ids.length === 0) return []
    const model = this.model(args.collection)
    const rows = (await this.db
      .select()
      .from(model.root.table)
      .where(inArray(model.root.table.id as AnyColumn, [...args.ids]))) as Record<string, unknown>[]
    return this.load(model, rows)
  }

  /** A paginated find's total, from `counts` while it is fresh. */
  private cachedCount(collection: string, where: Where | undefined): Promise<number> {
    if (this.countCacheMs <= 0) return this.count({ collection, where })
    const key = `${collection}\u0000${JSON.stringify(where ?? null)}`
    const now = Date.now()
    const cached = this.counts.get(key)
    if (cached && cached.until > now) return cached.total
    // The promise, so requests arriving together share one count.
    const total = this.count({ collection, where })
    this.counts.set(key, { total, until: now + this.countCacheMs })
    total.catch(() => this.counts.delete(key))
    return total
  }

  async count(args: {
    collection: string
    where?: Where | undefined
    max?: number | undefined
  }): Promise<number> {
    const model = this.model(args.collection)
    const where = this.where(args.collection, args.where)
    if (args.max !== undefined) {
      // Counts the rows of a subquery that stops after max + 1 of them.
      const matches = this.db
        .select({ id: model.root.table.id as AnyColumn })
        .from(model.root.table)
        .where(where)
        .limit(args.max + 1)
        .as('matches')
      const [row] = await this.db.select({ total: count() }).from(matches)
      return Number(row?.total ?? 0)
    }
    const [row] = await this.db.select({ total: count() }).from(model.root.table).where(where)
    return Number(row?.total ?? 0)
  }

  /** The sum or average of a top-level number field, in the database (ADR-0078). */
  async aggregate(args: {
    collection: string
    where?: Where | undefined
    field: string
    fn: 'sum' | 'avg'
  }): Promise<number | null> {
    const model = this.model(args.collection)
    const target = model.root.columns.find(
      (c) => c.locale === undefined && c.path.length === 1 && c.path[0] === args.field,
    )
    if (target?.field.type !== 'number')
      throw new QueryError(
        `"${args.field}" of "${args.collection}" is not a top-level number field`,
      )
    const column = model.root.table[target.column] as AnyColumn
    const value = args.fn === 'sum' ? sql`sum(${column})` : sql`avg(${column})`
    const [row] = await this.db
      .select({ value })
      .from(model.root.table)
      .where(this.where(args.collection, args.where))
    const raw = (row as { value: unknown } | undefined)?.value
    return raw === null || raw === undefined ? null : Number(raw)
  }

  /**
   * Runs a write; with a single-writer database, after the writes before it in this process are
   * done. (Other processes are waited for by the database's busy timeout.)
   */
  private write<T>(run: () => Promise<T>): Promise<T> {
    const tx = this.tx.getStore()
    if (tx?.open) {
      // In a transaction: it holds the database already; one write at a time inside it.
      const result = tx.queue.then(run)
      tx.queue = result.then(
        () => {},
        () => {},
      )
      return result
    }
    if (!this.dialect.singleWriter) return run()
    const key = this.connection.writeQueue ?? ''
    const before = writeQueues.get(key)
    const result = (before ? turnAfter(before) : Promise.resolve()).then(run)
    const settled = result.then(
      () => {},
      () => {},
    )
    writeQueues.set(key, settled)
    // Forget the queue once it is idle, so closed databases don't stay in the map.
    void settled.then(() => {
      if (writeQueues.get(key) === settled) writeQueues.delete(key)
    })
    return result
  }

  readonly outbox = true
  readonly checksAfterUpdate = true

  /** Writes the `outbox` rows of a write (the outbox's, realtime's), in its transaction. */
  private async writeOutbox(
    tx: DrizzleDb,
    outbox: OutboxRow | readonly OutboxRow[] | undefined,
    id: ID | null,
  ) {
    for (const row of [outbox ?? []].flat())
      await insertDocument(tx, this.model(row.collection).root, row.data(id), false)
  }

  async create(args: {
    collection: string
    data: Record<string, unknown>
    outbox?: OutboxRow | readonly OutboxRow[] | undefined
  }): Promise<RawDocument> {
    const model = this.model(args.collection)
    const id = await this.write<ID>(() =>
      this.db.transaction(async (tx: DrizzleDb) => {
        const id = await insertDocument(tx, model.root, args.data, model.config.drafts === true)
        await this.writeOutbox(tx, args.outbox, id)
        return id
      }),
    ).catch((error: unknown) => {
      // Two saves at once, or a value a hook set after the check: the index says it.
      throw uniqueError(model, error) ?? error
    })
    // Another request may have deleted it since: then as it was saved.
    return (await this.findById({ collection: args.collection, id })) ?? { ...args.data, id }
  }

  update(args: {
    collection: string
    id: ID
    data: Record<string, unknown>
    outbox?: OutboxRow | readonly OutboxRow[] | undefined
    after?: Where | undefined
    dryRun?: boolean | undefined
  }): Promise<RawDocument>
  update(args: {
    collection: string
    id: ID
    data: Record<string, unknown>
    where: Where
    outbox?: OutboxRow | readonly OutboxRow[] | undefined
    after?: Where | undefined
    dryRun?: boolean | undefined
  }): Promise<RawDocument | null>
  async update(args: {
    collection: string
    id: ID
    data: Record<string, unknown>
    where?: Where
    outbox?: OutboxRow | readonly OutboxRow[] | undefined
    after?: Where | undefined
    dryRun?: boolean | undefined
  }): Promise<RawDocument | null> {
    const model = this.model(args.collection)
    const condition = args.where ? this.where(args.collection, args.where) : undefined
    const after = args.after ? this.where(args.collection, args.after) : undefined
    const written = await this.write(() =>
      this.db.transaction(async (tx: DrizzleDb) => {
        const written = await replaceDocument(
          tx,
          model.root,
          args.id,
          args.data,
          model.config.drafts === true,
          condition,
        )
        // Throwing rolls it all back: this transaction is a savepoint inside `cms.transaction`.
        if (written && after && !(await matchesRow(tx, model.root, args.id, after)))
          throw new OutsideAccessError()
        if (args.dryRun) throw DRY_RUN
        if (written) await this.writeOutbox(tx, args.outbox, args.id)
        return written
      }),
    ).catch((error: unknown) => {
      if (error === DRY_RUN) return true
      throw uniqueError(model, error) ?? error
    })
    if (!written) return null
    return (await this.findById({ collection: args.collection, id: args.id })) as RawDocument
  }

  async increment(args: {
    collection: string
    id: ID
    field: string
    by: number
    min?: number | undefined
    max?: number | undefined
  }): Promise<number | null> {
    const model = this.model(args.collection)
    const target = model.root.columns.find(
      (c) => c.locale === undefined && c.path.length === 1 && c.path[0] === args.field,
    )
    if (target?.field.type !== 'number')
      throw new QueryError(
        `"${args.field}" of "${args.collection}" is not a top-level number field`,
      )
    if (!Number.isFinite(args.by)) throw new QueryError('increment: "by" must be a number')
    const column = model.root.table[target.column] as AnyColumn
    const next = sql`coalesce(${column}, 0) + ${args.by}`
    const conditions = [eq(model.root.table.id as AnyColumn, args.id)]
    if (args.min !== undefined) conditions.push(sql`${next} >= ${args.min}`)
    if (args.max !== undefined) conditions.push(sql`${next} <= ${args.max}`)
    const rows = (await this.write(() =>
      this.db
        .update(model.root.table)
        .set({ [target.column]: next })
        .where(and(...conditions))
        .returning({ value: column }),
    )) as { value: unknown }[]
    const [row] = rows
    return row ? Number(row.value) : null
  }

  async delete(args: {
    collection: string
    id: ID
    outbox?: OutboxRow | readonly OutboxRow[] | undefined
  }): Promise<void> {
    const model = this.model(args.collection)
    await this.write(() =>
      this.db.transaction(async (tx: DrizzleDb) => {
        await deleteDocument(tx, model.root, args.id)
        await this.writeOutbox(tx, args.outbox, args.id)
      }),
    )
  }

  async findGlobal(args: { slug: string }): Promise<Record<string, unknown> | null> {
    const table = this.schema.globals
    const [row] = await this.db
      .select()
      .from(table)
      .where(eq(table.slug as AnyColumn, args.slug))
    if (!row) return null
    return {
      ...(row.data as Record<string, unknown>),
      ...(row.status ? { status: row.status } : {}),
      updatedAt: row.updated_at,
    }
  }

  async updateGlobal(args: {
    slug: string
    data: Record<string, unknown>
    outbox?: OutboxRow | readonly OutboxRow[] | undefined
  }): Promise<Record<string, unknown>> {
    const { status, updatedAt, ...data } = args.data
    const table = this.schema.globals
    const values = {
      slug: args.slug,
      data,
      status: (status as string | undefined) ?? null,
      updated_at: updatedAt,
    }
    await this.write(() =>
      this.db.transaction(async (tx: DrizzleDb) => {
        await tx
          .insert(table)
          .values(values)
          .onConflictDoUpdate({ target: table.slug as AnyColumn, set: values })
        await this.writeOutbox(tx, args.outbox, null)
      }),
    )
    return (await this.findGlobal({ slug: args.slug })) as Record<string, unknown>
  }

  createMigration(args: { name: string; kind?: MigrationKind }) {
    return this.migrator.create(args.name, args.kind)
  }

  migrate() {
    return this.migrator.migrate()
  }

  migrationStatus() {
    return this.migrator.status()
  }

  get tableSchema(): string | undefined {
    return this.dialect.schema
  }

  planSchemaMove(from?: string) {
    return this.migrator.planMove(from)
  }

  get backup(): ((file: string, options?: BackupOptions) => Promise<void>) | undefined {
    const { backupSQL } = this.dialect
    if (!backupSQL) return undefined
    // Queued with writes, so the copy is a consistent point between them, and nothing else
    // writes while the copy is attached to this connection.
    return (file, options) =>
      this.write(async () => {
        const { runner } = this.connection
        await runner.query(backupSQL(file))
        const { replace } = options ?? {}
        if (!replace) return
        const model = this.model(replace.collection)
        await runner.query(`ATTACH DATABASE ? AS ${SNAPSHOT}`, [file])
        try {
          await this.db.run(
            replaceRowIn(
              SNAPSHOT,
              model.root,
              replace.id,
              replace.data,
              model.config.drafts === true,
            ),
          )
          // One file, whatever the journal mode the copy was made with.
          await runner.query(`PRAGMA ${SNAPSHOT}.journal_mode = DELETE`)
        } finally {
          await runner.query(`DETACH DATABASE ${SNAPSHOT}`)
        }
      })
  }

  get transfer(): DatabaseTransfer {
    const { tables, configHash } = this.schema
    const table = (name: string): AnyTable => {
      const found = tables[name]
      if (!found) throw new QueryError(`Unknown table "${name}"`)
      return found
    }
    /** The primary key: `id` for documents and rows, `slug` for globals. */
    const key = (t: AnyTable) => {
      const columns = getTableColumns(t) as Record<string, AnyColumn>
      return (columns.id ?? columns.slug) as AnyColumn
    }
    return {
      schemaHash: configHash,
      tables: () => Object.keys(tables),
      count: async (name) => {
        const [row] = await this.db.select({ n: count() }).from(table(name))
        return Number(row?.n ?? 0)
      },
      read: (name, offset, limit) => {
        const t = table(name)
        return this.db
          .select()
          .from(t)
          .orderBy(asc(key(t)))
          .limit(limit)
          .offset(offset)
      },
      write: async (name, rows) => {
        const t = table(name)
        // One parameter per value: stay well under SQLite's and Postgres' limits for wide tables.
        const size = Math.max(1, Math.floor(10_000 / Object.keys(getTableColumns(t)).length))
        for (let i = 0; i < rows.length; i += size) {
          const batch = rows.slice(i, i + size) as Record<string, unknown>[]
          await this.write(() => this.db.insert(t).values(batch))
        }
      },
      finish: async () => {
        const { resetSequenceSQL } = this.dialect
        if (!resetSequenceSQL) return
        for (const t of Object.values(tables)) {
          const id = (getTableColumns(t) as Record<string, AnyColumn>).id
          // Serial ids (numbers); array rows have text ids.
          if (id?.dataType === 'number')
            await this.connection.runner.query(resetSequenceSQL(getTableName(t), 'id'))
        }
      },
    }
  }

  async destroy(): Promise<void> {
    await this.connection.close()
  }
}

/** Whether a field of the config has `index: 'trigram'`, at any depth. */
function usesTrigram(config: DatabaseInitArgs['config']): boolean {
  const search = (fields: readonly unknown[]): boolean =>
    fields.some((field) => {
      const f = field as {
        index?: unknown
        fields?: unknown[]
        blocks?: { fields: unknown[] }[]
        tabs?: { fields: unknown[] }[]
      }
      return (
        f.index === 'trigram' ||
        (f.fields ? search(f.fields) : false) ||
        (f.blocks ? f.blocks.some((b) => search(b.fields)) : false) ||
        (f.tabs ? f.tabs.some((t) => search(t.fields)) : false)
      )
    })
  return [...config.collections, ...config.globals].some((c) => search(c.fields))
}

/**
 * Trigrams come from letters and digits as the database's LC_CTYPE sees them: under `C` (or
 * POSIX), Thai and other non-ASCII letters aren't letters, and the index can't find them.
 */
async function checkCtype(connection: Connection, args: DatabaseInitArgs): Promise<void> {
  try {
    const [row] = await connection.runner.query(
      'SELECT datctype FROM pg_database WHERE datname = current_database()',
    )
    const ctype = String(row?.datctype ?? '')
    if (ctype === 'C' || ctype === 'POSIX')
      args.logger.warn(
        `index: 'trigram' can't help searching Thai or other non-ASCII text in this database: its LC_CTYPE is ${ctype}. Create the database with LC_CTYPE 'C.UTF-8', 'en_US.UTF-8' or 'th_TH.UTF-8'.`,
      )
  } catch {
    // Only a hint: never stop the start for it.
  }
}
