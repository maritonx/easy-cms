import { describe, expect, it } from 'vitest'
import { locate } from '../src/editor/locate.ts'

// Where the diagram goes in the code (#515): a key of `states` or `transitions`.
const code = `export default defineConfig({
  collections: [
    {
      slug: 'orders',
      stateMachine: {
        initial: 'open',
        states: { open: {}, paid: {} },
        transitions: { pay: { from: 'open', to: 'paid' } },
      },
    },
    {
      slug: 'expenses',
      fields: [{ name: 'open', type: 'checkbox' }],
      stateMachine: {
        initial: 'open',
        states: {
          open: {},
          'sent-back': {},
        },
        transitions: {
          pay: { from: 'open', to: 'sent-back' },
        },
      },
    },
  ],
})
`
const lineOf = (offset: number, text = code) => text.slice(0, offset).split('\n').length

describe('locate', () => {
  it("finds a state or transition in its own collection's machine", () => {
    expect(lineOf(locate(code, 'expenses', 'state', 'open'))).toBe(17)
    expect(lineOf(locate(code, 'expenses', 'state', 'sent-back'))).toBe(18)
    expect(code.slice(locate(code, 'expenses', 'state', 'sent-back')).startsWith('sent-back')).toBe(
      true,
    )
    expect(lineOf(locate(code, 'expenses', 'transition', 'pay'))).toBe(21)
    expect(lineOf(locate(code, 'orders', 'transition', 'pay'))).toBe(8)
    expect(lineOf(locate(code, 'orders', 'state', 'paid'))).toBe(7)
  })

  it('looks anywhere for a machine kept apart from its collection, and gives up after that', () => {
    const apart = `const pipeline = {\n  initial: 'a',\n  states: { a: {}, b: {} },\n  transitions: { go: { from: 'a', to: 'b' } },\n}\n`
    expect(lineOf(locate(apart, 'deals', 'transition', 'go'), apart)).toBe(4)
    expect(locate(apart, 'deals', 'state', 'missing')).toBe(-1)
  })
})
