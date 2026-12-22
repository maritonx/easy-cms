<script setup lang="ts">
import { renderSVG } from 'uqr'
import { computed } from 'vue'
import { t } from '../lib/i18n'

/** A new authenticator app to set up: the QR code, and the key to type where it can't be scanned. */
const props = defineProps<{ uri: string; secret: string }>()
/** Drawn here: the secret in it never goes to another service. An image, so it stays black on white. */
const image = computed(
  () => `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(props.uri, { border: 2 }))}`,
)
const key = computed(() => props.secret.replace(/(.{4})(?=.)/g, '$1 '))
</script>

<template>
  <div class="qr">
    <p>{{ t('totp.scan') }}</p>
    <img :src="image" :alt="t('totp.qr')" width="200" height="200" />
    <p class="muted small">{{ t('totp.manual') }} <code>{{ key }}</code></p>
  </div>
</template>

<style scoped>
.qr {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.qr p {
  margin: 0;
}
img {
  align-self: center;
  border-radius: var(--radius-sm);
}
.small {
  font-size: 0.85rem;
}
code {
  overflow-wrap: anywhere;
  font-family: var(--mono);
}
</style>
