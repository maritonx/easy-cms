<script setup lang="ts">
import type { AdminField } from '@easy-cms/core'
import { computed, nextTick, ref } from 'vue'
import { errorLabel } from '../lib/error-label'
import { fieldInputId } from '../lib/error-target'
import { t } from '../lib/i18n'

/**
 * After a save that failed: every field to fix, each a link to it. Takes focus, so screen readers
 * read it and keyboard users start from it.
 */
const props = defineProps<{
  errors: Record<string, string[]>
  fields: readonly AdminField[]
}>()
const emit = defineEmits<{ go: [path: string] }>()
const root = ref<HTMLElement>()

const items = computed(() =>
  Object.entries(props.errors).map(([path, messages]) => ({
    path,
    label: errorLabel(props.fields, path),
    message: messages.join(' '),
  })),
)

async function focus() {
  await nextTick()
  root.value?.focus()
}
defineExpose({ focus })
</script>

<template>
  <div v-if="items.length" ref="root" class="error-summary" role="alert" tabindex="-1">
    <strong>{{ t('form.errorSummary', { n: items.length }) }}</strong>
    <ul>
      <li v-for="item in items" :key="item.path">
        <a :href="`#${fieldInputId(item.path)}`" @click.prevent="emit('go', item.path)">{{ item.label }}</a>:
        {{ item.message }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.error-summary {
  padding: 0.85rem 1rem;
  border: 1px solid var(--danger);
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  color: var(--text);
}
.error-summary:focus {
  outline: 2px solid var(--danger);
  outline-offset: 2px;
}
ul {
  margin: 0.4rem 0 0;
  padding-left: 1.2rem;
}
a {
  color: var(--danger);
  font-weight: 600;
}
</style>
