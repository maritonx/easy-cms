// A state machine as a diagram (ADR-0076, #515): its states and transitions as plain data, what
// looks wrong in it, and where to draw each part. No Node.js imports and no drawing: Studio (and
// later the admin) bundle this file as `@easy-cms/core/state-diagram` and draw it their own way,
// so both look alike. `access` and `guard` are code: the diagram says they exist, nothing more.
//
// It imports types only: a value shared with core's other entries would become a chunk they all
// import, which bundlers drop from a package marked `sideEffects: false`.
import type { Label } from './fields.js'
import type { StateMachineConfig } from './state-machine.js'

/** "submit" → "Submit", "send_back" → "Send back": as the admin labels them (state-machine.ts). */
const humanize = (name: string) => {
  const words = name
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** One state of the diagram. */
export interface DiagramState {
  readonly name: string
  readonly label: string
  /** The state of new documents. */
  readonly initial: boolean
  /** No transition leaves it. */
  readonly final: boolean
  /** It locks fields (`lock`). */
  readonly locks: boolean
}

/** One transition of the diagram: an edge from each of its `from` states. */
export interface DiagramTransition {
  readonly name: string
  readonly label: string
  readonly from: readonly string[]
  readonly to: string
  /** It has `access`: not everyone who may update may make it. */
  readonly access: boolean
  /** It has `guard` or `requires`: the document must be ready for it. */
  readonly guard: boolean
}

/** Something that looks wrong: a state no transition leads to, or one that can't be left. */
export interface DiagramWarning {
  readonly state: string
  readonly kind: 'unreachable' | 'stuck'
  readonly message: string
}

/** A state machine as data: JSON, so it can go from one page to another. */
export interface StateGraph {
  readonly initial: string
  readonly states: readonly DiagramState[]
  readonly transitions: readonly DiagramTransition[]
  readonly warnings: readonly DiagramWarning[]
}

const text = (label: Label | undefined, name: string): string => {
  if (typeof label === 'string') return label
  if (label && typeof label === 'object') return Object.values(label)[0] ?? humanize(name)
  return humanize(name)
}

/** The diagram's data for a `stateMachine`, with its warnings. */
export function stateGraph(machine: StateMachineConfig): StateGraph {
  const names = Object.keys(machine.states)
  const transitions: DiagramTransition[] = Object.entries(machine.transitions).map(
    ([name, transition]) => ({
      name,
      label: text(transition.label, name),
      from: typeof transition.from === 'string' ? [transition.from] : [...transition.from],
      to: transition.to,
      access: transition.access !== undefined,
      guard: transition.guard !== undefined || (transition.requires?.length ?? 0) > 0,
    }),
  )
  // Reachable: from the initial state, along the transitions.
  const reached = new Set([machine.initial])
  for (let queue = [machine.initial]; queue.length > 0; ) {
    const state = queue.shift() as string
    for (const transition of transitions)
      if (transition.from.includes(state) && !reached.has(transition.to)) {
        reached.add(transition.to)
        queue = [...queue, transition.to]
      }
  }
  const warnings: DiagramWarning[] = []
  for (const name of names) {
    const state = machine.states[name]
    if (!reached.has(name))
      warnings.push({
        state: name,
        kind: 'unreachable',
        message: `No transition leads to "${name}" from "${machine.initial}"`,
      })
    const leaves = transitions.some((t) => t.from.includes(name) && t.to !== name)
    if (!state?.final && !leaves)
      warnings.push({
        state: name,
        kind: 'stuck',
        message: `No transition leaves "${name}", and it isn't final`,
      })
  }
  return {
    initial: machine.initial,
    states: names.map((name) => {
      const state = machine.states[name]
      return {
        name,
        label: text(state?.label, name),
        initial: name === machine.initial,
        final: state?.final === true,
        locks: state?.lock !== undefined && (state.lock === true || state.lock.length > 0),
      }
    }),
    transitions,
    warnings,
  }
}

/** Where a state goes: its box, top-left corner and size. */
export interface DiagramNode {
  readonly state: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Where a transition from one state goes: an SVG path (ending at its arrowhead) and its label. */
export interface DiagramEdge {
  readonly transition: string
  readonly from: string
  readonly to: string
  readonly path: string
  readonly labelX: number
  readonly labelY: number
  /**
   * `forward` to a later column, `back` to an earlier one (under the boxes), `same` within a
   * column, `self` to itself, `apart` from a state the initial one can't reach (in a row of
   * their own, under the rest).
   */
  readonly kind: 'forward' | 'back' | 'same' | 'self' | 'apart'
}

/** Where everything goes, in a `width` × `height` box. */
export interface DiagramLayout {
  readonly width: number
  readonly height: number
  readonly nodes: readonly DiagramNode[]
  readonly edges: readonly DiagramEdge[]
  /** The dot new documents start from, and the line to the initial state. */
  readonly start: { readonly x: number; readonly y: number; readonly path: string } | null
}

const NODE_HEIGHT = 36
const MIN_NODE_WIDTH = 88
/** Roughly a character of a 12px sans-serif label. */
const CHAR_WIDTH = 7.2
const COLUMN_GAP = 104
const ROW_GAP = 40
const PADDING = 20
/** Room left of the first column for the start dot and its line. */
const START_ROOM = 40
/** Room above the boxes for loops to the same state. */
const LOOP_ROOM = 34
/** How far apart the arcs of transitions going back are. */
const LANE = 22

const round = (n: number) => Math.round(n * 10) / 10

/**
 * Where to draw a state machine: states in columns by how many transitions they are from the
 * initial one, transitions forward as curves between columns, back as arcs under the boxes, and
 * within a column straight to the next box or as an arc on its right. States the initial one
 * can't reach go in a row of their own under the rest, where their warning is looked for.
 */
export function layoutStateGraph(graph: StateGraph): DiagramLayout {
  const known = new Set(graph.states.map((s) => s.name))
  const pairs = graph.transitions.flatMap((t) =>
    t.from.filter((from) => known.has(from) && known.has(t.to)).map((from) => ({ t, from })),
  )
  // Columns: the shortest number of transitions from the initial state.
  const rank = new Map<string, number>()
  if (known.has(graph.initial)) rank.set(graph.initial, 0)
  for (let queue = known.has(graph.initial) ? [graph.initial] : []; queue.length > 0; ) {
    const state = queue.shift() as string
    for (const { t, from } of pairs)
      if (from === state && !rank.has(t.to)) {
        rank.set(t.to, (rank.get(state) as number) + 1)
        queue = [...queue, t.to]
      }
  }
  const apart = graph.states.map((s) => s.name).filter((name) => !rank.has(name))
  const columnCount = rank.size > 0 ? Math.max(...rank.values()) + 1 : 0
  const order = new Map(graph.states.map((s, i) => [s.name, i]))
  const columns: string[][] = Array.from({ length: columnCount }, () => [])
  for (const state of graph.states) {
    const r = rank.get(state.name)
    if (r !== undefined) columns[r]?.push(state.name)
  }
  // Fewer crossings: each column in the order of where its states come from in the one before.
  const row = new Map<string, number>()
  columns.forEach((column, c) => {
    if (c > 0) {
      const at = (state: string) => {
        const sources = pairs
          .filter((p) => p.t.to === state && rank.get(p.from) === c - 1)
          .map((p) => row.get(p.from) as number)
        return sources.length ? sources.reduce((a, b) => a + b, 0) / sources.length : Infinity
      }
      column.sort((a, b) => at(a) - at(b) || (order.get(a) as number) - (order.get(b) as number))
    }
    column.forEach((state, i) => {
      row.set(state, i)
    })
  })

  const labels = new Map(graph.states.map((s) => [s.name, s.label]))
  const widthOf = (state: string) =>
    Math.max(MIN_NODE_WIDTH, Math.ceil((labels.get(state) ?? state).length * CHAR_WIDTH) + 32)
  const columnWidths = columns.map((column) => Math.max(0, ...column.map(widthOf)))
  const tallest = Math.max(
    0,
    ...columns.map((column) => column.length * NODE_HEIGHT + (column.length - 1) * ROW_GAP),
  )
  const loops = pairs.some((p) => p.from === p.t.to)
  const top = PADDING + (loops ? LOOP_ROOM : 0)
  const nodes = new Map<string, DiagramNode>()
  let left = PADDING + START_ROOM
  columns.forEach((column, c) => {
    const height = column.length * NODE_HEIGHT + (column.length - 1) * ROW_GAP
    column.forEach((state, i) => {
      const width = widthOf(state)
      nodes.set(state, {
        state,
        x: round(left + ((columnWidths[c] as number) - width) / 2),
        y: round(top + (tallest - height) / 2 + i * (NODE_HEIGHT + ROW_GAP)),
        width,
        height: NODE_HEIGHT,
      })
    })
    left += (columnWidths[c] as number) + COLUMN_GAP
  })
  const boxesBottom = top + tallest
  let right = Math.max(PADDING + START_ROOM, left - COLUMN_GAP)
  const isBack = (p: (typeof pairs)[number]) =>
    rank.has(p.from) &&
    rank.has(p.t.to) &&
    (rank.get(p.t.to) as number) < (rank.get(p.from) as number)
  const backCount = pairs.filter(isBack).length
  const lanesBottom = backCount > 0 ? boxesBottom + 30 + (backCount - 1) * LANE + 10 : boxesBottom
  // The states it can't reach: a row under the rest, from the first column.
  const apartTop = columnCount > 0 ? lanesBottom + 48 : top
  let apartLeft = PADDING + START_ROOM
  for (const state of apart) {
    const width = widthOf(state)
    nodes.set(state, { state, x: apartLeft, y: apartTop, width, height: NODE_HEIGHT })
    apartLeft += width + 56
  }
  if (apart.length) right = Math.max(right, apartLeft - 56)

  // Transitions between the same two states, in the same direction, side by side.
  const between = new Map<string, number>()
  const nth = (from: string, to: string) => {
    const key = `${from}→${to}`
    const n = between.get(key) ?? 0
    between.set(key, n + 1)
    return n
  }
  // Both ways between two boxes of a column: side by side too.
  const pairCount = new Map<string, number>()
  const nthPair = (a: string, b: string) => {
    const key = [a, b].sort().join('↔')
    const n = pairCount.get(key) ?? 0
    pairCount.set(key, n + 1)
    return n
  }
  const spread = (n: number) => (n % 2 === 0 ? 1 : -1) * Math.ceil(n / 2) * 10
  let lanes = 0
  let sideLanes = 0
  const edges: DiagramEdge[] = pairs.map(({ t, from }) => {
    const a = nodes.get(from) as DiagramNode
    const b = nodes.get(t.to) as DiagramNode
    const n = nth(from, t.to)
    const base = { transition: t.name, from, to: t.to }
    if (from === t.to) {
      const cx = a.x + a.width / 2
      const lift = 28 + n * 12
      return {
        ...base,
        kind: 'self',
        path: `M${round(cx - 12)} ${a.y} C${round(cx - 26)} ${round(a.y - lift)} ${round(cx + 26)} ${round(a.y - lift)} ${round(cx + 12)} ${a.y}`,
        labelX: round(cx),
        labelY: round(a.y - lift * 0.75 - 4),
      }
    }
    if (!rank.has(from) || !rank.has(t.to)) {
      // From a state apart: up to where it goes, or across its row.
      const across = !rank.has(t.to)
      const dy = spread(n)
      const sx = across ? (b.x > a.x ? a.x + a.width : a.x) : a.x + a.width / 2 + dy
      const sy = across ? a.y + a.height / 2 + dy : a.y
      const ex = across ? (b.x > a.x ? b.x : b.x + b.width) : b.x + b.width / 2 + dy
      const ey = across ? b.y + b.height / 2 + dy : b.y + b.height
      const c1 = across
        ? `${round((sx + ex) / 2)} ${round(sy)}`
        : `${round(sx)} ${round((sy + ey) / 2)}`
      const c2 = across
        ? `${round((sx + ex) / 2)} ${round(ey)}`
        : `${round(ex)} ${round((sy + ey) / 2)}`
      return {
        ...base,
        kind: 'apart',
        path: `M${round(sx)} ${round(sy)} C${c1} ${c2} ${round(ex)} ${round(ey)}`,
        labelX: round((sx + ex) / 2),
        labelY: round((sy + ey) / 2),
      }
    }
    const rankA = rank.get(from) as number
    const rankB = rank.get(t.to) as number
    if (rankB > rankA) {
      const dy = spread(n)
      const sx = a.x + a.width
      const sy = a.y + a.height / 2 + dy
      const ex = b.x
      const ey = b.y + b.height / 2 + dy
      const dx = (ex - sx) / 2
      return {
        ...base,
        kind: 'forward',
        path: `M${round(sx)} ${round(sy)} C${round(sx + dx)} ${round(sy)} ${round(ex - dx)} ${round(ey)} ${round(ex)} ${round(ey)}`,
        labelX: round((sx + ex) / 2),
        labelY: round((sy + ey) / 2),
      }
    }
    if (rankB === rankA && Math.abs((row.get(from) as number) - (row.get(t.to) as number)) === 1) {
      // Same column, next box: straight across the gap between them, label on the line.
      const down = (row.get(from) as number) < (row.get(t.to) as number)
      const dx = spread(nthPair(from, t.to))
      const sx = a.x + a.width / 2 + dx
      const sy = down ? a.y + a.height : a.y
      const ex = b.x + b.width / 2 + dx
      const ey = down ? b.y : b.y + b.height
      return {
        ...base,
        kind: 'same',
        path: `M${round(sx)} ${round(sy)} L${round(ex)} ${round(ey)}`,
        labelX: round((sx + ex) / 2),
        labelY: round((sy + ey) / 2),
      }
    }
    if (rankB === rankA) {
      // Same column, further away: an arc on its right.
      const columnRight = Math.max(a.x + a.width, b.x + b.width)
      const out = columnRight + 36 + sideLanes++ * LANE
      const sx = a.x + a.width
      const sy = a.y + a.height / 2
      const ex = b.x + b.width
      const ey = b.y + b.height / 2
      right = Math.max(right, out)
      return {
        ...base,
        kind: 'same',
        path: `M${round(sx)} ${round(sy)} C${round(out)} ${round(sy)} ${round(out)} ${round(ey)} ${round(ex)} ${round(ey)}`,
        labelX: round(0.125 * (sx + ex) + 0.75 * out),
        labelY: round((sy + ey) / 2),
      }
    }
    // Back to an earlier column: an arc under the boxes, one lane each.
    const depth = boxesBottom + 30 + lanes++ * LANE
    const sx = a.x + a.width / 2 + 8
    const sy = a.y + a.height
    const ex = b.x + b.width / 2 - 8
    const ey = b.y + b.height
    return {
      ...base,
      kind: 'back',
      path: `M${round(sx)} ${round(sy)} C${round(sx)} ${round(depth)} ${round(ex)} ${round(depth)} ${round(ex)} ${round(ey)}`,
      labelX: round((sx + ex) / 2),
      labelY: round(0.125 * (sy + ey) + 0.75 * depth),
    }
  })
  const bottom = apart.length ? apartTop + NODE_HEIGHT : lanesBottom
  const initial = nodes.get(graph.initial)
  const start = initial
    ? {
        x: PADDING + 6,
        y: round(initial.y + initial.height / 2),
        path: `M${PADDING + 12} ${round(initial.y + initial.height / 2)} L${initial.x} ${round(initial.y + initial.height / 2)}`,
      }
    : null
  return {
    width: round(right + PADDING + (sideLanes > 0 ? 40 : 0)),
    height: round(bottom + PADDING),
    nodes: graph.states.map((s) => nodes.get(s.name) as DiagramNode),
    edges,
    start,
  }
}
