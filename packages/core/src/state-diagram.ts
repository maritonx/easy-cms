// A state machine as a diagram (ADR-0076, #515): its states and transitions as plain data, what
// looks wrong in it, and where to draw each part. No Node.js imports and no drawing: Studio and
// the admin bundle this file as `@easy-cms/core/state-diagram` and draw it their own way (left to
// right in Studio, top to bottom in the edit page's side panel), so both look alike. `access` and `guard` are code: the diagram says they exist, nothing more.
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
/** Roughly a character of a 12px sans-serif label. */
const CHAR_WIDTH = 7.2
/** Room before the first column (row, going down) for the start dot and its line. */
const START_ROOM = 40
/**
 * Spacing: going right (Studio's wide pane), and going down (the admin's side panel, where every
 * pixel saved is a bigger label). `lane`: how far apart the arcs of transitions going back are;
 * `away`: how far past the boxes the first one is.
 */
const SPACE = {
  right: { pad: 20, minWidth: 88, inner: 32, away: 30, lane: 22 },
  down: { pad: 12, minWidth: 64, inner: 20, away: 24, lane: 18 },
}

const round = (n: number) => Math.round(n * 10) / 10

/** Options of `layoutStateGraph`. */
export interface LayoutOptions {
  /**
   * `right` (default): from the initial state rightwards, a column per step, for a wide pane like
   * Studio's. `down`: downwards, a row per step, for a narrow one like the admin's side panel.
   */
  readonly direction?: 'right' | 'down'
}

/** A box along the steps (`u`) and across them (`v`): x and y going right, y and x going down. */
interface Box {
  u: number
  v: number
  /** Its length along the steps, and across them. */
  lu: number
  lv: number
}

/**
 * Where to draw a state machine: states in columns (rows, going down) by how many transitions
 * they are from the initial one, transitions forward as curves between them, back as arcs beside
 * all the boxes (under them going right, on their right going down), within a column straight to
 * the next box or as an arc past it. States the initial one can't reach go in a line of their own
 * past the rest, where their warning is looked for.
 */
