/**
 * The State machine panel (#515): each collection's `stateMachine` drawn from the config that
 * runs, with what looks wrong in it. Read only: a state or transition goes to its code, where it
 * is changed. Where things go is core's (`@easy-cms/core/state-diagram`), as in the admin.
 */
import {
  type DiagramLayout,
  type DiagramState,
  type DiagramTransition,
  layoutStateGraph,
} from '@easy-cms/core/state-diagram'
import { createElement, Lock, TriangleAlert } from 'lucide'
import type { StudioMachine } from '../protocol'

export type Go = (collection: string, kind: 'state' | 'transition', name: string) => void

const SVG = 'http://www.w3.org/2000/svg'
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number> = {},
  ...children: (Node | string)[]
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
  element.append(...children)
  return element
}

/** A Lucide icon inside the drawing, at (x, y). */
const glyph = (node: Parameters<typeof createElement>[0], x: number, y: number, size = 12) =>
  createElement(node, {
    x,
    y,
    width: size,
    height: size,
    'aria-hidden': 'true',
    focusable: 'false',
    class: 'glyph',
  } as never)

/** A part of the drawing that goes to its code: by click, Enter or Space. */
function pressable(element: SVGGElement, label: string, go: () => void) {
  element.setAttribute('role', 'button')
  element.setAttribute('tabindex', '0')
  element.setAttribute('aria-label', label)
  element.addEventListener('click', go)
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    go()
  })
}

const markers = (t: DiagramTransition) =>
  [t.access ? 'access' : '', t.guard ? 'guard' : ''].filter(Boolean)

/** The drawing of one machine. */
export function drawMachine(machine: StudioMachine, go: Go): SVGSVGElement {
  const { graph } = machine
  const layout: DiagramLayout = layoutStateGraph(graph)
  const states = new Map(graph.states.map((s) => [s.name, s]))
  const transitions = new Map(graph.transitions.map((t) => [t.name, t]))
  const warned = new Map<string, string[]>()
  for (const warning of graph.warnings)
    warned.set(warning.state, [...(warned.get(warning.state) ?? []), warning.message])
  const arrow = `arrow-${machine.collection}`

  const root = svg('svg', {
    class: 'diagram',
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    role: 'group',
    'aria-label': `State machine of ${machine.label}`,
  })
  // Not bigger than drawn: a small machine stays small in a wide pane.
  root.style.maxWidth = `${Math.round(layout.width * 1.15)}px`
  // Nor much smaller: labels stay readable, and a narrow pane scrolls instead.
  root.style.minWidth = `${Math.round(layout.width * 0.8)}px`
  root.append(
    svg(
      'defs',
      {},
      svg(
        'marker',
        {
          id: arrow,
          viewBox: '0 0 10 10',
          refX: 9,
          refY: 5,
          markerWidth: 7,
          markerHeight: 7,
          orient: 'auto-start-reverse',
        },
        svg('path', { d: 'M0 0 L10 5 L0 10 z', class: 'arrowhead' }),
      ),
    ),
  )
  if (layout.start)
    root.append(
      svg(
        'g',
        { class: 'start', 'aria-hidden': 'true' },
        svg('circle', { cx: layout.start.x, cy: layout.start.y, r: 6 }),
        svg('path', { d: layout.start.path, 'marker-end': `url(#${arrow})` }),
      ),
    )

  for (const edge of layout.edges) {
    const transition = transitions.get(edge.transition) as DiagramTransition
    const marks = markers(transition)
    const text = svg('text', { x: edge.labelX, y: edge.labelY }, transition.label)
    if (marks.length) text.append(svg('tspan', { class: 'marks' }, ` [${marks.join(', ')}]`))
    const label = svg('g', { class: 'label' }, svg('rect'), text)
    const group = svg(
      'g',
      { class: 'edge', 'data-transition': edge.transition, 'data-from': edge.from },
      svg('path', { d: edge.path, class: 'line', 'marker-end': `url(#${arrow})` }),
      svg('path', { d: edge.path, class: 'hit' }),
      label,
      svg(
        'title',
        {},
        `${transition.label}: ${states.get(edge.from)?.label} → ${states.get(edge.to)?.label}` +
          (marks.length ? `\n${marks.join(' and ')} decided by its code` : ''),
      ),
    )
    pressable(
      group,
      `Transition ${transition.label}, from ${states.get(edge.from)?.label} to ${states.get(edge.to)?.label}${marks.length ? `, with ${marks.join(' and ')}` : ''}. Go to its code.`,
      () => go(machine.collection, 'transition', edge.transition),
    )
    root.append(group)
  }

  for (const node of layout.nodes) {
    const state = states.get(node.state) as DiagramState
    const warnings = warned.get(node.state) ?? []
    const group = svg('g', {
      class: 'state',
      'data-state': node.state,
      ...(state.initial ? { 'data-initial': '' } : {}),
      ...(state.final ? { 'data-final': '' } : {}),
      ...(warnings.length ? { 'data-warning': '' } : {}),
    })
    group.append(
      svg('rect', { x: node.x, y: node.y, width: node.width, height: node.height, rx: 8 }),
    )
    // Final: a second border inside, as state diagrams draw an end.
    if (state.final)
      group.append(
        svg('rect', {
          class: 'inner',
          x: node.x + 3,
          y: node.y + 3,
          width: node.width - 6,
          height: node.height - 6,
          rx: 6,
        }),
      )
    group.append(
      svg('text', { x: node.x + node.width / 2, y: node.y + node.height / 2 }, state.label),
    )
    if (state.locks) group.append(glyph(Lock, node.x + 6, node.y + 4, 10))
    if (warnings.length)
      group.append(glyph(TriangleAlert, node.x + node.width - 16, node.y + 4, 12))
    const notes = [
      state.initial ? 'initial' : '',
      state.final ? 'final' : '',
      state.locks ? 'locks fields' : '',
    ].filter(Boolean)
    group.append(
      svg('title', {}, [state.label, ...notes.map((n) => `(${n})`), ...warnings].join('\n')),
    )
    pressable(
      group,
      `State ${state.label}${notes.length ? `, ${notes.join(', ')}` : ''}${warnings.length ? `. ${warnings.join('. ')}` : ''}. Go to its code.`,
      () => go(machine.collection, 'state', node.state),
    )
    root.append(group)
  }
  return root
}

