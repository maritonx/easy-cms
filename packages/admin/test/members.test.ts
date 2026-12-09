import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Component, defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { setLocale, t } from '../app/src/lib/i18n'
import { login, MemberAccountError, session } from '../app/src/lib/session'
import { settings } from '../app/src/lib/settings'
import LoginView from '../app/src/views/LoginView.vue'
import ResetPasswordView from '../app/src/views/ResetPasswordView.vue'
import VerifyEmailView from '../app/src/views/VerifyEmailView.vue'

// Site members (`auth.members`) reaching the admin's own pages: its login, and the email links
// of a site without `pages`.

type Answer = { status?: number; body?: unknown }
const calls: { method: string; path: string; headers: Record<string, string>; body?: unknown }[] =
  []

/** Answers the admin's API calls by `METHOD /path`; anything else is a test failure. */
function serve(answers: Record<string, Answer>) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const path = url.replace(settings.apiPath, '').split('?')[0] ?? ''
    calls.push({
      method,
      path,
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    })
    const answer = answers[`${method} ${path}`]
    if (!answer) throw new Error(`unexpected ${method} ${path}`)
    return new Response(answer.body === undefined ? '' : JSON.stringify(answer.body), {
      status: answer.status ?? 200,
    })
  })
}

const signedOut: Record<string, Answer> = {
  'GET /auth/me': { body: { user: null } },
  'GET /auth/init': { body: { hasUsers: true } },
}
const member = { id: 7, email: 'cat@example.com', role: 'customer', member: true }
const refused = (status: number, message: string, field?: string): Answer => ({
  status,
  body: { errors: [{ message, ...(field ? { field } : {}) }] },
})

async function open(view: Component, path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'dashboard', component: { render: () => h('p', 'dashboard') } },
      { path: '/login', name: 'login', component: LoginView },
      { path: '/forgot-password', name: 'forgot-password', component: { render: () => null } },
      { path: '/reset-password', name: 'reset-password', component: ResetPasswordView },
      { path: '/verify-email', name: 'verify-email', component: VerifyEmailView },
    ],
  })
  await router.push(path)
  const wrapper = mount(defineComponent({ render: () => h(RouterView) }), {
    global: { plugins: [router] },
  })
  await flushPromises()
  expect(wrapper.findComponent(view).exists()).toBe(true)
  return { wrapper, router }
}

/** The CSRF cookie a login's answer sets: `api` reads it from the page, as in a browser. */
function csrfCookie(value: string) {
  // biome-ignore lint/suspicious/noDocumentCookie: stands in for the server's Set-Cookie
  document.cookie = `ecms-csrf=${value}`
}

beforeEach(() => {
  calls.length = 0
  setLocale('en')
  session.user = null
  session.schema = null
  session.providers = []
  session.password = true
  settings.siteURL = ''
})
afterEach(() => {
  vi.unstubAllGlobals()
  csrfCookie('; max-age=0')
})

describe('logging in to the admin as a member', () => {
  it('ends the session the login started, with the CSRF header, then refuses', async () => {
    serve({ 'POST /auth/login': { body: { user: member } }, 'POST /auth/logout': {} })
    csrfCookie('csrf-1')
    await expect(login('cat@example.com', 'cat-password-1')).rejects.toBeInstanceOf(
      MemberAccountError,
    )
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /auth/login',
      'POST /auth/logout',
    ])
    expect(calls[1]?.headers['x-csrf-token']).toBe('csrf-1')
    expect(session.user).toBeNull()
  })

  it('says to confirm the email first, not that the password is wrong', async () => {
    serve({
      ...signedOut,
      'POST /auth/login': refused(401, 'Confirm your email first: follow the link we sent you'),
    })
    const { wrapper } = await open(LoginView, '/login')
    await wrapper.find('input[type=email]').setValue('cat@example.com')
    await wrapper.find('input[type=password]').setValue('cat-password-1')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[role=alert]').text()).toBe(t('login.unconfirmed'))
    setLocale('th')
    expect(t('login.unconfirmed')).not.toBe(t('login.failed'))
  })

  it('still says a wrong password is wrong', async () => {
    serve({ ...signedOut, 'POST /auth/login': refused(401, 'Invalid email or password') })
    const { wrapper } = await open(LoginView, '/login')
    await wrapper.find('input[type=email]').setValue('cat@example.com')
    await wrapper.find('input[type=password]').setValue('nope-nope-1')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[role=alert]').text()).toBe(t('login.failed'))
  })
})

describe('the confirmation link (/verify-email)', () => {
  it('confirms on a click, and leaves a member on the page signed in on the site', async () => {
    serve({ ...signedOut, 'POST /auth/verify-email': { body: { user: member } } })
    settings.siteURL = 'https://shop.example.com'
    const { wrapper, router } = await open(VerifyEmailView, '/verify-email?token=tok-1')
    // Not on opening: a link checker would use the link up.
    expect(calls.some((c) => c.path === '/auth/verify-email')).toBe(false)
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(calls.find((c) => c.path === '/auth/verify-email')?.body).toEqual({ token: 'tok-1' })
    expect(wrapper.find('h1').text()).toBe(t('verify.doneTitle'))
    expect(wrapper.find('[role=status]').text()).toBe(t('verify.member'))
    expect(wrapper.find('a.btn').attributes('href')).toBe('https://shop.example.com')
    expect(wrapper.text()).not.toContain(t('verify.continue'))
    expect(router.currentRoute.value.name).toBe('verify-email')
  })

  it('lets a staff account carry on to the admin', async () => {
    const editor = { id: 2, email: 'ed@example.com', role: 'editor' }
    serve({
      'POST /auth/verify-email': { body: { user: editor } },
      'GET /auth/me': { body: { user: editor } },
      'GET /admin/ui/schema': { body: { collections: [], globals: [], brand: {} } },
    })
    const { wrapper, router } = await open(VerifyEmailView, '/verify-email?token=tok-2')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[role=status]').text()).toBe(t('verify.staff'))
    await wrapper.find('button.btn-primary').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('says when the link expired or was used', async () => {
    serve({
      ...signedOut,
      'POST /auth/verify-email': refused(400, 'This link has expired or is not valid', 'token'),
    })
    const { wrapper } = await open(VerifyEmailView, '/verify-email?token=used')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[role=alert]').text()).toBe(t('verify.invalid'))
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('says so at once without a token', async () => {
    serve(signedOut)
    const { wrapper } = await open(VerifyEmailView, '/verify-email')
    expect(wrapper.find('[role=alert]').text()).toBe(t('verify.invalid'))
  })
})

describe('the password link (/reset-password) for a member', () => {
  it('says the password changed instead of opening the admin', async () => {
    serve({
      ...signedOut,
      'GET /auth/reset-password': { body: { email: 'cat@example.com', purpose: 'reset' } },
      'POST /auth/reset-password': { body: { user: member } },
    })
    const { wrapper, router } = await open(ResetPasswordView, '/reset-password?token=tok-3')
    for (const input of wrapper.findAll('input[type=password]')) await input.setValue('new-pass-1')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('h1').text()).toBe(t('reset.memberTitle'))
    expect(wrapper.find('[role=status]').text()).toBe(t('reset.memberDone'))
    expect(router.currentRoute.value.name).toBe('reset-password')
  })
})
