<script setup lang="ts">
import type { AdminField, StateTransitionRecord } from '@easy-cms/core'
import { ref, watch } from 'vue'
import { api } from '../lib/api'
import { formatDate, label, t } from '../lib/i18n'

/** A document's state history (ADR-0076): each transition, who made it and when, newest first. */
const props = defineProps<{
  collection: string
  doc: string | number
  /** The state field, for the states' labels. */
  field: AdminField | undefined
  /** A transition's label (its button's). */
  labelOf: (name: string) => string
  /** Changes after every transition or save, so the list reloads. */
  reloadKey: unknown
}>()
const entries = ref<StateTransitionRecord[] | null>(null)

async function load() {
  const path = `/${props.collection}/${encodeURIComponent(String(props.doc))}/transitions`
  entries.value =
    (await api<{ docs: StateTransitionRecord[] }>('GET', path).catch(() => null))?.docs ?? null
}
watch(() => [props.collection, props.doc, props.reloadKey], load, { immediate: true })

/** A state's label from the field's options. */
const stateLabel = (value: string) =>
  label(props.field?.options?.find((o) => o.value === value)?.label, value)
</script>

<template>
  <section v-if="entries" class="card side-card state-history" :aria-label="t('state.history')">
    <h2>{{ t('state.history') }}</h2>
    <p v-if="!entries.length" class="muted small">{{ t('state.none') }}</p>
    <ol v-else>
      <li v-for="entry in entries" :key="String(entry.id)">
        <span class="line">
          <strong>{{ labelOf(entry.transition) }}</strong>
          <span class="muted">{{ stateLabel(entry.from) }} → {{ stateLabel(entry.to) }}</span>
        </span>
        <span class="muted small">
          {{ formatDate(entry.createdAt) }}<template v-if="entry.userName"> · {{ t('state.by', { name: entry.userName }) }}</template>
        </span>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.state-history h2 {
  margin: 0 0 0.6rem;
  font-size: 0.9rem;
  font-weight: 600;
}
.state-history ol {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.state-history li {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  overflow-wrap: anywhere;
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  font-size: 0.85rem;
}
.small {
  font-size: 0.78rem;
}
</style>
