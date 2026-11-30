<script setup lang="ts">
import type { AdminCollection } from '@easy-cms/core'
import { MoveRight } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { actionLabel, useActions } from '../lib/actions'
import { ApiError, api, type Doc } from '../lib/api'
import {
  BOARD_LIMIT,
  type BoardColumn,
  type BoardMove,
  boardColumns,
  type CardAccess,
  columnOf,
  groupCards,
  moveTo,
} from '../lib/board'
import { titleOf } from '../lib/fields'
import { formatDate, label, t } from '../lib/i18n'
import { notify } from '../lib/toast'
import ActionDialog from './ActionDialog.vue'

/**
 * The list's Board mode (Kanban, #512): a column per value of `admin.board.groupBy`, each card a
 * document. Dragging a card, or its "Move to…" button, updates the field, or makes the state
 * machine's transition between the two states (with its form, access and guard).
 */
const props = defineProps<{
  collection: AdminCollection
  /** The documents to show: the list's search and filters. */
  load: () => Promise<{ docs: Doc[]; tooMany: boolean }>
  /** Changes when the search or filters do, so the board loads again. */
  reloadKey: string
  /** Where a card opens. */
  linkOf: (id: Doc['id']) => string
}>()
const emit = defineEmits<{ open: [to: string] }>()

const docs = ref<Doc[]>([])
const tooMany = ref(false)
const loading = ref(true)
const error = ref('')
let loads = 0

async function refetch() {
  const current = ++loads
  loading.value = true
  try {
    const found = await props.load()
    if (current !== loads) return
    docs.value = found.docs
    tooMany.value = found.tooMany
    error.value = ''
  } catch (e) {
    if (current === loads) error.value = (e as Error).message
  } finally {
    if (current === loads) loading.value = false
  }
}
watch(() => props.reloadKey, refetch, { immediate: true })
defineExpose({ refetch })

const columns = computed(() => boardColumns(props.collection))
const groups = computed(() => groupCards(props.collection, docs.value))
const cardFields = computed(() =>
  (props.collection.board?.fields ?? [])
    .map((name) => props.collection.fields.find((f) => f.name === name))
    .filter((f) => f !== undefined),
)

/** A value as a card shows it: an option's label, a date, or the text. */
function shown(name: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  const field = props.collection.fields.find((f) => f.name === name)
  if (field?.type === 'select' && typeof value === 'string')
    return label(field.options?.find((o) => o.value === value)?.label, value)
  if (field?.type === 'date' && typeof value === 'string') return formatDate(value)
  if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no')
  if (typeof value === 'object') return ''
  return String(value)
}

// --- What a card may do: loaded when it is picked up (drag, "Move to…") ------------------------

const access = ref(new Map<string, CardAccess>())
async function loadAccess(doc: Doc): Promise<CardAccess | undefined> {
  const key = String(doc.id)
  const known = access.value.get(key)
  if (known) return known
  try {
    const found = await api<CardAccess>(
      'GET',
      `/admin/ui/access/${props.collection.slug}/${encodeURIComponent(key)}`,
    )
    access.value = new Map(access.value).set(key, found)
    return found
  } catch {
    return undefined
  }
}
const moveOf = (doc: Doc, column: BoardColumn) =>
  moveTo(props.collection, doc, column.value, access.value.get(String(doc.id)))

/** Why a card can't go to a column, for the "Move to…" list and after a drop. */
function reasonOf(move: BoardMove): string {
  if (move.kind === 'blocked') return move.reason
  if (move.kind !== 'none') return ''
  return move.reason === 'no-transition'
    ? t('board.noTransition')
    : move.reason === 'locked'
      ? t('board.locked')
      : move.reason === 'forbidden'
        ? t('common.forbidden')
        : ''
}

// --- Moving -----------------------------------------------------------------------------------

const actions = useActions(
  () => props.collection.slug,
  async () => {
    access.value = new Map()
    await refetch()
  },
)
const saving = ref(false)

