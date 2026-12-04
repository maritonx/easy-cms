import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sqlite } from '../src/index.js'

describe('sqlite().lockedFiles', () => {
  // resolve(): absolute on every OS (with the drive letter on Windows).
  const root = resolve('/projects/site')
  const absolute = resolve('/var/lib/cms.db')
  const locked = (file: string) => [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]

  it('lists the file, its WAL, shared memory and journal, from the project root', () => {
    expect(sqlite({ url: 'file:./cms.db' }).lockedFiles?.(root)).toEqual(
      locked(join(root, 'cms.db')),
    )
    expect(sqlite({ url: 'file:data/cms.db?mode=rwc' }).lockedFiles?.(root)).toEqual(
      locked(join(root, 'data', 'cms.db')),
    )
    expect(sqlite({ url: `file:${absolute}` }).lockedFiles?.(root)).toEqual(locked(absolute))
    expect(sqlite({ url: pathToFileURL(absolute).href }).lockedFiles?.(root)).toEqual(
      locked(absolute),
    )
  })

  it('has none for a remote database', () => {
    expect(sqlite({ url: 'libsql://cms.turso.io' }).lockedFiles?.(root)).toEqual([])
  })
})
