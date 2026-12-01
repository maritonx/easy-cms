import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type DiagramNode, layoutStateGraph, stateGraph } from '../src/state-diagram.js'
import type { StateMachineConfig } from '../src/state-machine.js'

const expense: StateMachineConfig = {
  initial: 'draft',
  states: {
    draft: {},
    pending: { lock: ['amount'], label: { en: 'Waiting', th: 'รอ' } },
    approved: { lock: true, final: true },
    rejected: {},
  },
  transitions: {
    submit: { from: 'draft', to: 'pending', requires: ['amount'] },
    approve: { from: 'pending', to: 'approved', access: () => true },
    reject: { from: 'pending', to: 'rejected', guard: () => true },
    send_back: { from: ['pending', 'rejected'], to: 'draft' },
  },
}

describe('stateGraph (#515)', () => {
  it('has the states and transitions, with labels and markers', () => {
    const graph = stateGraph(expense)
    expect(graph.states).toEqual([
      { name: 'draft', label: 'Draft', initial: true, final: false, locks: false },
      { name: 'pending', label: 'Waiting', initial: false, final: false, locks: true },
      { name: 'approved', label: 'Approved', initial: false, final: true, locks: true },
      { name: 'rejected', label: 'Rejected', initial: false, final: false, locks: false },
    ])
    expect(
      graph.transitions.map((t) => [t.name, t.label, t.from, t.to, t.access, t.guard]),
    ).toEqual([
      ['submit', 'Submit', ['draft'], 'pending', false, true],
      ['approve', 'Approve', ['pending'], 'approved', true, false],
      ['reject', 'Reject', ['pending'], 'rejected', false, true],
      ['send_back', 'Send back', ['pending', 'rejected'], 'draft', false, false],
    ])
    expect(graph.warnings).toEqual([])
    // Data only: it goes from the sandbox to the editor as it is.
    expect(JSON.parse(JSON.stringify(graph))).toEqual(graph)
  })

  it('warns about a state nothing leads to, and one nothing leaves', () => {
    const graph = stateGraph({
      ...expense,
      states: { ...expense.states, archived: {}, on_hold: {} },
      transitions: { ...expense.transitions, hold: { from: 'pending', to: 'on_hold' } },
    })
    expect(graph.warnings).toEqual([
      {
        state: 'archived',
        kind: 'unreachable',
        message: 'No transition leads to "archived" from "draft"',
      },
      {
        state: 'archived',
        kind: 'stuck',
        message: `No transition leaves "archived", and it isn't final`,
      },
      {
        state: 'on_hold',
        kind: 'stuck',
        message: `No transition leaves "on_hold", and it isn't final`,
      },
    ])
  })

  it('counts a transition to the same state as no way out', () => {
    const graph = stateGraph({
      initial: 'open',
      states: { open: {} },
      transitions: { touch: { from: 'open', to: 'open' } },
    })
    expect(graph.warnings.map((w) => w.kind)).toEqual(['stuck'])
  })
})

