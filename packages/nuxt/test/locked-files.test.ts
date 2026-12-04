import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { protectLockedFiles } from '../src/locked-files.js'

// libSQL, the driver @easy-cms/db-sqlite opens the database with, in the server and the CLI.
const require = createRequire(import.meta.url)
const libsql = pathToFileURL(
  createRequire(require.resolve('@easy-cms/db-sqlite/package.json')).resolve('@libsql/client'),
).href
const { createClient } = (await import(libsql)) as {
  createClient(options: { url: string; timeout: number }): {
    execute(sql: string): Promise<unknown>
    close(): void
  }
}

/** What `nuxi dev` does to a file of the project root that changed: hashes its contents. */
function hashLikeNuxiDev(file: string): void {
  let fd: number | undefined
  try {
    fd = openSync(file, 'r')
    readSync(fd, Buffer.alloc(262_145), 0, 262_145, 0)
  } catch {
    // nuxi dev ignores files it can't read and compares modification times instead
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/** Another process (the `easy-cms` CLI) opens the database, runs `sql`, closes it and exits. */
function otherProcess(file: string, sql: string): string[] {
  const script = `
    const { createClient } = await import(${JSON.stringify(libsql)})
    const client = createClient({ url: ${JSON.stringify(`file:${file}`)}, timeout: 10000 })
    await client.execute('PRAGMA journal_mode = WAL')
    const { rows } = await client.execute(${JSON.stringify(sql)})
    client.close()
    process.stdout.write(JSON.stringify(rows.map((row) => row.value)))
  `
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
  })
  if (child.status !== 0) throw new Error(child.stderr)
  return JSON.parse(child.stdout) as string[]
}

/**
 * Removes a temporary folder. On Windows libSQL can hold the database files for a while after
 * close(), so a folder it can't remove yet is left to the OS: the test's checks are already done.
 */
function removeTemporary(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch (error) {
    if (process.platform !== 'win32') throw error
  }
}

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
})

describe('protectLockedFiles', () => {
  // The dev server keeps cms.db open; `nuxi dev` hashes the root's changed files in the same
  // process; `easy-cms admin:create` opens the database in another process and closes it. The
  // server's writes must reach the file.
  it("keeps the dev server's writes when another process closes the database", async () => {
    const root = mkdtempSync(join(tmpdir(), 'easy-cms-locked-files-'))
    cleanups.push(() => removeTemporary(root))
    const files = sqlite({ url: 'file:./cms.db' }).lockedFiles?.(root) ?? []
    const [file] = files as [string]
    cleanups.push(protectLockedFiles(files))

    const server = createClient({ url: `file:${file}`, timeout: 10_000 })
    cleanups.push(() => server.close())
    await server.execute('PRAGMA journal_mode = WAL')
    await server.execute('CREATE TABLE notes (value TEXT)')
    await server.execute("INSERT INTO notes VALUES ('server, before')")

    for (const locked of files) hashLikeNuxiDev(locked)
    otherProcess(file, "INSERT INTO notes VALUES ('cli') RETURNING value")

    expect(existsSync(`${file}-wal`)).toBe(true)
    await server.execute("INSERT INTO notes VALUES ('server, after')")
    expect(otherProcess(file, 'SELECT value FROM notes ORDER BY rowid')).toEqual([
      'server, before',
      'cli',
      'server, after',
    ])
  })

  it('refuses every way node:fs opens a protected file, and releases it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'easy-cms-locked-files-'))
    cleanups.push(() => removeTemporary(root))
    const file = join(root, 'cms.db')
    const other = join(root, 'other.txt')
    closeSync(openSync(file, 'w'))
    closeSync(openSync(other, 'w'))
    const fs = await import('node:fs')

    const release = protectLockedFiles([file])
    expect(() => openSync(file, 'r')).toThrow(expect.objectContaining({ code: 'EBUSY' }))
    expect(() => fs.readFileSync(pathToFileURL(file))).toThrow(
      expect.objectContaining({ code: 'EBUSY' }),
    )
    await expect(fs.promises.open(file, 'r')).rejects.toMatchObject({ code: 'EBUSY' })
    const error = await new Promise((done) => fs.open(file, 'r', (e) => done(e)))
    expect(error).toMatchObject({ code: 'EBUSY', path: file })
    closeSync(openSync(other, 'r'))

    // Two callers protect it: it stays protected until both release.
    const second = protectLockedFiles([file])
    release()
    release()
    expect(() => openSync(file, 'r')).toThrow(expect.objectContaining({ code: 'EBUSY' }))
    second()
    closeSync(openSync(file, 'r'))
  })
})
