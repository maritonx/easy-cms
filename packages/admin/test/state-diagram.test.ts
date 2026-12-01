import type { StateGraph } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { moveKind, movesFrom } from '../app/src/lib/state-diagram'

const graph: StateGraph = {
  initial: 'draft',
  states: [],
  warnings: [],
  transitions: [
    { name: 'submit', label: 'Submit', from: ['draft'], to: 'pending', access: false, guard: true },
    {
      name: 'approve',
      label: 'Approve',
      from: ['pending'],
      to: 'approved',
      access: true,
      guard: true,
    },
    {
      name: 'send-back',
      label: 'Send back',
      from: ['pending'],
      to: 'draft',
      access: false,
      guard: false,
    },
    {
      name: 'cancel',
      label: 'Cancel',
      from: ['draft', 'pending'],
      to: 'cancelled',
      access: true,
      guard: false,
    },
  ],
}

describe("the edit page's state diagram (ADR-0076)", () => {
  it('marks what a transition is to the document now', () => {
    const blocked = { approve: 'Over 50,000 needs the CFO' }
    const available = ['send-back', 'approve']
    expect(moveKind('send-back', 'pending', 'pending', available, blocked)).toBe('open')
    expect(moveKind('approve', 'pending', 'pending', available, blocked)).toBe('blocked')
    // Not this user's (access), or not from here.
    expect(moveKind('cancel', 'pending', 'pending', available, blocked)).toBe('other')
    expect(moveKind('cancel', 'draft', 'pending', available, blocked)).toBe('other')
    expect(moveKind('submit', 'draft', 'pending', available, blocked)).toBe('other')
  })

  it('lists where it can go from here, with the reason one is not ready', () => {
    expect(
      movesFrom(graph, 'pending', ['send-back', 'approve'], {
        approve: 'Over 50,000 needs the CFO',
      }),
    ).toEqual([
      { name: 'approve', label: 'Approve', to: 'approved', reason: 'Over 50,000 needs the CFO' },
      { name: 'send-back', label: 'Send back', to: 'draft' },
    ])
    // A new document: nothing to press yet.
    expect(movesFrom(graph, 'draft', [], {})).toEqual([])
  })
})
