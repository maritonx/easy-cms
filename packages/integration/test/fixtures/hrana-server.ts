import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

// SQLite over HTTP, as Turso and sqld serve it (Hrana 2, JSON), for a Worker in a test: only what
// @libsql/client sends for statements and batches, and with a delay a test chooses.

type Value =
  | { type: 'null' }
  | { type: 'integer' | 'text'; value: string }
  | { type: 'float'; value: number }
  | { type: 'blob'; base64: string }
interface Stmt {
  sql?: string
  sql_id?: number
  args?: Value[]
}
interface Condition {
  type: 'ok' | 'error' | 'not' | 'and' | 'or' | 'is_autocommit'
  step?: number
  cond?: Condition
  conds?: Condition[]
}
interface StreamRequest {
  type: string
  stmt?: Stmt
  batch?: { steps: { condition?: Condition | null; stmt: Stmt }[] }
  sql?: string
  sql_id?: number
}
interface Stream {
  readonly db: DatabaseSync
  readonly sqls: Map<number, string>
}

const decode = (v: Value): SQLInputValue => {
  if (v.type === 'null') return null
  if (v.type === 'integer') return BigInt(v.value)
  if (v.type === 'blob') return Buffer.from(v.base64, 'base64')
  return v.value
}
const encode = (v: unknown): Value => {
  if (v === null) return { type: 'null' }
  if (typeof v === 'bigint') return { type: 'integer', value: String(v) }
  if (typeof v === 'number') return { type: 'float', value: v }
  if (typeof v === 'string') return { type: 'text', value: v }
  return { type: 'blob', base64: Buffer.from(v as Uint8Array).toString('base64') }
}

const sqlOf = (stream: Stream, stmt: Stmt) => stmt.sql ?? stream.sqls.get(stmt.sql_id ?? -1) ?? ''

/**
 * How long a stream may be idle, in ms: Turso and sqld end an abandoned transaction after about
 * 5 seconds, which rolls it back and frees its lock.
 */
const IDLE = 5000

function runNow(stream: Stream, stmt: Stmt) {
  const statement = stream.db.prepare(sqlOf(stream, stmt))
  statement.setReadBigInts(true)
  const args = (stmt.args ?? []).map(decode)
  const cols = statement.columns().map((c) => ({ name: c.name, decltype: c.type }))
  if (cols.length > 0)
    return {
      cols,
      rows: statement.all(...args).map((row) => Object.values(row).map(encode)),
      affected_row_count: 0,
      last_insert_rowid: null,
    }
  const done = statement.run(...args)
  return {
    cols,
    rows: [],
    affected_row_count: Number(done.changes),
    last_insert_rowid: String(done.lastInsertRowid),
  }
}

/**
 * Runs a statement once another stream's transaction is over, as the servers do. SQLite's own
 * wait (`busy_timeout`) would stop this process, and with it the timer that ends that stream.
 */
async function run(stream: Stream, stmt: Stmt) {
  const until = Date.now() + 2 * IDLE
  for (;;) {
    try {
      return runNow(stream, stmt)
    } catch (error) {
      const busy = /database is locked/.test((error as Error).message)
      if (!busy || stream.db.isTransaction || Date.now() > until) throw error
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
}

async function batch(stream: Stream, steps: { condition?: Condition | null; stmt: Stmt }[]) {
  const results: unknown[] = []
  const errors: unknown[] = []
  const holds = (c: Condition | null | undefined): boolean => {
    if (!c) return true
    if (c.type === 'ok') return Boolean(results[c.step ?? -1])
    if (c.type === 'error') return Boolean(errors[c.step ?? -1])
    if (c.type === 'not') return !holds(c.cond)
    if (c.type === 'and') return (c.conds ?? []).every(holds)
    if (c.type === 'or') return (c.conds ?? []).some(holds)
    return !stream.db.isTransaction
  }
  for (const [i, step] of steps.entries()) {
    results[i] = null
    errors[i] = null
    if (!holds(step.condition)) continue
    try {
      results[i] = await run(stream, step.stmt)
    } catch (error) {
      errors[i] = { message: (error as Error).message, code: 'SQLITE_ERROR' }
    }
  }
  return { step_results: results, step_errors: errors }
}

/** Serves a SQLite file; `delay` is how long (ms) a request with these statements takes. */
export async function serveHrana(file: string, delay: (statements: string[]) => number) {
  const streams = new Map<string, Stream>()
  const all = new Set<DatabaseSync>()
  let batons = 0
  const open = (): Stream => {
    const db = new DatabaseSync(file)
    // Not waiting for the disk: on a busy Windows runner a commit took up to a second instead of
    // 17 ms, and it stops this process, with the test's own timers.
    db.exec('PRAGMA synchronous = OFF')
    all.add(db)
    return { db, sqls: new Map() }
  }
  const answer = async (stream: Stream, r: StreamRequest): Promise<Record<string, unknown>> => {
    if (r.type === 'execute' && r.stmt) return { type: r.type, result: await run(stream, r.stmt) }
    if (r.type === 'batch' && r.batch)
      return { type: r.type, result: await batch(stream, r.batch.steps) }
    if (r.type === 'sequence') stream.db.exec(sqlOf(stream, r))
    if (r.type === 'get_autocommit')
      return { type: r.type, is_autocommit: !stream.db.isTransaction }
    if (r.type === 'close' && all.delete(stream.db)) stream.db.close()
    return { type: r.type }
  }
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const { baton, requests } = JSON.parse(body) as {
      baton: string | null
      requests: StreamRequest[]
    }
    const stream = (baton && streams.get(baton)) || open()
    if (baton) streams.delete(baton)
    for (const r of requests)
      if (r.type === 'store_sql') stream.sqls.set(r.sql_id ?? -1, r.sql ?? '')
    const statements = requests.flatMap((r) =>
      [...(r.stmt ? [r.stmt] : []), ...(r.batch?.steps.map((s) => s.stmt) ?? [])].map((s) =>
        sqlOf(stream, s),
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, delay(statements)))
    const results: unknown[] = []
    for (const r of requests) {
      try {
        results.push({ type: 'ok', response: await answer(stream, r) })
      } catch (error) {
        const { message } = error as Error
        results.push({ type: 'error', error: { message, code: 'SQLITE_ERROR' } })
      }
    }
    let next: string | null = null
    if (all.has(stream.db)) {
      next = `stream-${++batons}`
      streams.set(next, stream)
      const left = next
      setTimeout(() => {
        if (streams.delete(left) && all.delete(stream.db)) stream.db.close()
      }, IDLE).unref()
    }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ baton: next, base_url: null, results }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
      for (const db of all) db.close()
    },
  }
}
