<script setup lang="ts">
import { Check, Copy, Download } from '@lucide/vue'
import { ref } from 'vue'
import { t } from '../lib/i18n'
import { brandName } from '../lib/theme'

/** Recovery codes right after they were made: only hashes are kept, so they show once. */
const props = defineProps<{ codes: readonly string[] }>()
const emit = defineEmits<{ done: [] }>()
const copied = ref(false)

async function copy() {
  try {
    await navigator.clipboard.writeText(props.codes.join('\n'))
    copied.value = true
  } catch {
    // Clipboard blocked: the codes are on screen, and can be downloaded.
  }
}
function download() {
  const url = URL.createObjectURL(
    new Blob([`${brandName()}\n\n${props.codes.join('\n')}\n`], { type: 'text/plain' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = 'recovery-codes.txt'
  link.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div class="codes">
    <p class="muted">{{ t('totp.codesText') }}</p>
    <ul>
      <li v-for="code in codes" :key="code"><code>{{ code }}</code></li>
    </ul>
    <div class="row">
      <button type="button" class="btn btn-sm" @click="copy">
        <component :is="copied ? Check : Copy" :size="15" aria-hidden="true" />
        {{ copied ? t('totp.copied') : t('totp.copy') }}
      </button>
      <button type="button" class="btn btn-sm" @click="download">
        <Download :size="15" aria-hidden="true" /> {{ t('totp.download') }}
      </button>
    </div>
    <button type="button" class="btn btn-primary" @click="emit('done')">{{ t('totp.saved') }}</button>
  </div>
</template>

<style scoped>
.codes {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.codes p {
  margin: 0;
}
ul {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.35rem 1rem;
  margin: 0;
  padding: 0.8rem 1rem;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  list-style: none;
}
code {
  font-family: var(--mono);
  font-size: 0.95rem;
}
.row {
  display: flex;
  gap: 0.5rem;
}
</style>
