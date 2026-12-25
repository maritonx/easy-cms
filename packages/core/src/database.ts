import type { ID, Where } from './access.js'
import type { ResolvedConfig } from './config.js'
import type { Logger } from './logger.js'

/** A document as stored: relationships and uploads are ids, never populated. */
export type RawDocument = Record<string, unknown> & { id: ID }

export interface PaginatedDocs<T> {
  docs: T[]
  totalDocs: number
  limit: number
  page: number
  totalPages: number
  hasNextPage: boolean
  hasPrevPage: boolean
}

/**
 * A page read with a `cursor`: the documents after the cursor, and `nextCursor` for the page after
 * them (`null` at the end). No page numbers or totals.
 */
export interface CursorDocs<T> {
  docs: T[]
  limit: number
  nextCursor: string | null
  hasNextPage: boolean
  /** Whether the cursor started after the first document. */
  hasPrevPage: boolean
  totalDocs: null
  totalPages: null
  page: null
}

/** A page read with `count: false`: no totals, which saves counting every matching document. */
export interface UncountedDocs<T> extends Omit<PaginatedDocs<T>, 'totalDocs' | 'totalPages'> {
  totalDocs: null
  totalPages: null
}

/**
 * How the adapter treats the database schema on startup.
 * - `push`: apply schema changes directly (development).
 * - `verify`: fail if migrations are pending or the config changed without a migration (production).
 * - `skip`: do nothing (used by the migration CLI).
 */
export type SchemaMode = 'push' | 'verify' | 'skip'

export interface DatabaseInitArgs {
  readonly config: ResolvedConfig
  /** Project root; relative paths (database file, migrations) resolve from here. */
  readonly cwd: string
  readonly schema: SchemaMode
  readonly logger: Logger
  /** Whether the process can prompt the user (the CLI in a terminal). */
  readonly interactive?: boolean
}

export interface FindArgs {
  readonly collection: string
  readonly where?: Where | undefined
  /** Field paths; prefix with `-` for descending. */
  readonly sort: readonly string[]
  /** `0` returns every matching document. */
  readonly limit: number
  readonly page: number
}

/** `Database.findAfter`: a find with no page, from after a row's keys. */
export interface FindAfterArgs extends Omit<FindArgs, 'page'> {
  /** The keys `findAfter` returned for the last row of the page before; `null` for the first page. */
  readonly after: readonly unknown[] | null
}

export interface KeysetPage {
  docs: RawDocument[]
  hasNextPage: boolean
  /** The keys of the last row (its sort values, then its id), to continue after; `null` when empty. */
  next: unknown[] | null
}

export interface MigrationInfo {
  readonly name: string
  readonly applied: boolean
  /** Has a data step (`<name>.ts`, from `migrate:create --data`). */
  readonly data?: boolean
}

export interface CreateMigrationResult {
  readonly name: string
  readonly file: string
  readonly statements: readonly string[]
  /** The data step to fill in (`--data`). */
  readonly dataFile?: string
}

/**
 * What a migration writes (`migrate:create`): the SQL from the config's changes (`changes`, the
 * default), an empty SQL file to write yourself (`empty`), or the changes and a `.ts` data step
 * that runs after them in the same transaction (`data`).
 */
export type MigrationKind = 'changes' | 'empty' | 'data'

/** What a data migration gets: SQL in the migration's transaction. */
export interface MigrationTransaction {
  /**
   * Runs SQL in the migration's transaction, as `cms.sql`: each value is a bound parameter.
   * Returns the rows, if any.
   */
  sql(strings: TemplateStringsArray, ...values: unknown[]): Promise<Record<string, unknown>[]>
}

/**
 * The default export of a data migration (`easy-cms/migrations/<name>.ts`): runs after the
 * migration's SQL, in the same transaction; a throw rolls both back and stops `migrate`.
 */
export type DataMigration = (tx: MigrationTransaction) => Promise<void> | void

/**
 * A row written with a document, in the same transaction (`outbox: true` in the config, and
 * collections with `realtime: true`): a write that commits leaves it, one that doesn't leaves
 * nothing. Not written when an `update` with `where` doesn't match. A write may get several, in
 * an array (since 1.47), written in their order after the document.
 */
export interface OutboxRow {
  /** The collection the row goes to. */
  readonly collection: string
  /** The row's fields, given the written document's id (`null` for a global). */
  data(id: ID | null): Record<string, unknown>
}

