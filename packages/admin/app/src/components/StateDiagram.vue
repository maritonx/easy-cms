<script setup lang="ts">
import type { AdminField, StateGraph } from '@easy-cms/core'
import { layoutStateGraph } from '@easy-cms/core/state-diagram'
import { computed } from 'vue'
import { label, t } from '../lib/i18n'
import { moveKind, movesFrom } from '../lib/state-diagram'

/**
 * A document's state machine as a small diagram (ADR-0076): where it is, and where it can go from
 * here. Laid out by core, top to bottom, as Studio draws the same machine left to right (#515).
 * Read only: the transitions are the buttons above.
 */
const props = defineProps<{
  graph: StateGraph
  /** The document's state: the initial one for a new document. */
  state: string
  /** The state field, for the states' labels. */
  field: AdminField | undefined
  /** A transition's label (its button's). */
  labelOf: (name: string) => string
  /** Transitions this user may make now, and why others from here can't run yet. */
  available: readonly string[]
  blocked: Readonly<Record<string, string>>
}>()

/** A state's label from the field's options, in the admin's language. */
const stateLabel = (value: string) =>
  label(props.field?.options?.find((o) => o.value === value)?.label, value)

/** The graph with the admin's labels: the layout sizes boxes from them. */
const graph = computed<StateGraph>(() => ({
  ...props.graph,
  states: props.graph.states.map((s) => ({ ...s, label: stateLabel(s.name) })),
  transitions: props.graph.transitions.map((tr) => ({ ...tr, label: props.labelOf(tr.name) })),
}))
const layout = computed(() => layoutStateGraph(graph.value, { direction: 'down' }))
const states = computed(() => new Map(graph.value.states.map((s) => [s.name, s])))
const transitions = computed(() => new Map(graph.value.transitions.map((tr) => [tr.name, tr])))

/** What a transition is to this document now. */
const edgeKind = (name: string, from: string) =>
  moveKind(name, from, props.state, props.available, props.blocked)
/** Where it can go from here, for the lines under the drawing and screen readers. */
const next = computed(() =>
  movesFrom(graph.value, props.state, props.available, props.blocked).map((move) => ({
    name: move.name,
    text: `${move.label} → ${stateLabel(move.to)}`,
    reason: move.reason,
  })),
)
const summary = computed(() =>
  [
    t('state.now', { state: stateLabel(props.state) }),
    next.value.length
      ? t('state.next', {
          list: next.value.map((n) => (n.reason ? `${n.text} (${n.reason})` : n.text)).join(', '),
        })
      : t('state.nowhere'),
  ].join(' '),
)
const arrow = `state-arrow-${Math.random().toString(36).slice(2, 8)}`
/** Roughly a 12px label's width, for its background (no layout pass needed). */
const labelWidth = (text: string) => Math.ceil(text.length * 6.4) + 10
</script>

<template>
  <section class="card side-card state-diagram" :aria-label="t('state.diagram')">
    <h2>{{ t('state.diagram') }}</h2>
    <svg
      class="drawing"
      :viewBox="`0 0 ${layout.width} ${layout.height}`"
      :style="{ maxWidth: `${layout.width}px` }"
      role="img"
      :aria-label="summary"
    >
      <defs>
        <marker
          v-for="kind in ['other', 'open']"
          :id="`${arrow}-${kind}`"
          :key="kind"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0 0 L10 5 L0 10 z" :class="`head ${kind}`" />
        </marker>
      </defs>
      <g v-if="layout.start" class="start">
        <circle :cx="layout.start.x" :cy="layout.start.y" r="5" />
        <path :d="layout.start.path" :marker-end="`url(#${arrow}-other)`" />
      </g>
      <g
        v-for="edge in layout.edges"
        :key="`${edge.transition}:${edge.from}`"
        class="edge"
        :data-transition="edge.transition"
        :data-kind="edgeKind(edge.transition, edge.from)"
      >
        <path
          :d="edge.path"
          :marker-end="`url(#${arrow}-${edgeKind(edge.transition, edge.from) === 'open' ? 'open' : 'other'})`"
        />
        <rect
          :x="edge.labelX - labelWidth(transitions.get(edge.transition)?.label ?? '') / 2"
          :y="edge.labelY - 9"
          :width="labelWidth(transitions.get(edge.transition)?.label ?? '')"
          height="18"
          rx="4"
        />
        <text :x="edge.labelX" :y="edge.labelY">{{ transitions.get(edge.transition)?.label }}</text>
        <title>{{ blocked[edge.transition] && edge.from === state ? `${transitions.get(edge.transition)?.label}: ${blocked[edge.transition]}` : transitions.get(edge.transition)?.label }}</title>
      </g>
      <g
        v-for="node in layout.nodes"
        :key="node.state"
        class="state"
        :data-state="node.state"
        :data-current="node.state === state ? '' : undefined"
      >
        <rect :x="node.x" :y="node.y" :width="node.width" :height="node.height" rx="8" />
        <rect
          v-if="states.get(node.state)?.final"
          class="inner"
          :x="node.x + 3"
          :y="node.y + 3"
          :width="node.width - 6"
          :height="node.height - 6"
          rx="6"
        />
        <text :x="node.x + node.width / 2" :y="node.y + node.height / 2">
          {{ states.get(node.state)?.label }}
        </text>
      </g>
    </svg>
    <ul v-if="next.length" class="next">
      <li v-for="item in next" :key="item.name" :data-blocked="item.reason ? '' : undefined">
        {{ item.text }}<span v-if="item.reason" class="muted"> · {{ item.reason }}</span>
      </li>
    </ul>
    <p v-else class="muted small">{{ t('state.nowhere') }}</p>
  </section>
</template>

<style scoped>
.state-diagram h2 {
  margin: 0 0 0.6rem;
  font-size: 0.9rem;
  font-weight: 600;
}
.drawing {
  display: block;
  width: 100%;
  height: auto;
  margin: 0 auto;
  font-size: 12px;
  font-family: var(--font);
}
text {
  text-anchor: middle;
  dominant-baseline: central;
  fill: var(--text);
}
.start circle,
.head.other {
  fill: var(--faint);
}
.head.open {
  fill: var(--accent);
}
.start path,
.edge path {
  fill: none;
  stroke: var(--border-strong);
  stroke-width: 1.5;
}
.edge rect {
  fill: var(--surface);
}
.edge text {
  fill: var(--text-muted);
}
.edge[data-kind="open"] path {
  stroke: var(--accent);
  stroke-width: 2;
}
.edge[data-kind="open"] text {
  fill: var(--accent-ink);
  font-weight: 600;
}
.edge[data-kind="blocked"] path {
  stroke: var(--faint);
  stroke-dasharray: 4 3;
}
.state rect {
  fill: var(--surface);
  stroke: var(--border-strong);
  stroke-width: 1.5;
}
.state .inner {
  fill: none;
}
.state[data-current] > rect:first-of-type {
  fill: var(--accent);
  stroke: var(--accent);
}
.state[data-current] .inner {
  stroke: var(--accent-text);
}
.state[data-current] text {
  fill: var(--accent-text);
  font-weight: 600;
}
.next {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin: 0.6rem 0 0;
  padding: 0;
  list-style: none;
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
.small {
  font-size: 0.78rem;
}
</style>
