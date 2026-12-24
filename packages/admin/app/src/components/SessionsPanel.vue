<script setup lang="ts">
import type { OwnSessions, SessionSummary } from '@easy-cms/core'
import { computed, onMounted, ref } from 'vue'
import { ApiError, api } from '../lib/api'
import { asOwner } from '../lib/confirm-owner'
import { formatDate, t } from '../lib/i18n'
import { session } from '../lib/session'
import { notify } from '../lib/toast'

/** Where the user is signed in, to end what they don't recognise. */
const sessions = ref<SessionSummary[]>([])
const busy = ref(false)
/** This browser first, then the ones used last; a long list is folded. */
const FIRST = 5
const all = ref(false)
const shown = computed(() => (all.value ? sessions.value : sessions.value.slice(0, FIRST)))

async function load() {
  sessions.value = await api<OwnSessions>('GET', '/auth/sessions')
    .then((r) => [...r.docs].sort((a, b) => Number(b.current) - Number(a.current)))
    .catch(() => [])
}
onMounted(load)

/** The order matters: Edge and Opera also say Chrome, and Chrome also says Safari. */
const BROWSERS: [RegExp, string][] = [
  [/Edg/, 'Edge'],
  [/OPR/, 'Opera'],
  [/Firefox|FxiOS/, 'Firefox'],
  [/Chrome|CriOS/, 'Chrome'],
  [/Safari/, 'Safari'],
]
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad/, 'iOS'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS/, 'macOS'],
  [/Linux|CrOS/, 'Linux'],
]
const named = (list: [RegExp, string][], agent: string) => list.find(([re]) => re.test(agent))?.[1]
function browser(agent: string | null): string {
  const name = named(BROWSERS, agent ?? '')
  const system = named(SYSTEMS, agent ?? '')
  if (name && system) return t('sessions.browser', { browser: name, system })
  return name ?? system ?? agent?.slice(0, 40) ?? t('sessions.unknown')
}
function method(id: string | null): string {
  if (!id) return ''
  if (id === 'password') return ` · ${t('sessions.withPassword')}`
  return ` · ${session.schema?.providers?.find((p) => p.id === id)?.name ?? id}`
}

async function end(id?: SessionSummary['id']) {
  busy.value = true
  try {
    const path = id === undefined ? '/auth/sessions' : `/auth/sessions/${id}`
    const done = await asOwner(() => api<{ ended: number }>('DELETE', path))
    if (done) notify('success', t('sessions.ended'))
  } catch (e) {
    notify('error', e instanceof ApiError ? e.message : String(e))
  } finally {
    busy.value = false
    await load()
  }
}
</script>

<template>
  <section v-if="sessions.length" class="card sessions" aria-labelledby="sessions-heading">
    <h2 id="sessions-heading" class="section-title">{{ t('sessions.title') }}</h2>
    <p class="muted hint">{{ t('sessions.hint') }}</p>
    <ul class="list">
      <li v-for="s in shown" :key="String(s.id)">
        <span class="who">
          <strong>{{ browser(s.userAgent) }}</strong>
          <span class="muted small">{{ s.current ? t('sessions.current') : t('sessions.lastUsed', { date: formatDate(s.lastUsedAt) }) }}{{ method(s.method) }}</span>
        </span>
        <button v-if="!s.current" type="button" class="btn btn-sm btn-ghost" :disabled="busy" @click="end(s.id)">{{ t('sessions.end') }}</button>
      </li>
    </ul>
    <div v-if="sessions.length > 2" class="row">
      <button v-if="sessions.length > shown.length" type="button" class="btn btn-sm" @click="all = true">{{ t('sessions.showAll', { count: sessions.length }) }}</button>
      <button type="button" class="btn btn-sm" :disabled="busy" @click="end()">{{ t('sessions.endOthers') }}</button>
    </div>
  </section>
</template>

<style scoped>
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.hint {
  margin: 0;
  font-size: 0.875rem;
}
.section-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
}
.list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.list li {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.6rem 0;
  border-top: 1px solid var(--border);
}
.who {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.small {
  font-size: 0.8rem;
}
</style>
