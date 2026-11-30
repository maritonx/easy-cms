import type { AdminCollection } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { boardColumns, columnOf, groupCards, moveTo, transitionFor } from '../app/src/lib/board'

const base = {
  drafts: false,
  versions: false,
  preview: false,
  permissions: { read: true, create: true, update: true, delete: true, publish: false },
} as unknown as AdminCollection

const tasks = {
  ...base,
  slug: 'tasks',
  board: { groupBy: 'priority', fields: [] },
  fields: [
    { name: 'title', type: 'text' },
    {
      name: 'priority',
      type: 'select',
      options: [
        { value: 'low', label: 'Low' },
        { value: 'high', label: 'High' },
      ],
    },
  ],
} as unknown as AdminCollection

const expenses = {
  ...base,
  slug: 'expenses',
  stateField: 'state',
  board: { groupBy: 'state', fields: [] },
  fields: [
    {
      name: 'state',
      type: 'select',
      readOnly: true,
      options: [
        { value: 'draft', label: 'Draft' },
        { value: 'pending', label: 'Pending' },
        { value: 'approved', label: 'Approved' },
      ],
    },
  ],
  actions: [
    {
      name: 'submit',
      label: 'Submit',
      on: ['document', 'bulk'],
      transition: { from: ['draft'], to: 'pending' },
    },
    {
      name: 'approve',
      label: 'Approve',
      on: ['document', 'bulk'],
      transition: { from: ['pending'], to: 'approved' },
    },
    {
      name: 'send-back',
      label: 'Send back',
      on: ['document'],
      transition: { from: ['pending', 'approved'], to: 'draft' },
    },
    { name: 'export', label: 'Export', on: ['document'] },
  ],
} as unknown as AdminCollection

describe('the board (#512)', () => {
  it('has a column per option, and one for no value when the select may be empty', () => {
    expect(boardColumns(tasks).map((c) => c.value)).toEqual([null, 'low', 'high'])
    expect(boardColumns(expenses).map((c) => [c.value, c.label])).toEqual([
      ['draft', 'Draft'],
      ['pending', 'Pending'],
      ['approved', 'Approved'],
    ])
  })

  it('groups cards; a document without a state is in the first one', () => {
    const groups = groupCards(expenses, [
      { id: 1, state: 'pending' },
      { id: 2 },
      { id: 3, state: 'gone' },
    ])
    expect(groups.get('draft')?.map((d) => d.id)).toEqual([2])
    expect(groups.get('pending')?.map((d) => d.id)).toEqual([1])
    expect(columnOf(tasks, { id: 4 })).toBeNull()
  })

  it('moves a select card by updating it, when the user may', () => {
    expect(moveTo(tasks, { id: 1, priority: 'low' }, 'high')).toEqual({ kind: 'update' })
    expect(moveTo(tasks, { id: 1, priority: 'low' }, 'low')).toEqual({
      kind: 'none',
      reason: 'same',
    })
    expect(
      moveTo(tasks, { id: 1, priority: 'low' }, 'high', { update: true, locked: ['priority'] }),
    ).toEqual({ kind: 'none', reason: 'locked' })
    expect(moveTo(tasks, { id: 1 }, 'high', { update: false })).toEqual({
      kind: 'none',
      reason: 'forbidden',
    })
  })

  it('moves a state card only along a transition the user may make now', () => {
    const doc = { id: 1, state: 'pending' }
    expect(transitionFor(expenses, 'pending', 'draft')?.name).toBe('send-back')
    expect(moveTo(expenses, doc, 'approved')).toMatchObject({
      kind: 'transition',
      action: { name: 'approve' },
    })
    expect(moveTo({ ...expenses }, { id: 2, state: 'draft' }, 'approved')).toEqual({
      kind: 'none',
      reason: 'no-transition',
    })
    // What the server says about this document: access and the guard's reason.
    expect(moveTo(expenses, doc, 'approved', { update: true, actions: ['send-back'] })).toEqual({
      kind: 'none',
      reason: 'forbidden',
    })
    expect(
      moveTo(expenses, doc, 'approved', {
        update: true,
        actions: ['approve', 'send-back'],
        disabled: { approve: 'Over 50,000 needs the CFO' },
      }),
    ).toMatchObject({ kind: 'blocked', reason: 'Over 50,000 needs the CFO' })
  })
})
