<script setup lang="ts">
import type { AdminField } from '@easy-cms/core'
import { Plus } from '@lucide/vue'
import { computed, inject, ref, watch } from 'vue'
import DocumentDrawer from '../components/DocumentDrawer.vue'
import { api, type Doc, type Paginated, toQuery } from '../lib/api'
import { titleOf } from '../lib/fields'
import { formatDate, formatNumber, label, singularize, t } from '../lib/i18n'
import { FORM } from '../lib/plugins'
import { findCollection } from '../lib/session'

/**
 * A `join` field (ADR-0082): the documents of another collection whose relationship points at
 * this one, newest first. Read here, with the user's access, because the form loads at depth 0.
 */
const props = defineProps<{ field: AdminField; labelId: string }>()

const form = inject(FORM, null)
const join = computed(() => props.field.join)
const target = computed(() => (join.value ? findCollection(join.value.collection) : undefined))
const id = computed(() => form?.id.value ?? null)
const readable = computed(() => !target.value || target.value.permissions.read)
const singular = computed(() =>
  label(target.value?.labels?.singular, singularize(join.value?.collection ?? '')),
)

const docs = ref<Doc[]>([])
const total = ref(0)
const more = ref(false)
const loading = ref(false)
const failed = ref(false)

async function load() {
  const j = join.value
  if (!j || id.value === null || !readable.value) return
  loading.value = true
  failed.value = false
  try {
    const result = await api<Paginated<Doc>>(
      'GET',
      `/${j.collection}${toQuery({
        where: { [j.on]: { equals: id.value } },
        sort: j.sort,
        limit: j.limit,
        depth: 0,
        draft: true,
      })}`,
    )
    docs.value = result.docs
    total.value = result.totalDocs
    more.value = result.hasNextPage
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
// Again when the page reads the document again: an action may have added to the list.
watch([id, () => form?.loads?.value], load, { immediate: true })

/** The relationship's value for a new document: this one, or a list holding it. */
const onField = computed(() => target.value?.fields.find((f) => f.name === join.value?.on))
// Created in place, as a relationship's "Create": for small collections.
const canCreate = computed(() => {
  const collection = target.value
  return (
    id.value !== null &&
    !!collection?.permissions.create &&
    !collection.drafts &&
    !collection.versions &&
    !collection.preview &&
    collection.slug !== 'media' &&
    collection.slug !== 'media-folders'
  )
})
const creating = ref(false)
const initial = computed(() =>
  join.value && id.value !== null
    ? { [join.value.on]: onField.value?.hasMany ? [id.value] : id.value }
    : undefined,
)
function created() {
  creating.value = false
  void load()
}

/** The other collection's list, filtered to the documents pointing here. */
const allLink = computed(() =>
  join.value && id.value !== null
    ? {
        name: 'list',
        params: { slug: join.value.collection },
        query: { [`where[${join.value.on}][equals]`]: String(id.value) },
      }
    : undefined,
)
</script>

<template>
  <!-- No role="status" while loading: the page's toasts are its status (one per page). -->
  <div class="join" role="group" :aria-labelledby="labelId" :aria-busy="loading" data-ecms="join-field">
    <p v-if="id === null" class="muted join-note">{{ t('join.saveFirst') }}</p>
    <p v-else-if="!readable" class="muted join-note">{{ t('join.noAccess') }}</p>
    <template v-else>
      <p v-if="loading && !docs.length" class="muted join-note loading-line">
        <span class="spinner" aria-hidden="true" />{{ t('common.loading') }}
      </p>
      <p v-else-if="failed" class="field-error">{{ t('join.failed') }}</p>
      <p v-else-if="!docs.length" class="muted join-note">{{ t('join.empty') }}</p>
      <ul v-else class="join-list">
        <li v-for="doc in docs" :key="String(doc.id)">
          <RouterLink :to="{ name: 'edit', params: { slug: join?.collection, id: String(doc.id) } }" class="join-title">
            {{ titleOf(target, doc) }}
          </RouterLink>
          <time class="muted join-date" :datetime="String(doc.createdAt ?? '')">{{ formatDate(doc.createdAt) }}</time>
        </li>
      </ul>
      <div class="join-actions">
        <button v-if="canCreate" type="button" class="btn btn-ghost btn-sm" @click="creating = true">
          <Plus :size="15" aria-hidden="true" />
          {{ t('edit.create', { label: singular }) }}
        </button>
        <RouterLink v-if="more && allLink" :to="allLink" class="btn btn-ghost btn-sm join-all">
          {{ t('join.seeAll', { count: formatNumber(total) }) }}
        </RouterLink>
      </div>
    </template>
    <DocumentDrawer
      v-if="creating && join"
      :slug="join.collection"
      :id="null"
      :initial="initial"
      @saved="created"
      @close="creating = false"
    />
  </div>
</template>

<style scoped>
.join {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.join-note {
  margin: 0;
}
.join-list {
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
}
.join-list li {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.5rem 0.75rem;
}
.join-list li + li {
  border-top: 1px solid var(--border);
}
.join-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.join-date {
  flex: none;
  font-size: 0.85em;
}
.join-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.join-actions:empty {
  display: none;
}
</style>