/** A connected database bound to one config. Returned by `DatabaseAdapter.init`. */
export interface Database {
  find(args: FindArgs): Promise<PaginatedDocs<RawDocument>>
  /**
   * A page without counting the matching documents (`find` with `count: false`): `hasNextPage`
   * from one row more. Optional: without it, `find` runs and its totals are dropped.
   */
  findPage?(args: FindArgs): Promise<UncountedDocs<RawDocument>>
  /**
   * Keyset pagination, for `find` with a `cursor`: the rows after `after` in the sort's order (with
   * `id` last). Optional: without it, cursors are refused.
   */
  findAfter?(args: FindAfterArgs): Promise<KeysetPage>
  findById(args: { collection: string; id: ID }): Promise<RawDocument | null>
  /** Documents of one collection by id, in any order. Used to populate relationships. */
  findByIds(args: { collection: string; ids: readonly ID[] }): Promise<RawDocument[]>
  /**
   * With `max`, stops after `max + 1` matches (a result above `max` means "more than `max`"), so a
   * count on a large collection doesn't read every row.
   */
  count(args: {
    collection: string
    where?: Where | undefined
    max?: number | undefined
  }): Promise<number>
  /**
   * The sum or average of a top-level number field over the documents matching `where`;
   * `null` when none has a value. Optional: without it, `cms.aggregate` says the adapter can't.
   */
  aggregate?(args: {
    collection: string
    where?: Where | undefined
    field: string
    fn: 'sum' | 'avg'
  }): Promise<number | null>
  /** `data` holds every field, `createdAt` and `updatedAt`. Runs in one transaction. */
  create(args: {
    collection: string
    data: Record<string, unknown>
    outbox?: OutboxRow | readonly OutboxRow[] | undefined
  }): Promise<RawDocument>
  /**
   * `data` holds the whole document after merging. Runs in one transaction. With `where`, only
   * when the stored document matches it at the moment of writing (compare and set): `null` when
   * it doesn't, and nothing is written.
   *
   * With `after`, the document must match that once it and its rows are written, in the same
   * transaction (a savepoint inside another): if it doesn't, everything is rolled back, `outbox`
   * included, and it throws `OutsideAccessError`. `dryRun` checks `after` and always rolls back.
   * Given only to an adapter with `checksAfterUpdate`.
   */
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
  /**
   * Adds `by` to a top-level number field in one statement, safe against concurrent calls; an
   * empty value counts as 0. With `min` / `max`, only when the result stays within them. Returns
   * the new value, or `null` when it would leave the bounds or the document is gone.
   */
  increment(args: {
    collection: string
    id: ID
    field: string
    by: number
    min?: number | undefined
    max?: number | undefined
  }): Promise<number | null>
  delete(args: {
    collection: string
    id: ID
    outbox?: OutboxRow | readonly OutboxRow[] | undefined
  }): Promise<void>
  findGlobal(args: { slug: string }): Promise<Record<string, unknown> | null>
  updateGlobal(args: {
    slug: string
    data: Record<string, unknown>
    outbox?: OutboxRow | readonly OutboxRow[] | undefined
  }): Promise<Record<string, unknown>>
  /**
   * True when `create`, `update`, `delete` and `updateGlobal` take `outbox`, rows written in
   * the same transaction. Required by `outbox: true` in the config. Without it, realtime events
   * are written right after the save instead (ADR-0070). Several rows come as an array only when
   * a config has both `outbox: true` and a collection with `realtime: true`.
   */
  readonly outbox?: boolean | undefined
  /** True when `update` takes `after` and `dryRun`. Required by `access.checkAfterUpdate`. */
  readonly checksAfterUpdate?: boolean | undefined
  /**
   * Runs `fn`, a create, update or delete with every read it makes, on connections kept for
   * writes, when the adapter has some (`writeConnections` of `postgres()`): saves then don't wait
   * behind slow reads that hold the others.
   */
  writing?<T>(fn: () => Promise<T>): Promise<T>
  /**
   * Runs `fn` in one transaction (`cms.transaction`): every query made while it runs, by any code
   * in its async context, joins it; it commits when `fn` resolves and rolls back when it throws.
   * Inside one already, `fn` joins it. Optional: without it, `cms.transaction` is refused.
   */
  transaction?<T>(fn: () => Promise<T>): Promise<T>
  /**
   * Runs raw SQL (`cms.sql`): `strings` around `values`, each value a bound parameter. In the
   * transaction when inside one. Optional: without it, `cms.sql` is refused.
   */
  query?(strings: readonly string[], values: readonly unknown[]): Promise<Record<string, unknown>[]>