async function move(doc: Doc, column: BoardColumn) {
  const plan = moveTo(props.collection, doc, column.value, await loadAccess(doc))
  if (plan.kind === 'none') {
    const why = reasonOf(plan)
    if (why) notify('error', why)
    return
  }
  if (plan.kind === 'blocked') {
    notify('error', plan.reason)
    return
  }
  if (plan.kind === 'transition') {
    // Its form or confirmation opens first, as for the edit page's button.
    actions.start(plan.action, { id: doc.id })
    return
  }
  saving.value = true
  try {
    const field = props.collection.board?.groupBy ?? ''
    await api('PATCH', `/${props.collection.slug}/${encodeURIComponent(String(doc.id))}?depth=0`, {
      [field]: column.value,
    })
    notify(
      'success',
      t('board.moved', {
        title: titleOf(props.collection, doc) || `#${doc.id}`,
        column: column.label,
      }),
    )
  } catch (e) {
    notify(
      'error',
      e instanceof ApiError ? (e.errors[0]?.message ?? e.message) : (e as Error).message,
    )
  } finally {
    saving.value = false
    access.value = new Map()
    await refetch()
  }
}

// Dragging: native drag and drop, as the media library's folders.
const dragging = ref<Doc | null>(null)
const over = ref<string | null>(null)
function onDragStart(doc: Doc, e: DragEvent) {
  dragging.value = doc
  e.dataTransfer?.setData('text/plain', String(doc.id))
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  void loadAccess(doc)
}
function onDragEnd() {
  dragging.value = null
  over.value = null
}
/** Whether the card being dragged may go to a column (greyed out otherwise). */
function accepts(column: BoardColumn): boolean {
  const doc = dragging.value
  if (!doc) return true
  const plan = moveOf(doc, column)
  return plan.kind === 'update' || plan.kind === 'transition'
}
function onDragOver(column: BoardColumn, e: DragEvent) {
  if (!dragging.value || !accepts(column)) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  over.value = String(column.value)
}
function onDrop(column: BoardColumn) {
  const doc = dragging.value
  onDragEnd()
  if (doc && columnOf(props.collection, doc) !== column.value) void move(doc, column)
}

// "Move to…": the keyboard's way, listing every column and why some can't be chosen.
const dialog = ref<HTMLDialogElement>()
const moving = ref<Doc | null>(null)
async function startMove(doc: Doc) {
  moving.value = doc
  dialog.value?.showModal()
  await loadAccess(doc)
}
function chooseMove(column: BoardColumn) {
  const doc = moving.value
  dialog.value?.close()
  if (doc) void move(doc, column)
}

function open(doc: Doc, e: MouseEvent) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
  e.preventDefault()
  emit('open', props.linkOf(doc.id))
}
const title = (doc: Doc) => titleOf(props.collection, doc) || `#${doc.id}`
</script>

