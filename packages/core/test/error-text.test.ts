import { describe, expect, it } from 'vitest'
import type { Database } from '../src/database.js'
import { errorText, ValidationError } from '../src/errors.js'
import { RateLimiter } from '../src/rate-limit.js'

/** As Drizzle reports a failed query: the database's own reason is only in `cause`. */
function failedQuery(sql: string, reason: string): Error {
  return new Error(`Failed query: ${sql}\nparams: 1`, {
    cause: Object.assign(new Error(reason), { code: '53300' }),
  })
}

describe('errorText', () => {
  it('follows the causes, with the code when the message lacks it', () => {
    expect(errorText(failedQuery('select 1', 'remaining connection slots are reserved'))).toBe(
      'Failed query: select 1\nparams: 1 → remaining connection slots are reserved 53300',
    )
    expect(errorText('plain')).toBe('plain')
    expect(errorText(new Error('same', { cause: new Error('same') }))).toBe('same')
  })

  it("says why a fetch failed, and leaves out Easy CMS's own error codes", () => {
    // As Node's fetch reports a closed port: the reason is only in `cause`.
    const refused = new TypeError('fetch failed', {
      cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:9'), { code: 'ECONNREFUSED' }),
    })
    expect(errorText(refused)).toBe('fetch failed → connect ECONNREFUSED 127.0.0.1:9')
    const invalid = new ValidationError('posts', [{ field: 'title', message: 'is required' }])
    expect(errorText(invalid)).toBe('Invalid data for "posts": title: is required')
  })

  it('shortens the query, not the reason, when it is too long', () => {
    const text = errorText(
      failedQuery(`select ${'x, '.repeat(400)}1`, 'too many clients already'),
      200,
    )
    expect(text).toHaveLength(200)
    expect(text).toMatch(/^Failed query: select x, x, .*… → too many clients already 53300$/s)
  })

  it('cuts the end only when the reason alone is too long', () => {
    const text = errorText(new Error('short', { cause: new Error('r'.repeat(300)) }), 100)
    expect(text).toHaveLength(100)
    expect(text.endsWith('…')).toBe(true)
  })
})

describe('RateLimiter', () => {
  it("logs the database's reason when the counts can't be saved", async () => {
    const warnings: { message: string; error: unknown }[] = []
    const logger = {
      info() {},
      error() {},
      warn: (message: string, details?: { error?: unknown }) =>
        warnings.push({ message, error: details?.error }),
    }
    const failure = failedQuery(
      'select count(*) from "ecms_rate_limits"',
      'sorry, too many clients already',
    )
    const db = {
      find: () => Promise.reject(failure),
      create: () => Promise.reject(failure),
    } as unknown as Database
    const limiter = new RateLimiter(db, 'secret', logger, { anonymous: 10 })
    limiter.hit(null, '203.0.113.9')
    await limiter.sync()
    expect(warnings).toEqual([
      {
        message: expect.stringMatching(
          /^rateLimit: counts not saved: Failed query: .* → sorry, too many clients already 53300$/s,
        ),
        error: failure,
      },
    ])
  })
})
