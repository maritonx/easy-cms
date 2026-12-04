import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { constants } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Keeps this process's JavaScript from opening the files SQLite holds locks on.
 *
 * POSIX locks belong to the process, not to the descriptor that took them: closing ANY
 * descriptor of a file drops every lock the process holds on it. `nuxi dev` hashes the files of
 * the project root when they change, opening and closing each one, in the process that runs the
 * server. With `file:./cms.db` that drops SQLite's locks on cms.db, -wal and -shm, and the next
 * process to close the database (`easy-cms admin:create`) thinks it was the last one: it
 * checkpoints, deletes the WAL and the shared memory, and the dev server's later writes go to a
 * deleted file.
 *
 * `open`, `openSync` and `fs.promises.open` of these files fail with EBUSY instead, and callers
 * that hash files to see whether they changed fall back to the modification time. Native code
 * (SQLite itself) doesn't go through `node:fs` and is not affected. Returns the release.
 */
export function protectLockedFiles(files: readonly string[]): () => void {
  const state = guardState()
  const added = files.map((file) => resolve(file))
  for (const file of added) state.files.set(file, (state.files.get(file) ?? 0) + 1)
  if (!state.restore && state.files.size > 0) state.restore = install(state.files)
  let released = false
  return () => {
    if (released) return
    released = true
    for (const file of added) {
      const count = (state.files.get(file) ?? 1) - 1
      if (count > 0) state.files.set(file, count)
      else state.files.delete(file)
    }
    if (state.files.size === 0 && state.restore) {
      state.restore()
      state.restore = undefined
    }
  }
}

interface GuardState {
  /** Protected file → how many callers protect it. */
  readonly files: Map<string, number>
  restore: (() => void) | undefined
}

// One guard per process, whichever copy of this module installs it.
const KEY = Symbol.for('easy-cms.nuxt.lockedFiles')

function guardState(): GuardState {
  const store = globalThis as { [KEY]?: GuardState }
  store[KEY] ??= { files: new Map(), restore: undefined }
  return store[KEY]
}

type OpenSync = typeof fs.openSync
type Open = (...args: unknown[]) => void
type PromisesOpen = typeof fs.promises.open

function install(files: ReadonlyMap<string, number>): () => void {
  const originalSync = fs.openSync
  const original = fs.open as unknown as Open
  const originalPromises = fs.promises.open
  const blocked = (path: unknown): string | undefined => {
    const file = pathOf(path)
    return file !== undefined && files.has(file) ? file : undefined
  }
  const openSync = function (this: unknown, path, ...rest) {
    const file = blocked(path)
    if (file !== undefined) throw busy(file)
    return originalSync.call(this, path, ...rest)
  } as OpenSync
  const open = function (this: unknown, ...args: unknown[]) {
    const file = blocked(args[0])
    const callback = args.at(-1)
    if (file !== undefined && typeof callback === 'function') {
      process.nextTick(callback as (error: Error) => void, busy(file))
      return
    }
    original.apply(this, args)
  }
  const promisesOpen = function (this: unknown, path, ...rest) {
    const file = blocked(path)
    if (file !== undefined) return Promise.reject(busy(file))
    return originalPromises.call(this, path, ...rest)
  } as PromisesOpen
  fs.openSync = openSync
  fs.open = open as unknown as typeof fs.open
  fs.promises.open = promisesOpen
  // `import { openSync } from 'node:fs'` (how `nuxi dev` imports it) sees the new function only
  // after this.
  syncBuiltinESMExports()
  return () => {
    // Put the originals back unless someone wrapped ours since.
    if (fs.openSync === openSync) fs.openSync = originalSync
    if ((fs.open as unknown) === open) fs.open = original as unknown as typeof fs.open
    if (fs.promises.open === promisesOpen) fs.promises.open = originalPromises
    syncBuiltinESMExports()
  }
}

function pathOf(path: unknown): string | undefined {
  try {
    if (typeof path === 'string') return resolve(path)
    if (path instanceof URL) return path.protocol === 'file:' ? fileURLToPath(path) : undefined
    if (Buffer.isBuffer(path)) return resolve(path.toString())
  } catch {
    // not a path this guard can read: let `open` report it
  }
  return undefined
}

function busy(file: string): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error(
    `EBUSY: resource busy or locked, open '${file}' (SQLite holds locks on it in this process: ` +
      'closing a descriptor of it here would drop them)',
  )
  error.code = 'EBUSY'
  error.errno = -constants.errno.EBUSY
  error.syscall = 'open'
  error.path = file
  return error
}
