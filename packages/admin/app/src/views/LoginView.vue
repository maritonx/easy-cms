<script setup lang="ts">
import type { TotpChallenge } from '@easy-cms/core'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AuthCard from '../components/AuthCard.vue'
import ProviderButtons from '../components/ProviderButtons.vue'
import TotpStep from '../components/TotpStep.vue'
import { ApiError } from '../lib/api'
import { t } from '../lib/i18n'
import { homePath, login, MemberAccountError, session } from '../lib/session'

const router = useRouter()
const route = useRoute()
const email = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)
/** The password was right: a code from an app comes next. */
const challenge = ref<TotpChallenge | null>(null)

/** Back from a provider without signing in (`?sso=<outcome>`). */
const SSO_ERRORS = [
  'no-account',
  'link-first',
  'unverified',
  'inactive',
  'failed',
  'expired',
  'cancelled',
  'no-role',
  'no-groups',
  'no-mfa',
] as const
const ssoError = computed(() => {
  const code = route.query.sso
  return SSO_ERRORS.find((c) => c === code)
})
/** Without passwords (`auth.password: false`), the password form is for admins, folded away. */
const showPassword = ref(session.password)

/** Why logging in failed, for the person at the form. */
function failure(e: unknown): string {
  if (e instanceof MemberAccountError) return t('login.member')
  if (!(e instanceof ApiError)) return t('login.failed')
  if (e.status === 429) return t('login.locked')
  // `auth.password: false`: the password was right, but only admins use one.
  if (e.status === 401 && e.message.startsWith('Sign in with')) return t('sso.useProvider')
  // The password was right, but the account signed up and hasn't confirmed its email yet.
  if (e.status === 401 && e.message.startsWith('Confirm your email')) return t('login.unconfirmed')
  return t('login.failed')
}

async function open() {
  const redirect =
    typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
      ? route.query.redirect
      : homePath()
  await router.replace(redirect)
}

async function submit() {
  busy.value = true
  error.value = ''
  try {
    await login(email.value, password.value)
    await open()
  } catch (e) {
    if (e instanceof ApiError && e.totp) {
      challenge.value = e.totp
      password.value = ''
    } else error.value = failure(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AuthCard v-if="challenge" :title="t(challenge.step === 'setup' ? 'totp.setupTitle' : 'totp.enter')">
    <TotpStep :challenge="challenge" @done="open" @restart="challenge = null" />
  </AuthCard>
  <AuthCard v-else :title="t('login.title')">
    <p v-if="ssoError" class="notice notice-error sso-error" role="alert">{{ t(`sso.error.${ssoError}`) }}</p>
    <template v-if="session.providers.length">
      <ProviderButtons />
      <p v-if="showPassword" class="or"><span>{{ t('sso.or') }}</span></p>
      <button v-else type="button" class="btn btn-ghost btn-sm admins" @click="showPassword = true">
        {{ t(session.passwordFor === 'breakGlass' ? 'sso.passwordBreakGlass' : 'sso.passwordAdmins') }}
      </button>
    </template>
    <form v-if="showPassword" class="form" @submit.prevent="submit">
      <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
      <label class="field">
        <span class="field-label">{{ t('login.email') }}</span>
        <input v-model="email" class="input" type="email" autocomplete="username" required :autofocus="!session.providers.length" />
      </label>
      <label class="field">
        <span class="field-label">{{ t('login.password') }}</span>
        <input v-model="password" class="input" type="password" autocomplete="current-password" required />
      </label>
      <button class="btn btn-primary" type="submit" :disabled="busy">{{ t('login.submit') }}</button>
      <RouterLink v-if="session.passwordReset && session.password" :to="{ name: 'forgot-password' }" class="forgot">
        {{ t('login.forgot') }}
      </RouterLink>
    </form>
  </AuthCard>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.sso-error {
  margin: 0 0 1rem;
}
.or {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin: 1.1rem 0;
  color: var(--faint);
  font-size: 0.8rem;
}
.or::before,
.or::after {
  content: '';
  flex: 1;
  border-top: 1px solid var(--border);
}
.admins {
  display: block;
  margin: 1rem auto 0;
}
.forgot {
  align-self: center;
  font-size: 0.875rem;
}
</style>
