import { describe, expect, it } from 'vitest'
import { configState, viewQuery } from '../app/src/lib/saved-views'

describe('saved views and layouts (#387)', () => {
  it('keeps the layout shown, not the page or the open document', () => {
    expect(viewQuery({ show: 'cards', q: 'x', page: '2', edit: '5', sort: '-title' })).toEqual({
      show: 'cards',
      q: 'x',
      sort: '-title',
    })
  })

  it('opens a view from the config in its layout', () => {
    expect(configState({ id: 'gallery', label: 'Gallery', show: 'cards' }).query).toEqual({
      show: 'cards',
    })
    expect(configState({ id: 'table', label: 'Table', show: 'list' }).query).toEqual({
      show: 'list',
    })
  })
})
