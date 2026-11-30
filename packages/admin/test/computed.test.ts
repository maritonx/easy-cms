import type { AdminField } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { dependencyKey, hasComputed, withComputed } from '../app/src/lib/computed'

const fields: AdminField[] = [
  { name: 'title', type: 'text' },
  { name: 'discount', type: 'number' },
  {
    name: 'items',
    type: 'array',
    fields: [
      { name: 'price', type: 'number' },
      { name: 'note', type: 'text' },
      {
        name: 'lineTotal',
        type: 'number',
        readOnly: true,
        computed: { mode: 'stored', deps: ['price'] },
      },
    ],
  },
  {
    name: 'total',
    type: 'number',
    readOnly: true,
    computed: { mode: 'stored', deps: ['items', 'discount'] },
  },
]

const form = {
  title: 'Q',
  discount: 0,
  items: [{ price: 10, note: 'a', lineTotal: 10 }],
  total: 10,
}

describe('computed fields in the form (ADR-0075)', () => {
  it('finds computed fields at any depth', () => {
    expect(hasComputed(fields)).toBe(true)
    expect(hasComputed([{ name: 'title', type: 'text' }])).toBe(false)
  })

  it('changes the dependency key only when a field they depend on changes', () => {
    const key = dependencyKey(fields, form)
    expect(dependencyKey(fields, { ...form, title: 'Other' })).toBe(key)
    // Computed values arriving from the server don't count, in rows neither.
    expect(dependencyKey(fields, { ...form, total: 99 })).toBe(key)
    expect(
      dependencyKey(fields, { ...form, items: [{ price: 10, note: 'a', lineTotal: 99 }] }),
    ).toBe(key)
    expect(dependencyKey(fields, { ...form, discount: 5 })).not.toBe(key)
    expect(
      dependencyKey(fields, { ...form, items: [{ price: 20, note: 'a', lineTotal: 10 }] }),
    ).not.toBe(key)
  })

  it('copies only computed values from the answer, rows by position', () => {
    const typed = { ...form, title: 'Typed meanwhile', items: [{ price: 20, note: 'b' }] }
    const answer = { title: 'Old', total: 20, items: [{ price: 20, note: 'x', lineTotal: 20 }] }
    expect(withComputed(fields, typed, answer)).toEqual({
      title: 'Typed meanwhile',
      discount: 0,
      total: 20,
      items: [{ price: 20, note: 'b', lineTotal: 20 }],
    })
  })

  it('returns the same form when nothing changed, so no watcher runs again', () => {
    expect(withComputed(fields, form, form)).toBe(form)
  })
})