<template>
  <div class="board-wrap" :aria-busy="loading || saving">
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="tooMany" class="notice notice-warning">{{ t('board.tooMany', { count: BOARD_LIMIT }) }}</p>
    <div class="board" role="list" :aria-label="t('board.board')">
      <section
        v-for="column in columns"
        :key="String(column.value)"
        role="listitem"
        :class="['column', 'card', { over: over === String(column.value), refuse: dragging && !accepts(column) && columnOf(collection, dragging) !== column.value }]"
        :aria-label="column.label"
        :data-column="column.value ?? ''"
        @dragover="onDragOver(column, $event)"
        @dragleave="over = null"
        @drop.prevent="onDrop(column)"
      >
        <h2 class="column-head">
          <span>{{ column.label }}</span>
          <span class="count">{{ groups.get(String(column.value))?.length ?? 0 }}</span>
        </h2>
        <ul class="cards">
          <li
            v-for="doc in groups.get(String(column.value)) ?? []"
            :key="String(doc.id)"
            :class="['board-card', { lifted: dragging?.id === doc.id }]"
            draggable="true"
            :data-id="doc.id"
            @dragstart="onDragStart(doc, $event)"
            @dragend="onDragEnd"
          >
            <a :href="linkOf(doc.id)" class="card-title" @click="open(doc, $event)">{{ title(doc) }}</a>
            <dl v-if="cardFields.length" class="card-fields">
              <template v-for="field in cardFields" :key="field.name">
                <div v-if="shown(field.name, doc[field.name])">
                  <dt>{{ label(field.label, field.name) }}</dt>
                  <dd>{{ shown(field.name, doc[field.name]) }}</dd>
                </div>
              </template>
            </dl>
            <button
              type="button"
              class="btn btn-ghost btn-sm btn-icon move"
              :aria-label="t('board.moveCard', { title: title(doc) })"
              :title="t('board.moveTo')"
              @click="startMove(doc)"
            >
              <MoveRight :size="15" aria-hidden="true" />
            </button>
          </li>
        </ul>
        <p v-if="!loading && !(groups.get(String(column.value))?.length)" class="empty muted small">{{ t('board.empty') }}</p>
      </section>
    </div>

    <dialog
      ref="dialog"
      class="dialog card move-dialog"
      aria-labelledby="board-move-heading"
      @cancel.prevent="dialog?.close()"
      @close="moving = null"
    >
      <h2 id="board-move-heading">{{ t('board.moveTitle', { title: moving ? title(moving) : '' }) }}</h2>
      <ul v-if="moving" class="targets">
        <li v-for="column in columns" :key="String(column.value)">
          <button
            type="button"
            class="btn target"
            :disabled="!['update', 'transition'].includes(moveOf(moving, column).kind)"
            @click="chooseMove(column)"
          >
            <span>{{ column.label }}</span>
            <span v-if="moveOf(moving, column).kind === 'transition'" class="muted small">
              {{ actionLabel((moveOf(moving, column) as { action: Parameters<typeof actionLabel>[0] }).action) }}
            </span>
            <span v-else-if="columnOf(collection, moving) === column.value" class="muted small">{{ t('board.current') }}</span>
            <span v-else-if="reasonOf(moveOf(moving, column))" class="muted small">{{ reasonOf(moveOf(moving, column)) }}</span>
          </button>
        </li>
      </ul>
      <div class="actions">
        <button type="button" class="btn" @click="dialog?.close()">{{ t('common.cancel') }}</button>
      </div>
    </dialog>
    <ActionDialog
      :pending="actions.pending.value"
      :errors="actions.errors.value"
      :busy="actions.busy.value"
      @submit="actions.submit"
      @cancel="actions.cancel"
    />
  </div>
</template>

<style scoped>
.board {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(15rem, 1fr);
  gap: 0.75rem;
  overflow-x: auto;
  padding-bottom: 0.5rem;
  align-items: start;
}
.column {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-height: 8rem;
  padding: 0.75rem;
  transition: background 0.12s, opacity 0.12s;
}
.column.over {
  outline: 2px solid var(--brand);
  outline-offset: -2px;
}
.column.refuse {
  opacity: 0.5;
}
.column-head {
  display: flex;
  justify-content: space-between;
  margin: 0;
  font-size: 0.85rem;
  font-weight: 600;
}
.count {
  color: var(--muted, #6b7280);
  font-weight: 500;
}
.cards {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.board-card {
  position: relative;
  padding: 0.6rem 2.2rem 0.6rem 0.7rem;
  border: 1px solid var(--border);
  border-radius: var(--radius, 8px);
  background: var(--surface);
  cursor: grab;
}
.board-card.lifted {
  opacity: 0.5;
}
.card-title {
  display: block;
  font-size: 0.9rem;
  font-weight: 600;
  color: inherit;
  overflow-wrap: anywhere;
}
.card-fields {
  display: grid;
  gap: 0.15rem;
  margin: 0.35rem 0 0;
  font-size: 0.78rem;
}
.card-fields div {
  display: flex;
  gap: 0.35rem;
}
.card-fields dt {
  color: var(--muted, #6b7280);
}
.card-fields dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.move {
  position: absolute;
  top: 0.35rem;
  right: 0.35rem;
}
.targets {
  display: grid;
  gap: 0.35rem;
  margin: 0.75rem 0;
  padding: 0;
  list-style: none;
}
.target {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  width: 100%;
  text-align: left;
}
.small {
  font-size: 0.78rem;
}
</style>