/** A background behind each transition's label, as wide as its text: once it is shown. */
function fitLabels(drawing: HTMLElement) {
  for (const label of drawing.querySelectorAll('.label')) {
    const text = label.querySelector('text') as SVGTextElement
    const rect = label.querySelector('rect') as SVGRectElement
    const box = text.getBBox()
    if (box.width === 0) return
    rect.setAttribute('x', String(box.x - 4))
    rect.setAttribute('y', String(box.y - 1))
    rect.setAttribute('width', String(box.width + 8))
    rect.setAttribute('height', String(box.height + 2))
    rect.setAttribute('rx', '4')
  }
}

/** The panel under the code: shown while the config has a state machine. */
export function machinesPanel(go: Go) {
  const panel = $<HTMLDetailsElement>('machines')
  const title = $('machines-title')
  const select = $<HTMLSelectElement>('machines-collection')
  const count = $('machines-count')
  const drawing = $('machines-diagram')
  const list = $('machines-warnings')
  let machines: StudioMachine[] = []

  function draw() {
    const machine = machines.find((m) => m.collection === select.value) ?? machines[0]
    if (!machine) return
    title.textContent = machines.length === 1 ? `State machine · ${machine.label}` : 'State machine'
    const warnings = machines.reduce((sum, m) => sum + m.graph.warnings.length, 0)
    count.hidden = warnings === 0
    count.textContent = String(warnings)
    count.title = `${warnings} warning${warnings === 1 ? '' : 's'}`
    drawing.replaceChildren(drawMachine(machine, go))
    fitLabels(drawing)
    list.replaceChildren(
      ...machine.graph.warnings.map((warning) => {
        const item = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        button.dataset.state = warning.state
        button.append(
          createElement(TriangleAlert, { 'aria-hidden': 'true', focusable: 'false' }),
          warning.message,
        )
        button.addEventListener('click', () => go(machine.collection, 'state', warning.state))
        item.append(button)
        return item
      }),
    )
  }

  select.addEventListener('change', draw)
  // Closed, nothing has a size: the labels get theirs when it opens.
  panel.addEventListener('toggle', () => {
    if (panel.open) fitLabels(drawing)
  })

  return {
    /** The machines of the config that just ran: drawn again, or the panel hidden. */
    show(next: StudioMachine[]) {
      machines = next
      panel.hidden = next.length === 0
      select.hidden = next.length < 2
      const chosen = select.value
      select.replaceChildren(...next.map((m) => new Option(m.label, m.collection)))
      if (next.some((m) => m.collection === chosen)) select.value = chosen
      draw()
    },
  }
}
