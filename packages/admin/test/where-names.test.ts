import { afterEach, describe, expect, it } from 'vitest'
import { setLocale } from '../app/src/lib/i18n'
import { namedText, namesValues, readCondition } from '../app/src/lib/list-filters'

// A view's `$me` and `$today` in the list's filters (#526): read, not edited.

describe('conditions with $me, $today…', () => {
  afterEach(() => setLocale('en'))

  const mine = { field: 'owner', ops: { equals: '$me' } }
  const fromToday = { field: 'closeDate', ops: { gte: '$today' } }

  it('are kept out of the panel, which has no date for "today"', () => {
    expect(namesValues(mine)).toBe(true)
    expect(namesValues(fromToday)).toBe(true)
    expect(namesValues({ field: 'owner', ops: { in: ['$me', '3'] } })).toBe(true)
    expect(namesValues({ field: 'title', ops: { like: '$meeting' } })).toBe(false)
    // Read as a date, "$today" would throw.
    expect(readCondition(fromToday, 'date', 'Asia/Bangkok')).toBeNull()
  })

  it('read in words on their chips', () => {
    expect(namedText(mine)).toBe('is me')
    expect(namedText(fromToday)).toBe('from today')
    expect(namedText({ field: 'd', ops: { gte: '$startOfWeek', lt: '$now' } })).toBe(
      'from this week, is before now',
    )
    setLocale('th')
    expect(namedText(fromToday)).toBe('ตั้งแต่ วันนี้')
  })
})