  /** Writes a migration file for the difference between the config and the latest migration. `null` when nothing changed. */
  createMigration(args: {
    name: string
    kind?: MigrationKind
  }): Promise<CreateMigrationResult | null>
  /** Applies pending migrations in order, each with its data step if any. Returns the names applied. */
  migrate(): Promise<string[]>
  migrationStatus(): Promise<MigrationInfo[]>
  /**
   * Copies the database to `file` (an absolute path) while it is in use, when the database can
   * do that itself (SQLite). Others (Postgres) leave it out; use their own tools.
   */
  readonly backup?: ((file: string, options?: BackupFileOptions) => Promise<void>) | undefined
  /** Raw table access for copying a whole database to another (`easy-cms copy`). */
  readonly transfer?: DatabaseTransfer | undefined
  /** The prefix of its tables (`tablePrefix`), so a copy (a backup) can use the same. */
  readonly tablePrefix?: string | undefined
  /**
   * The Postgres schema its tables are in, when the config names one (`schema` of `postgres()`):
   * raw SQL then has to name it (`"easy_cms"."ecms_posts"`), whatever the role's `search_path`.
   */
  readonly tableSchema?: string | undefined
  /**
   * What moving an existing install's tables from schema `from` (default `public`) into
   * `tableSchema` would do (`easy-cms migrate:schema`). `null` when they are there already.
   * Only with a `tableSchema`.
   */
  planSchemaMove?(from?: string): Promise<SchemaMove | null>

  destroy(): Promise<void>
}

/** An install's tables about to move to another Postgres schema (`Database.planSchemaMove`). */
export interface SchemaMove {
  readonly from: string
  readonly to: string
  /** The tables that move: those the database's last migration has, and the migrations table. */
  readonly tables: readonly string[]
  /** Other tables starting with the prefix (yours, or a plugin's of before): they stay. */
  readonly others: readonly string[]
  /**
   * Roles that can read the tables but whose `search_path` doesn't have `to`: an app connected as
   * one of them, still without `schema` in its config, would lose the tables.
   */
  readonly withoutPath: readonly string[]
  /** Roles that can read the tables but have no `USAGE` on `to`: they would lose them for good. */
  readonly withoutUsage: readonly string[]
  /** Moves them in one transaction, making the schema when there is none. */
  run(): Promise<void>
}

/** How `Database.backup()` writes its copy. */
export interface BackupFileOptions {
  /**
   * A document written differently in the copy than it is in the database: the backup's own
   * record, which is running while the copy is made, goes into the copy as done. Its top-level
   * fields are replaced, as `update()` would; arrays and other child rows stay as they are.
   */
  readonly replace?: {
    readonly collection: string
    readonly id: ID
    readonly data: Record<string, unknown>
  }
}

/**
 * Reads and writes stored rows as they are, ids and hidden fields included, bypassing validation
 * and hooks. Only for moving a database: `copyDatabase()`.
 */
export interface DatabaseTransfer {
  /**
   * Identifies the tables and columns the config produces, the same for every database kind.
   * Two databases can be copied into each other when their hashes match.
   */
  readonly schemaHash: string
  /** Every table, in an order that is safe to write. */
  tables(): string[]
  count(table: string): Promise<number>
  /** Rows in a stable order (by primary key), `offset` and `limit` for batches. */
  read(table: string, offset: number, limit: number): Promise<Record<string, unknown>[]>
  write(table: string, rows: readonly Record<string, unknown>[]): Promise<void>
  /** After all writes, e.g. moves id sequences past the copied ids so new documents fit. */
  finish(): Promise<void>
}

/** What `sqlite()` / `postgres()` return and what `config.db` holds. */
/** The version of the adapter interfaces (database, storage, email, sign-in providers). */
export const ADAPTER_API_VERSION = 1

export interface DatabaseAdapter {
  readonly name: string
  /**
   * The adapter interface it is written for (`ADAPTER_API_VERSION`); Easy CMS refuses another.
   * Leave it out to skip the check.
   */
  readonly apiVersion?: number
  init(args: DatabaseInitArgs): Promise<Database>
  /** Hints for bundlers (Nitro, Next.js output tracing) about files static analysis cannot find. */
  readonly bundle?: BundleHints
  /**
   * The SQLite adapter backups are copied into when the database can't copy itself to a file,
   * e.g. a remote libSQL (Turso) database. `backups.sqlite` wins.
   */
  readonly backupAdapter?: (options: { url: string; tablePrefix?: string }) => DatabaseAdapter
  /**
   * The local files the database keeps locks on while it is open (a SQLite file, its -wal and
   * -shm), for a database at `cwd`. A dev server must not open them in the same process: closing
   * any descriptor of a file drops every POSIX lock the process holds on it, the database's too.
   */
  readonly lockedFiles?: (cwd: string) => readonly string[]
}

export interface BundleHints {
  /** Absolute paths of files to ship with the server build, e.g. native binaries loaded dynamically. */
  readonly traceInclude: readonly string[]
}
