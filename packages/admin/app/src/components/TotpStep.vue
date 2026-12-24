<script setup lang="ts">
import type { TotpChallenge } from '@easy-cms/core'
import { ref } from 'vue'
import { ApiError } from '../lib/api'
import { t } from '../lib/i18n'
import { confirmTotp, loadSession, MemberAccountError } from '../lib/session'
import { brandName } from '../lib/theme'
import RecoveryCodes from './RecoveryCodes.vue'
import TotpQr from './TotpQr.vue'

/**
 * What follows a right password: the code from an authenticator app, or setting one up when the
 * role must use it. `done` once signed in; `restart` to go back to the password.
 */
const props = defineProps<{ challenge: TotpChallenge }>()
const emit = defineEmits<{ done: []; restart: [] }>()
/** `autofocus` works only as a page loads, not for a field shown later. */
const vFocus = { mounted: (element: HTMLElement) => element.focus() }
const code = ref('')
const recovery = ref(false)
const codes = ref<string[] | null>(null)
const error = ref('')
const expired = ref(false)
const busy = ref(false)

async function submit() {
  busy.value = true
  error.value = ''
  try {
    codes.value = await confirmTotp(props.challenge.token, code.value)
    if (!codes.value) emit('done')
  } catch (e) {
    code.value = ''
    if (e instanceof MemberAccountError) error.value = t('login.member')
    else if (!(e instanceof ApiError)) error.value = String(e)
    else if (e.status === 429) error.value = t('login.locked')
    else if (e.fieldErrors.token) {
      expired.value = true
      error.value = t('totp.expired')
    } else if (e.fieldErrors.code)
      error.value = t(recovery.value ? 'totp.wrongRecovery' : 'totp.wrong')
    else error.value = e.message
  } finally {
    busy.value = false
  }
}
async function finish() {
  await loadSession()
  emit('done')
}
function swap() {
  recovery.value = !recovery.value
  code.value = ''
  error.value = ''
}
</script>

<template>
  <RecoveryCodes v-if="codes" :codes="codes" @done="finish" />
  <form v-else class="form" @submit.prevent="submit">
    <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
    <template v-if="!expired">
      <template v-if="challenge.step === 'setup' && challenge.uri && challenge.secret">
        <p class="muted">{{ t('totp.setupRequired') }}</p>
        <TotpQr :uri="challenge.uri" :secret="challenge.secret" />
      </template>
      <p v-else class="muted">{{ recovery ? t('totp.recoveryHint') : t('totp.enterHint', { name: brandName() }) }}</p>
      <label class="field">
        <span class="field-label">{{ challenge.step === 'setup' ? t('totp.thenCode') : recovery ? t('totp.recoveryCode') : t('totp.code') }}</span>
        <!-- Another key each way: the phone's keyboard changes with it. -->
        <input v-if="recovery" key="recovery" v-model="code" class="input code" autocomplete="off" autocapitalize="characters" spellcheck="false" required v-focus />
        <input v-else key="app" v-model="code" class="input code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required v-focus />
      </label>
      <button class="btn btn-primary" type="submit" :disabled="busy">{{ t(challenge.step === 'setup' ? 'totp.confirm' : 'totp.submit') }}</button>
      <button v-if="challenge.step === 'code'" type="button" class="btn btn-ghost btn-sm" @click="swap">{{ t(recovery ? 'totp.useApp' : 'totp.useRecovery') }}</button>
      <p v-if="recovery" class="muted small">{{ t('totp.noCodes') }}</p>
    </template>
    <button type="button" class="btn btn-ghost btn-sm" @click="emit('restart')">{{ t('totp.back') }}</button>
  </form>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.form p {
  margin: 0;
}
.code {
  font-family: var(--mono);
  font-size: 1.15rem;
  letter-spacing: 0.12em;
}
.small {
  font-size: 0.85rem;
  text-align: center;
}
.btn-ghost {
  align-self: center;
}
</style>
