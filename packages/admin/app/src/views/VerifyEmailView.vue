<script setup lang="ts">
import type { TotpChallenge } from '@easy-cms/core'
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AuthCard from '../components/AuthCard.vue'
import TotpStep from '../components/TotpStep.vue'
import { ApiError } from '../lib/api'
import { t } from '../lib/i18n'
import { homePath, verifyEmail } from '../lib/session'
import { settings } from '../lib/settings'

/** The page behind a member's sign-up link, when the site has none (`pages.verifyEmail`). */
const route = useRoute()
const router = useRouter()
const token = typeof route.query.token === 'string' ? route.query.token : ''
const state = ref<'ready' | 'invalid' | 'member' | 'staff'>(token ? 'ready' : 'invalid')
const error = ref('')
const busy = ref(false)
/** Staff whose role was given meanwhile sign in with a code too. */
const challenge = ref<TotpChallenge | null>(null)

// A button rather than on opening: a link checker that opens the email's links would use up
// the one-time link, and get the session.
async function submit() {
  error.value = ''
  busy.value = true
  try {
    const { member } = await verifyEmail(token)
    state.value = member ? 'member' : 'staff'
  } catch (e) {
    if (e instanceof ApiError && e.totp) challenge.value = e.totp
    else if (e instanceof ApiError && e.fieldErrors.token) state.value = 'invalid'
    else if (e instanceof ApiError && e.status === 429) error.value = t('login.locked')
    else error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AuthCard v-if="challenge" :title="t(challenge.step === 'setup' ? 'totp.setupTitle' : 'totp.enter')">
    <TotpStep :challenge="challenge" @done="router.replace(homePath())" @restart="router.replace({ name: 'login' })" />
  </AuthCard>
  <AuthCard v-else :title="state === 'member' || state === 'staff' ? t('verify.doneTitle') : t('verify.title')">
    <p v-if="state === 'invalid'" class="notice notice-error" role="alert">{{ t('verify.invalid') }}</p>
    <!-- Members can't use the admin: they stay here, signed in on the site. -->
    <div v-else-if="state === 'member'" class="form">
      <p class="notice" role="status">{{ t('verify.member') }}</p>
      <a v-if="settings.siteURL" :href="settings.siteURL" class="btn btn-primary">{{ t('member.toSite') }}</a>
    </div>
    <div v-else-if="state === 'staff'" class="form">
      <p class="notice" role="status">{{ t('verify.staff') }}</p>
      <button type="button" class="btn btn-primary" @click="router.replace(homePath())">{{ t('verify.continue') }}</button>
    </div>
    <form v-else class="form" @submit.prevent="submit">
      <p class="muted">{{ t('verify.intro') }}</p>
      <p v-if="error" class="notice notice-error" role="alert">{{ error }}</p>
      <button class="btn btn-primary" type="submit" :disabled="busy">{{ t('verify.submit') }}</button>
    </form>
  </AuthCard>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
</style>
