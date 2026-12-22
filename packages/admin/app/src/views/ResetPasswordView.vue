<script setup lang="ts">
import type { TotpChallenge } from '@easy-cms/core'
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ApiKeysPanel from '../components/ApiKeysPanel.vue'
import AuthCard from '../components/AuthCard.vue'
import ProviderButtons from '../components/ProviderButtons.vue'
import TotpStep from '../components/TotpStep.vue'
import { ApiError, api } from '../lib/api'
import { locale, t } from '../lib/i18n'
import { resetPassword, session } from '../lib/session'
import { settings } from '../lib/settings'

/** The page behind a password link: a forgotten password, or an invitation. */
const route = useRoute()
const router = useRouter()
const token = typeof route.query.token === 'string' ? route.query.token : ''
const state = ref<'checking' | 'ready' | 'invalid' | 'keys' | 'member'>('checking')
const purpose = ref<'reset' | 'invite'>('reset')
const email = ref('')
const password = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)
/** The password is set; the account signs in with a code too. */
const challenge = ref<TotpChallenge | null>(null)

onMounted(async () => {
  try {
    const found = await api<{ email: string; purpose: 'reset' | 'invite' }>(
      'GET',
      `/auth/reset-password?token=${encodeURIComponent(token)}`,
    )
    email.value = found.email
    purpose.value = found.purpose
    state.value = 'ready'
  } catch {
    state.value = 'invalid'
  }
})

/** After a reset, the user's API keys (if any) are offered for revoking first. */
async function signedIn() {
  challenge.value = null
  if (purpose.value === 'reset') state.value = 'keys'
  else await router.replace('/')
}

async function submit() {
  error.value = ''
  if (password.value !== confirm.value) {
    error.value = t('reset.mismatch')
    return
  }
  busy.value = true
  try {
    const { member } = await resetPassword(token, password.value, locale.value)
    // A site member can't use the admin: they stay here, signed in on the site.
    if (member) state.value = 'member'
    else await signedIn()
  } catch (e) {
    if (e instanceof ApiError && e.totp) challenge.value = e.totp
    else if (e instanceof ApiError && e.fieldErrors.token) state.value = 'invalid'
    else
      error.value = e instanceof ApiError ? (e.fieldErrors.password?.[0] ?? e.message) : String(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AuthCard v-if="challenge" :title="t(challenge.step === 'setup' ? 'totp.setupTitle' : 'totp.enter')">
    <TotpStep :challenge="challenge" @done="signedIn" @restart="router.replace({ name: 'login' })" />
  </AuthCard>
  <AuthCard v-else :title="state === 'member' ? t('reset.memberTitle') : purpose === 'invite' ? t('reset.inviteTitle') : t('reset.title')">
    <p v-if="state === 'checking'" class="muted">…</p>
    <div v-else-if="state === 'invalid'" class="form">
      <p class="notice notice-error" role="alert">{{ t('reset.invalid') }}</p>
      <RouterLink v-if="!session.user" :to="{ name: 'forgot-password' }" class="link">{{ t('reset.again') }}</RouterLink>
    </div>
    <div v-else-if="state === 'member'" class="form">
      <p class="notice" role="status">{{ t('reset.memberDone') }}</p>
      <a v-if="settings.siteURL" :href="settings.siteURL" class="btn btn-primary">{{ t('member.toSite') }}</a>
    </div>
    <div v-else-if="state === 'keys'" class="form">
      <p class="notice" role="status">{{ t('reset.done') }}</p>
      <ApiKeysPanel after-reset @loaded="(count) => count || router.replace('/')" @done="router.replace('/')" />
    </div>
    <form v-else class="form" @submit.prevent="submit">
      <p class="muted">{{ t(purpose === 'invite' ? 'reset.inviteIntro' : 'reset.intro', { email }) }}</p>
      <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
      <input type="email" class="visually-hidden" autocomplete="username" :value="email" readonly tabindex="-1" aria-hidden="true" />
      <label class="field">
        <span class="field-label">{{ t('reset.password') }}</span>
        <input v-model="password" class="input" type="password" autocomplete="new-password" minlength="8" required autofocus />
      </label>
      <label class="field">
        <span class="field-label">{{ t('reset.confirm') }}</span>
        <input v-model="confirm" class="input" type="password" autocomplete="new-password" minlength="8" required />
      </label>
      <button class="btn btn-primary" type="submit" :disabled="busy">{{ t(purpose === 'invite' ? 'reset.inviteSubmit' : 'reset.submit') }}</button>
      <!-- An invitation can be taken with an outside account instead of a password. -->
      <template v-if="purpose === 'invite' && session.providers.length">
        <p class="or"><span>{{ t('sso.orProvider') }}</span></p>
        <ProviderButtons />
      </template>
    </form>
  </AuthCard>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.or {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin: 0.25rem 0 0;
  color: var(--faint);
  font-size: 0.8rem;
}
.or::before,
.or::after {
  content: '';
  flex: 1;
  border-top: 1px solid var(--border);
}
.link {
  align-self: center;
  font-size: 0.875rem;
}
</style>
