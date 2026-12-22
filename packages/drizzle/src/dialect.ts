import type { SQL } from 'drizzle-orm'

// Drizzle's table, column and database types differ per dialect. The shared layer works with
// them structurally; each adapter supplies the dialect-specific pieces below.
// biome-ignore lint/suspicious/noExplicitAny: see above
export type AnyTable = any
// biome-ignore lint/suspicious/noExplicitAny: see above
export type AnyColumn = any
// biome-ignore lint/suspicious/noExplicitAny: see above
export type ColumnBuilder = any
// biome-ignore lint/suspicious/noExplicitAny: see above
export type IndexBuilder = any
/** A Drizzle database or transaction (libSQL, postgres.js, PGlite…). */
// biome-ignore lint/suspicious/noExplicitAny: see above
export type DrizzleDb = any

/** drizzle-kit's snapshot JSON for one dialect. */
// biome-ignore lint/suspicious/noExplicitAny: drizzle-kit does not export a stable snapshot type
export type Snapshot = Record<string, any>

export interface Statement {
  readonly sql: string
  readonly params?: readonly unknown[]
}

/** Runs one statement in a transaction and returns its rows. */
export type RunInTransaction = (
  sql: string,
  params?: readonly unknown[],
) => Promise<Record<string, unknown>[]>

/** A step of a transaction: a statement, or code that runs its own (a data migration). */
export type TransactionStep = Statement | ((run: RunInTransaction) => Promise<void>)

/** Raw SQL access for the migrations table and migration files. */
export interface SqlRunner {
  query(sql: string, params?: readonly unknown[]): Promise<Record<string, unknown>[]>
  /** Runs the steps in order in one transaction: all or nothing. */
  transaction(steps: readonly TransactionStep[]): Promise<void>
}

/** How to read a value out of a JSON element for comparing. */
export type JsonValueType = 'text' | 'number' | 'integer' | 'boolean'

/** The JSON element being tested. Paths are field names, already checked against the config. */
export interface JsonElement {
  /** A value inside the element, e.g. `['heading', 'en']`; `[]` for the element itself. */
  get(path: readonly string[], type: JsonValueType): SQL
  /** A JSON array inside the element, to test with `someElement`. */
  list(path: readonly string[]): SQL
}

/** What differs between SQL dialects. */
export interface Dialect {
  readonly name: 'sqlite' | 'postgres'
  /**
   * One writer at a time (SQLite): writes from this process wait for each other instead of
   * failing with "database is locked".
   */
  readonly singleWriter?: boolean
  /** The schema every table is named with (Postgres' `schema` option). */
  readonly schema?: string
  /**
   * With `schema`: the same dialect without it. Migration files are made with this one, so they
   * name no schema and stay as they are when it changes; `search_path` puts them in it.
   */
  readonly unqualified?: Dialect

  table(
    name: string,
    columns: Record<string, ColumnBuilder>,
    indexes: (t: Record<string, AnyColumn>) => IndexBuilder[],
  ): AnyTable
  index(name: string): { on(...columns: AnyColumn[]): IndexBuilder }
  uniqueIndex(name: string): { on(...columns: AnyColumn[]): IndexBuilder }
  /** An index for `like` on any substring (`index: 'trigram'`); without it, none is made. */
  trigramIndex?(name: string): { on(column: AnyColumn): IndexBuilder }

  /** Auto-incrementing integer primary key. */
  serial(name: string): ColumnBuilder
  text(name: string): ColumnBuilder
  integer(name: string): ColumnBuilder
  /** Floating point. */
  number(name: string): ColumnBuilder
  boolean(name: string): ColumnBuilder
  json(name: string): ColumnBuilder

  /** Case-insensitive substring match; `pattern` is already escaped and wrapped in `%`. */
  like(column: AnyColumn, pattern: string): SQL
  /**
   * True when some element of a JSON array (a column, or `JsonElement.list`) matches `condition`
   * (any element when it returns undefined). Anything but an array has no elements.
   */
  someElement(array: AnyColumn | SQL, condition: (el: JsonElement) => SQL | undefined): SQL
  /**
   * True when a JSON column contains `pattern` (Postgres `@>`, which can skip unpacking arrays).
   * Optional: without it, equality inside blocks uses `someElement`.
   */
  jsonContains?(column: AnyColumn, pattern: unknown): SQL
  /**
   * For sorting: the value at `path` in the first element that has one, stepping through the
   * nested `lists` in each element (in order) like `someElement`.
   */
  firstElementValue(
    array: AnyColumn | SQL,
    lists: readonly (readonly string[])[],
    path: readonly string[],
    type: JsonValueType,
  ): SQL
  /** SQL that copies the whole database to a file while it is in use (SQLite: `VACUUM INTO`). */
  backupSQL?(file: string): string
  /**
   * SQL that moves a serial column's sequence past its largest value, after rows were inserted
   * with their ids (Postgres). SQLite needs none: AUTOINCREMENT follows inserted ids.
   */
  resetSequenceSQL?(table: string, column: string): string
  /** Placeholder for the n-th parameter (1-based) in raw SQL. */
  param(n: number): string
  /** CREATE TABLE IF NOT EXISTS for the migrations table. */
  migrationsTableSQL(name: string): string

  /** drizzle-kit snapshot of the given tables. Loaded lazily (only dev and the CLI need it). */
  snapshot(tables: Readonly<Record<string, AnyTable>>): Promise<Snapshot>
  /** SQL statements turning one snapshot into another. May prompt about renames when interactive. */
  migration(prev: Snapshot, cur: Snapshot): Promise<string[]>
}
