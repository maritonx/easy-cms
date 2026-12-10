import { describe, expect, it } from 'vitest'
import { average, changeOf, duration, durationShort } from '../src/format.js'

describe("the admin's numbers", () => {
  it('writes a reading time in full, and short for a table', () => {
    expect(duration(134, 'en')).toBe('2m 14s')
    expect(duration(134, 'th')).toBe('2 นาที 14 วินาที')
    expect(duration(60, 'th')).toBe('1 นาที')
    expect(duration(0.4, 'en')).toBe('0s')
    expect(duration(3725, 'en')).toBe('1h 2m 5s')
    expect(durationShort(134, 'th')).toBe('2:14 นาที')
    expect(durationShort(65, 'th')).toBe('1:05 นาที')
    expect(durationShort(42, 'th')).toBe('42 วินาที')
    expect(durationShort(3725, 'th')).toBe('1:02:05 ชม.')
    expect(durationShort(134, 'en')).toBe('2m 14s')
  })

  it('says no change when the change rounds to 0 %, and nothing without a range before', () => {
    expect(changeOf(3, 3)).toEqual({ dir: 'same', text: '0%' })
    expect(changeOf(10_001, 10_000)).toEqual({ dir: 'same', text: '0%' })
    expect(changeOf(1001, 1000, 0)).toEqual({ dir: 'same', text: '0%' })
    expect(changeOf(12, 10)).toEqual({ dir: 'up', text: '+20.0%' })
    expect(changeOf(5, 10, 0)).toEqual({ dir: 'down', text: '−50%' })
    expect(changeOf(5, 0)).toBeNull()
    expect(changeOf(5, null)).toBeNull()
  })

  it('averages only what was timed', () => {
    expect(average({ seconds: 300, timed: 2 })).toBe(150)
    expect(average({ seconds: 0, timed: 0 })).toBeNull()
  })
})