describe('layoutStateGraph (#515)', () => {
  const layout = layoutStateGraph(stateGraph(expense))
  const node = (state: string) => layout.nodes.find((n) => n.state === state)
  const edge = (transition: string, from: string) =>
    layout.edges.find((e) => e.transition === transition && e.from === from)

  it('puts states in columns by how far they are from the initial one', () => {
    expect(layout.nodes.map((n) => n.state)).toEqual(['draft', 'pending', 'approved', 'rejected'])
    const x = (state: string) => node(state)?.x as number
    expect(x('draft')).toBeLessThan(x('pending'))
    expect(x('pending')).toBeLessThan(x('approved'))
    expect(node('approved')?.x).toBe(node('rejected')?.x)
    expect(node('approved')?.y).not.toBe(node('rejected')?.y)
    for (const n of layout.nodes) {
      expect(n.x + n.width).toBeLessThanOrEqual(layout.width)
      expect(n.y + n.height).toBeLessThanOrEqual(layout.height)
    }
  })

  it('draws one edge per transition and from-state: forward, and back under the boxes', () => {
    expect(layout.edges.map((e) => `${e.transition}:${e.from}→${e.to}:${e.kind}`)).toEqual([
      'submit:draft→pending:forward',
      'approve:pending→approved:forward',
      'reject:pending→rejected:forward',
      'send_back:pending→draft:back',
      'send_back:rejected→draft:back',
    ])
    const bottom = Math.max(...layout.nodes.map((n) => n.y + n.height))
    expect(edge('send_back', 'pending')?.labelY).toBeGreaterThan(bottom)
    // Its own lane: the two arcs back don't lie on each other.
    expect(edge('send_back', 'rejected')?.labelY).not.toBe(edge('send_back', 'pending')?.labelY)
    expect(edge('submit', 'draft')?.path).toMatch(/^M[\d.]+ [\d.]+ C/)
    expect(layout.start?.path).toContain(`L${node('draft')?.x} `)
  })

  it('loops a transition to the same state above its box, and puts unreachable states in a row under the rest', () => {
    const loop = layoutStateGraph(
      stateGraph({
        initial: 'open',
        states: { lost: {}, open: {}, closed: { final: true } },
        transitions: {
          touch: { from: 'open', to: 'open' },
          close: { from: 'open', to: 'closed' },
          find: { from: 'lost', to: 'open' },
        },
      }),
    )
    const self = loop.edges.find((e) => e.kind === 'self')
    const open = loop.nodes.find((n) => n.state === 'open')
    expect(self?.labelY).toBeLessThan(open?.y as number)
    expect(self?.labelY).toBeGreaterThan(0)
    const at = (state: string) => loop.nodes.find((n) => n.state === state) as DiagramNode
    // A row of its own under the rest: no arc of the machine crosses it.
    expect(at('lost').y).toBeGreaterThan(Math.max(at('open').y, at('closed').y) + 36)
    expect(at('lost').y + at('lost').height).toBeLessThanOrEqual(loop.height)
    expect(loop.edges.find((e) => e.transition === 'find')?.kind).toBe('apart')
  })
})

describe("layoutStateGraph going down (the admin's side panel)", () => {
  const layout = layoutStateGraph(stateGraph(expense), { direction: 'down' })
  const node = (state: string) => layout.nodes.find((n) => n.state === state) as DiagramNode

  it('puts a row per step, narrow enough for a side panel', () => {
    expect(node('draft').y).toBeLessThan(node('pending').y)
    expect(node('pending').y).toBeLessThan(node('approved').y)
    expect(node('approved').y).toBe(node('rejected').y)
    expect(node('approved').x).not.toBe(node('rejected').x)
    expect(node('draft').height).toBe(36)
    expect(layout.width).toBeLessThan(360)
    for (const n of layout.nodes) {
      expect(n.x + n.width).toBeLessThanOrEqual(layout.width)
      expect(n.y + n.height).toBeLessThanOrEqual(layout.height)
    }
  })

  it('draws back arcs on the right of the boxes, and the start dot above the initial state', () => {
    const right = Math.max(...layout.nodes.map((n) => n.x + n.width))
    const back = layout.edges.filter((e) => e.kind === 'back')
    expect(back).toHaveLength(2)
    for (const edge of back) expect(edge.labelX).toBeGreaterThan(right)
    expect(layout.start?.y).toBeLessThan(node('draft').y)
    expect(layout.start?.x).toBe(node('draft').x + node('draft').width / 2)
  })
})

describe('@easy-cms/core/state-diagram', () => {
  it('imports nothing of Node.js', () => {
    const code = readFileSync(join(import.meta.dirname, '../dist/browser/state-diagram.js'), 'utf8')
    expect(code).not.toMatch(/\bnode:/)
    expect(code).toContain('layoutStateGraph')
  })
})
