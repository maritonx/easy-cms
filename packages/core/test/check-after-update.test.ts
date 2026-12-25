import { describe, expect, it } from 'vitest'
import type { Config } from '../src/config.js'
import { ForbiddenError, OutsideAccessError } from '../src/errors.js'
import { matchesWhere } from '../src/realtime.js'
import { resolveConfig } from '../src/resolve-config.js'
import { baseConfig } from './helpers.js'

describe('access.checkAfterUpdate in the config', () => {
  const resolve = (extra: Partial<Config>) => resolveConfig(baseConfig(extra))

  it('takes a boolean or a function', async () => {
    for (const checkAfterUpdate of [true, false, () => true])
      await resolve({ collections: [{ slug: 'posts', fields: [], access: { checkAfterUpdate } }] })
    await expect(
      resolve({
        collections: [{ slug: 'posts', fields: [], access: { checkAfterUpdate: {} as never } }],
      }),
    ).rejects.toThrow(/access\.checkAfterUpdate.*must be true, false or a function/)
  })

  it('is refused on a global', async () => {
    const access = { checkAfterUpdate: true } as never
    await expect(resolve({ globals: [{ slug: 'site', fields: [], access }] })).rejects.toThrow(
      /access\.checkAfterUpdate.*has no effect on a global/,
    )
  })
})

it('OutsideAccessError is a 403 with a code of its own', () => {
  const error = new OutsideAccessError()
  expect(error).toBeInstanceOf(ForbiddenError)
  expect(error).toMatchObject({ status: 403, code: 'OUTSIDE_ACCESS' })
})

describe('matchesWhere leaves to the database', () => {
  it.each([
    ['rows of a list', { 'lines.item': { equals: 'a' } }],
    ['the document an id points to', { 'author.role': { not_equals: 'admin' } }],
  ])('%s', (_, where) => {
    expect(matchesWhere(where, { lines: [{ item: 'a' }], author: 3 })).toBeUndefined()
  })
  it('but not an empty group', () => {
    expect(matchesWhere({ 'seo.title': { equals: 'a' } }, { seo: null })).toBe(false)
  })
})