export function layoutStateGraph(graph: StateGraph, options: LayoutOptions = {}): DiagramLayout {
  const down = options.direction === 'down'
  const { pad, minWidth, inner, away, lane } = SPACE[down ? 'down' : 'right']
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
  const neighbours = (p: (typeof pairs)[number]) =>
    rank.has(p.from) &&
    rank.get(p.from) === rank.get(p.t.to) &&
    Math.abs((row.get(p.from) as number) - (row.get(p.t.to) as number)) === 1

  const labels = new Map(graph.states.map((s) => [s.name, s.label]))
  const widthOf = (state: string) =>
    Math.max(minWidth, Math.ceil((labels.get(state) ?? state).length * CHAR_WIDTH) + inner)
  const lu = (state: string) => (down ? NODE_HEIGHT : widthOf(state))
  const lv = (state: string) => (down ? widthOf(state) : NODE_HEIGHT)
  // Between columns: room for a label going right, less going down (labels lie across the line).
  const stepGap = down ? 68 : 104
  // Between boxes of a column: going down, the label of a transition between them fits across.
  const longest = Math.max(
    0,
    ...pairs.filter(neighbours).map((p) => Math.ceil(p.t.label.length * 6.6) + 16),
  )
  const crossGap = down ? Math.max(48, longest) : 40
  const loopRoom = down ? 60 : 34
  const loops = pairs.some((p) => p.from === p.t.to)
  const vStart = pad + (loops ? loopRoom : 0)
  const extentOf = (column: string[]) =>
    column.reduce((sum, state) => sum + lv(state), 0) + Math.max(0, column.length - 1) * crossGap
  const widest = Math.max(0, ...columns.map(extentOf))
  const boxes = new Map<string, Box>()
  let u = pad + START_ROOM
  for (const column of columns) {
    const length = Math.max(0, ...column.map(lu))
    let v = vStart + (widest - extentOf(column)) / 2
    for (const state of column) {
      boxes.set(state, { u: u + (length - lu(state)) / 2, v, lu: lu(state), lv: lv(state) })
      v += lv(state) + crossGap
    }
    u += length + stepGap
  }
  const boxesEnd = vStart + widest
  let uEnd = Math.max(pad + START_ROOM, u - stepGap)
  const isBack = (p: (typeof pairs)[number]) =>
    rank.has(p.from) &&
    rank.has(p.t.to) &&
    (rank.get(p.t.to) as number) < (rank.get(p.from) as number)
  const backCount = pairs.filter(isBack).length
  const lanesEnd = backCount > 0 ? boxesEnd + away + (backCount - 1) * lane + 10 : boxesEnd
  // The states it can't reach: a line past the rest, from the first column.
  const apartV = columnCount > 0 ? lanesEnd + (down ? 64 : 48) : vStart
  let apartU = pad + START_ROOM
  for (const state of apart) {
    boxes.set(state, { u: apartU, v: apartV, lu: lu(state), lv: lv(state) })
    apartU += lu(state) + (down ? 40 : 56)
  }
  if (apart.length) uEnd = Math.max(uEnd, apartU - (down ? 40 : 56))

  /** A point, as SVG takes it. */
  const at = (pu: number, pv: number) =>
    down ? `${round(pv)} ${round(pu)}` : `${round(pu)} ${round(pv)}`
  const curve = (points: [number, number][]) => {
    const [first, ...rest] = points.map(([pu, pv]) => at(pu, pv))
    return rest.length === 1 ? `M${first} L${rest[0]}` : `M${first} C${rest.join(' ')}`
  }
  const label = (pu: number, pv: number) =>
    down ? { labelX: round(pv), labelY: round(pu) } : { labelX: round(pu), labelY: round(pv) }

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
  const edges: DiagramEdge[] = pairs.map((pair) => {
    const { t, from } = pair
    const a = boxes.get(from) as Box
    const b = boxes.get(t.to) as Box
    const n = nth(from, t.to)
    const base = { transition: t.name, from, to: t.to }
    const mu = (box: Box) => box.u + box.lu / 2
    const mv = (box: Box) => box.v + box.lv / 2
    if (from === t.to) {
      // A loop before the box, across the steps: above it going right, left of it going down.
      const c = mu(a)
      const lift = 28 + n * 12
      return {
        ...base,
        kind: 'self',
        path: curve([
          [c - 12, a.v],
          [c - 26, a.v - lift],
          [c + 26, a.v - lift],
          [c + 12, a.v],
        ]),
        ...label(c, a.v - lift * 0.75 - (down ? 14 : 4)),
      }
    }
    if (!rank.has(from) || !rank.has(t.to)) {
      // From a state apart: back to where it goes, or along its line.
      const along = !rank.has(t.to)
      const d = spread(n)
      const s: [number, number] = along
        ? [b.u > a.u ? a.u + a.lu : a.u, mv(a) + d]
        : [mu(a) + d, a.v]
      const e: [number, number] = along
        ? [b.u > a.u ? b.u : b.u + b.lu, mv(b) + d]
        : [mu(b) + d, b.v + b.lv]
      const c1: [number, number] = along ? [(s[0] + e[0]) / 2, s[1]] : [s[0], (s[1] + e[1]) / 2]
      const c2: [number, number] = along ? [(s[0] + e[0]) / 2, e[1]] : [e[0], (s[1] + e[1]) / 2]
      return {
        ...base,
        kind: 'apart',
        path: curve([s, c1, c2, e]),
        ...label((s[0] + e[0]) / 2, (s[1] + e[1]) / 2),
      }
    }
    const rankA = rank.get(from) as number
    const rankB = rank.get(t.to) as number
    if (rankB > rankA) {
      const d = spread(n)
      const s: [number, number] = [a.u + a.lu, mv(a) + d]
      const e: [number, number] = [b.u, mv(b) + d]
      const half = (e[0] - s[0]) / 2
      return {
        ...base,
        kind: 'forward',
        path: curve([s, [s[0] + half, s[1]], [e[0] - half, e[1]], e]),
        ...label((s[0] + e[0]) / 2, (s[1] + e[1]) / 2),
      }
    }
    if (neighbours(pair)) {
      // Same column, next box: straight across the gap between them, label on the line.
      const onward = (row.get(from) as number) < (row.get(t.to) as number)
      const d = spread(nthPair(from, t.to))
      const s: [number, number] = [mu(a) + d, onward ? a.v + a.lv : a.v]
      const e: [number, number] = [mu(b) + d, onward ? b.v : b.v + b.lv]
      return {
        ...base,
        kind: 'same',
        path: curve([s, e]),
        ...label((s[0] + e[0]) / 2, (s[1] + e[1]) / 2),
      }
    }
    if (rankB === rankA) {
      // Same column, further away: an arc past the column.
      const out = Math.max(a.u + a.lu, b.u + b.lu) + 36 + sideLanes++ * lane
      const s: [number, number] = [a.u + a.lu, mv(a)]
      const e: [number, number] = [b.u + b.lu, mv(b)]
      uEnd = Math.max(uEnd, out)
      return {
        ...base,
        kind: 'same',
        path: curve([s, [out, s[1]], [out, e[1]], e]),
        ...label(0.125 * (s[0] + e[0]) + 0.75 * out, (s[1] + e[1]) / 2),
      }
    }
    // Back to an earlier column: an arc beside all the boxes, one lane each.
    const depth = boxesEnd + away + lanes++ * lane
    const s: [number, number] = [mu(a) + 8, a.v + a.lv]
    const e: [number, number] = [mu(b) - 8, b.v + b.lv]
    return {
      ...base,
      kind: 'back',
      path: curve([s, [s[0], depth], [e[0], depth], e]),
      ...label((s[0] + e[0]) / 2, 0.125 * (s[1] + e[1]) + 0.75 * depth),
    }
  })
  // Going down, a lane's label lies across it: room for half of one past the last.
  const vEnd =
    (apart.length ? apartV + Math.max(...apart.map(lv)) : lanesEnd) +
    (down && backCount > 0 && !apart.length ? 24 : 0)
  const initial = boxes.get(graph.initial)
  const start = initial
    ? (() => {
        const c = initial.v + initial.lv / 2
        const [x, y] = down ? [c, pad + 6] : [pad + 6, c]
        return {
          x: round(x),
          y: round(y),
          path: curve([
            [pad + 12, c],
            [initial.u, c],
          ]),
        }
      })()
    : null
  const uSize = round(uEnd + pad + (sideLanes > 0 ? 40 : 0))
  const vSize = round(vEnd + pad)
  return {
    width: down ? vSize : uSize,
    height: down ? uSize : vSize,
    nodes: graph.states.map((s) => {
      const box = boxes.get(s.name) as Box
      return down
        ? { state: s.name, x: round(box.v), y: round(box.u), width: box.lv, height: box.lu }
        : { state: s.name, x: round(box.u), y: round(box.v), width: box.lu, height: box.lv }
    }),
    edges,
    start,
  }
}
