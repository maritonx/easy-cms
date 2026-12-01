import { describe, expect, it } from 'vitest'
import type { AuthUser } from '../src/access.js'
import { startOf } from '../src/time-of-day.js'
import { hasWhereValues, resolveWhereValues } from '../src/where-values.js'

const user = { id: 7, collection: 'users', email: 'a@x.co' } as unknown as AuthUser
// Wednesday 2 December 2026, 01:30 in Bangkok (UTC+7): still Tuesday the 1st in UTC.
const now = new Date('2026-12-01T18:30:00.000Z')

describe('$me, $now and the starts of days (#526)', () => {
  it('puts in the user and the times, in the config time zone', () => {
    const where = resolveWhereValues(
      {
        owner: { equals: '$me' },
        or: [{ start: { gte: '$today' } }, { createdAt: { gte: '$startOfWeek' } }],
        and: [{ updatedAt: { lt: '$now' } }, { closeDate: { gte: '$startOfMonth' } }],
      },
      { user, now, timeZone: 'Asia/Bangkok' },
    )
    expect(where).toEqual({
      owner: { equals: 7 },
      or: [
        { start: { gte: '2026-12-01T17:00:00.000Z' } }, // midnight of the 2nd in Bangkok
        { createdAt: { gte: '2026-11-29T17:00:00.000Z' } }, // Monday 30 November
      ],
      and: [
        { updatedAt: { lt: '2026-12-01T18:30:00.000Z' } },
        { closeDate: { gte: '2026-11-30T17:00:00.000Z' } }, // the 1st of December
      ],
    })
    // In UTC it is still the 1st.
    expect(resolveWhereValues({ d: { gte: '$today' } }, { user, now, timeZone: 'UTC' })).toEqual({
      d: { gte: '2026-12-01T00:00:00.000Z' },
    })
  })

  it('matches nothing on $me without a user, and leaves out what excludes it', () => {
    const none = { user: null, now }
    expect(resolveWhereValues({ owner: { equals: '$me' } }, none)).toEqual({ id: { in: [] } })
    expect(resolveWhereValues({ owner: { in: ['$me', 3] } }, none)).toEqual({
      owner: { in: [3] },
    })
    expect(resolveWhereValues({ owner: { not_equals: '$me' }, x: { equals: 1 } }, none)).toEqual({
      x: { equals: 1 },
    })
    expect(resolveWhereValues({ owner: { not_in: ['$me'] } }, none)).toEqual({})
    // In an `or`, the branch goes; with no branch left, nothing matches.
    expect(
      resolveWhereValues({ or: [{ owner: { equals: '$me' } }, { open: { equals: true } }] }, none),
    ).toEqual({ or: [{ open: { equals: true } }] })
    expect(resolveWhereValues({ or: [{ owner: { equals: '$me' } }] }, none)).toEqual({
      id: { in: [] },
    })
    expect(
      resolveWhereValues({ and: [{ owner: { equals: '$me' } }, { open: { equals: true } }] }, none),
    ).toEqual({ id: { in: [] } })
  })

  it('leaves a where without them as it is, and other strings alone', () => {
    const plain = { title: { like: '$meeting' } }
    expect(hasWhereValues(plain)).toBe(false)
    expect(resolveWhereValues(plain, { user, now })).toBe(plain)
    expect(resolveWhereValues(undefined, { user, now })).toBeUndefined()
  })

  it('starts a week on Monday and a month on the 1st, around a change of offset', () => {
    // Sunday 29 March 2026, 12:00 in Berlin, the day clocks go forward.
    const sunday = new Date('2026-03-29T10:00:00.000Z')
    expect(startOf('week', sunday, 'Europe/Berlin').toISOString()).toBe('2026-03-22T23:00:00.000Z')
    expect(startOf('day', sunday, 'Europe/Berlin').toISOString()).toBe('2026-03-28T23:00:00.000Z')
    expect(startOf('month', sunday, 'Europe/Berlin').toISOString()).toBe('2026-02-28T23:00:00.000Z')
  })
})
