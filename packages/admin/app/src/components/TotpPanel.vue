<script setup lang="ts">
import type { TotpSetup, TotpStatus } from '@easy-cms/core'
import { computed, onMounted, ref } from 'vue'
import { ApiError, api } from '../lib/api'
import { formatDate, locale, t } from '../lib/i18n'
import { session } from '../lib/session'
import { notify } from '../lib/toast'
import ConfirmDialog from './ConfirmDialog.vue'
import RecoveryCodes from './RecoveryCodes.vue'
import TotpQr from './TotpQr.vue'

/** The authenticator app: on Account, your own; on a user's page, for admins, theirs to reset. */
const props = defineProps<{ userId?: number | string | undefined; email?: string | undefined }>()
/** `autofocus` works only as a page loads, not for a field shown later. */
const vFocus = { mounted: (element: HTMLElement) => element.focus() }
const own = computed(
  () => props.userId === undefined || String(props.userId) === String(session.user?.id),
)
const status = ref<TotpStatus | null>(null)
/** What the password (and code) being asked are for. */
const asking = ref<'setup' | 'recovery-codes' | 'off' | null>(null)
const setup = ref<TotpSetup | null>(null)
const codes = ref<string[] | null>(null)
const password = ref('')
const code = ref('')
const error = ref('')
const busy = ref(false)
const resetting = ref(false)

async function load() {
  const query =
    props.userId === undefined ? '' : `?user=${encodeURIComponent(String(props.userId))}`
  status.value = await api<TotpStatus>('GET', `/auth/totp${query}`).catch(() => null)
}
onMounted(load)

function ask(what: typeof asking.value) {
  asking.value = what
  setup.value = null
  password.value = ''
  code.value = ''
  error.value = ''
}

/** Runs one request of the panel, its errors said in the panel. */
async function run(request: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try {
    await request()
  } catch (e) {
    code.value = ''
    if (!(e instanceof ApiError)) error.value = String(e)
    else if (e.status === 429) error.value = t('login.locked')
    else if (e.fieldErrors.password) error.value = t('login.failed')
    else if (e.fieldErrors.code) error.value = t('totp.wrong')
    else error.value = e.errors[0]?.message ?? e.message
  } finally {
    busy.value = false
  }
}
const submit = () =>
  run(async () => {
    const body = { password: password.value, code: code.value, locale: locale.value }
    if (asking.value === 'setup') {
      setup.value = await api<TotpSetup>('POST', '/auth/totp/setup', body)
      code.value = ''
    } else if (asking.value === 'recovery-codes') {
      codes.value = (
        await api<{ recoveryCodes: string[] }>('POST', '/auth/totp/recovery-codes', body)
      ).recoveryCodes
      ask(null)
      await load()
    } else {
      await api('POST', '/auth/totp/off', body)
      ask(null)
      notify('success', t('totp.turnedOff'))
      await load()
    }
  })
const confirm = () =>
  run(async () => {
    codes.value = (
      await api<{ recoveryCodes: string[] }>('POST', '/auth/totp/confirm', {
        token: setup.value?.token,
        code: code.value,
        locale: locale.value,
      })
    ).recoveryCodes
    ask(null)
    notify('success', t('totp.turnedOn'))
    await load()
  })
async function reset() {
  resetting.value = false
  await run(async () => {
    await api('POST', '/auth/totp/reset', { user: props.userId, locale: locale.value })
    notify('success', t('totp.resetDone'))
    await load()
  })
}
</script>

<template>
  <section v-if="status && (status.enabled || status.available)" class="card totp" aria-labelledby="totp-heading">
    <h2 id="totp-heading" class="section-title">{{ codes ? t('totp.codesTitle') : t('totp.title') }}</h2>
    <RecoveryCodes v-if="codes" :codes="codes" @done="codes = null" />
    <template v-else>
      <p class="muted hint">{{ t(own ? 'totp.hint' : 'totp.hintAdmin') }}</p>
      <p>
        <strong>{{ status.enabled && status.enabledAt ? t('totp.on', { date: formatDate(status.enabledAt) }) : t('totp.off') }}</strong>
        <template v-if="status.enabled && (!own || status.recoveryCodesLeft > 3)"> · {{ t('totp.codesLeft', { count: status.recoveryCodesLeft }) }}</template>
      </p>
      <p v-if="own && status.enabled && status.recoveryCodesLeft <= 3" class="notice">{{ t('totp.fewCodes', { count: status.recoveryCodesLeft }) }}</p>
      <p v-if="status.required && (own || !status.enabled)" class="muted hint">{{ t(!own ? 'totp.userRequired' : status.enabled ? 'totp.requiredOn' : 'totp.required') }}</p>
      <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>

      <form v-if="setup" class="form" @submit.prevent="confirm">
        <TotpQr :uri="setup.uri" :secret="setup.secret" />
        <label class="field">
          <span class="field-label">{{ t('totp.thenCode') }}</span>
          <input v-model="code" class="input" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required v-focus />
        </label>
        <div class="row">
          <button type="submit" class="btn btn-primary" :disabled="busy">{{ t('totp.confirm') }}</button>
          <button type="button" class="btn btn-ghost" @click="ask(null)">{{ t('totp.cancel') }}</button>
        </div>
      </form>
      <form v-else-if="asking" class="form" @submit.prevent="submit">
        <input type="email" class="visually-hidden" autocomplete="username" :value="session.user?.email" readonly tabindex="-1" aria-hidden="true" />
        <label class="field">
          <span class="field-label">{{ t('totp.password') }}</span>
          <input v-model="password" class="input" type="password" autocomplete="current-password" required v-focus />
        </label>
        <label v-if="status.enabled" class="field">
          <span class="field-label">{{ t('totp.currentCode') }}</span>
          <input v-model="code" class="input" autocomplete="one-time-code" required />
        </label>
        <div class="row">
          <button type="submit" :class="['btn', asking === 'off' ? 'btn-danger' : 'btn-primary']" :disabled="busy">{{ t(asking === 'off' ? 'totp.turnOff' : 'totp.continue') }}</button>
          <button type="button" class="btn btn-ghost" @click="ask(null)">{{ t('totp.cancel') }}</button>
        </div>
      </form>
      <div v-else-if="own" class="row">
        <button v-if="!status.enabled" type="button" class="btn btn-sm" @click="ask('setup')">{{ t('totp.turnOn') }}</button>
        <template v-else>
          <button type="button" class="btn btn-sm" @click="ask('recovery-codes')">{{ t('totp.newCodes') }}</button>
          <button type="button" class="btn btn-sm" @click="ask('setup')">{{ t('totp.replace') }}</button>
          <button v-if="!status.required" type="button" class="btn btn-sm btn-ghost" @click="ask('off')">{{ t('totp.turnOff') }}</button>
        </template>
      </div>
      <div v-else-if="status.enabled" class="row">
        <button type="button" class="btn btn-sm" :disabled="busy" @click="resetting = true">{{ t('totp.reset') }}</button>
        <span class="field-hint">{{ t('totp.resetHint') }}</span>
      </div>
    </template>
    <ConfirmDialog
      :open="resetting"
      :message="t('totp.resetConfirm', { email: email ?? '' })"
      :confirm-label="t('totp.reset')"
      @confirm="reset"
      @cancel="resetting = false"
    />
  </section>
</template>

<style scoped>
.totp {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.section-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
}
.totp p {
  margin: 0;
}
.hint {
  font-size: 0.875rem;
}
.form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-width: 24rem;
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
</style>
