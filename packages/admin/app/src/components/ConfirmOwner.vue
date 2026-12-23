<script setup lang="ts">
import type { OwnSessions, UserIdentity } from '@easy-cms/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError, api } from '../lib/api'
import { asking } from '../lib/confirm-owner'
import { t } from '../lib/i18n'
import { session } from '../lib/session'
import { settings } from '../lib/settings'
import ProviderIcon from './ProviderIcon.vue'

/** Asks whoever is signed in to prove it is them, for `asOwner`. */
const dialog = ref<HTMLDialogElement>()
const needs = ref<OwnSessions['confirm'] | null>(null)
const linked = ref<string[]>([])
const password = ref('')
const code = ref('')
const error = ref('')
const busy = ref(false)
const providers = computed(() =>
  (session.schema?.providers ?? []).filter((p) => linked.value.includes(p.id)),
)
const back = encodeURIComponent(`${settings.adminPath.replace(/\/+$/, '')}/account`)

watch(asking, async (open) => {
  if (!open) return dialog.value?.close()
  password.value = ''
  code.value = ''
  error.value = ''
  needs.value = null
  dialog.value?.showModal()
  try {
    needs.value = (await api<OwnSessions>('GET', '/auth/sessions')).confirm
    if (!needs.value.password)
      linked.value = (await api<UserIdentity[]>('GET', '/auth/identities')).map((i) => i.provider)
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : String(e)
  }
})
/** Left the page with the question open: the request doesn't go on. */
onBeforeUnmount(() => asking.value?.(false))

async function submit() {
  busy.value = true
  error.value = ''
  try {
    await api('POST', '/auth/confirm', { password: password.value, code: code.value })
    asking.value?.(true)
  } catch (e) {
    code.value = ''
    if (!(e instanceof ApiError)) error.value = String(e)
    else if (e.status === 429) error.value = t('login.locked')
    else if (e.fieldErrors.password) error.value = t('confirmOwner.wrong')
    else if (e.fieldErrors.code) error.value = t('totp.wrong')
    else error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <dialog ref="dialog" class="dialog card" aria-labelledby="confirm-owner" @cancel.prevent="asking?.(false)">
    <h2 id="confirm-owner" class="section-title">{{ t('confirmOwner.title') }}</h2>
    <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
    <form v-if="needs?.password" class="form" @submit.prevent="submit">
      <p class="muted">{{ t('confirmOwner.password') }}</p>
      <input type="email" class="visually-hidden" autocomplete="username" :value="session.user?.email" readonly tabindex="-1" aria-hidden="true" />
      <label class="field">
        <span class="field-label">{{ t('totp.password') }}</span>
        <input v-model="password" class="input" type="password" autocomplete="current-password" required />
      </label>
      <label v-if="needs.code" class="field">
        <span class="field-label">{{ t('totp.currentCode') }}</span>
        <input v-model="code" class="input" autocomplete="one-time-code" required />
      </label>
      <div class="row">
        <button type="button" class="btn" @click="asking?.(false)">{{ t('common.cancel') }}</button>
        <button type="submit" class="btn btn-primary" :disabled="busy">{{ t('totp.continue') }}</button>
      </div>
    </form>
    <div v-else class="form">
      <p v-if="needs" class="muted">{{ t('confirmOwner.provider') }}</p>
      <a v-for="p in providers" :key="p.id" class="btn" :href="`${settings.apiPath}/auth/${p.id}/login?again&redirect=${back}`">
        <ProviderIcon :icon="p.icon" :size="15" /> {{ p.name }}
      </a>
      <div class="row">
        <button type="button" class="btn" @click="asking?.(false)">{{ t('common.cancel') }}</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.dialog {
  width: min(24rem, calc(100vw - 2rem));
  padding: 1.25rem;
  color: var(--text);
  box-shadow: var(--shadow);
}
.dialog::backdrop {
  background: rgb(0 0 0 / 35%);
}
.section-title {
  margin: 0 0 0.75rem;
  font-size: 1.05rem;
  font-weight: 600;
}
.form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.form p {
  margin: 0;
}
.form .btn {
  gap: 0.45rem;
}
.row {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
</style>
