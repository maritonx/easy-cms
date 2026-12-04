import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sqlite } from '../src/index.js'

describe('sqlite().lockedFiles', () => {
  const root = join('/', 'projects', 'site')
  const locked = (file: string) => [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]

  it('lists the file, its WAL, shared memory and journal, from the project root', () => {
    expect(sqlite({ url: 'file:./cms.db' }).lockedFiles?.(root)).toEqual(
      locked(join(root, 'cms.db')),
    )
    expect(sqlite({ url: 'file:data/cms.db?mode=rwc' }).lockedFiles?.(root)).toEqual(
      locked(join(root, 'data', 'cms.db')),
    )
    expect(sqlite({ url: 'file:/var/lib/cms.db' }).lockedFiles?.(root)).toEqual(
      locked('/var/lib/cms.db'),
    )
    expect(sqlite({ url: 'file:///var/lib/cms.db' }).lockedFiles?.(root)).toEqual(
      locked('/var/lib/cms.db'),
    )
  })

  it('has none for a remote database', () => {
    expect(sqlite({ url: 'libsql://cms.turso.io' }).lockedFiles?.(root)).toEqual([])
  })
})
