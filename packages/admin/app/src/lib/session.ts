import type { AdminCollection, AdminGlobal, AdminSchema, SsoProviderRef } from '@easy-cms/core'
import { reactive } from 'vue'
import type { Router } from 'vue-router'
import { api } from './api'
import { locale, setMessages } from './i18n'
import { loadModules } from './plugins'
import { settings } from './settings'
import { applyBrand, applyStylesheets } from './theme'
import { adminTimeZone } from './time-zone'

export interface User {
  id: number | string
  email: string
  name?: string | null
  role: string
  /** The role holds in part of the site only, e.g. one tenant (see `AuthUser.scoped`). */
  scoped?: boolean
}

/** An admin of the whole system, not of a part (`scoped`). */
export const isSystemAdmin = (user: User | null) => user?.role === 'admin' && user.scoped !== true

/**
 * Whether an account with this email may have a password: with break-glass accounts
 * (`auth.password: { breakGlass }`), only those; everyone else signs in with single sign-on.
 */
export function mayHavePassword(email: unknown): boolean {
  const schema = session.schema
  if (schema?.passwordFor !== 'breakGlass') return true
  return typeof email === 'string' && (schema.breakGlass ?? []).includes(email.toLowerCase())
}

interface SessionState {
  loaded: boolean
  user: User | null
  hasUsers: boolean
  /** The login page offers "Forgot password?" (the CMS can email links). */
  passwordReset: boolean
  /** Outside accounts to sign in with (`auth.providers`). */
  providers: SsoProviderRef[]
  /** `false`: only some sign in with a password (`auth.password`): `passwordFor` says who. */
  password: boolean
  passwordFor: 'everyone' | 'admins' | 'breakGlass'
  /** The signed-in user may set and use a password. */
  passwordAllowed: boolean
  /** Creating the first admin needs the setup code (`EASY_CMS_SETUP_CODE`). */
  setupCode: boolean
  /** Nobody chose the code: the server's log has it. */
  setupCodeInLog: boolean
  schema: AdminSchema | null
}

export const session = reactive<SessionState>({
  loaded: false,
  user: null,
  hasUsers: true,
  passwordReset: false,
  providers: [],
  password: true,
  passwordFor: 'everyone',
  passwordAllowed: true,
  setupCode: false,
  setupCodeInLog: false,
  schema: null,
})

/** Where the admin opens for this user: `admin.home`, else the dashboard. */
export const homePath = (): string => session.schema?.home ?? '/'

/** Loads the current user and, when logged in, the admin schema. */
export async function loadSession(): Promise<void> {
  const me = await api<{ user: (User & { member?: boolean }) | null; password?: boolean }>(
    'GET',
    '/auth/me',
  )
  // Site members (e.g. customers) are signed in on the site, not here.
  session.user = me.user?.member ? null : me.user
  session.passwordAllowed = me.password !== false
  if (session.user) {
    session.schema = await api<AdminSchema>('GET', '/admin/ui/schema')
    adminTimeZone.value = session.schema.timeZone
    // The config's brand and texts as they are now: Studio changes them without a new page.
    settings.brand = { ...session.schema.brand }
    applyBrand()
    applyStylesheets(session.schema.css ?? [])
    setMessages(session.schema.messages)
    // Components from admin modules; views wait for the ones they show.
    void loadModules(session.schema.modules ?? [])
  } else {
    session.schema = null
    const init = await api<{
      hasUsers: boolean
      passwordReset?: boolean
      providers?: SsoProviderRef[]
      password?: boolean
      passwordFor?: 'everyone' | 'admins' | 'breakGlass'
      setupCode?: boolean
      setupCodeInLog?: boolean
    }>('GET', '/auth/init')
    session.hasUsers = init.hasUsers
    session.passwordReset = init.passwordReset === true
    session.providers = init.providers ?? []
    session.password = init.password !== false
    session.passwordFor = init.passwordFor ?? (session.password ? 'everyone' : 'admins')
    session.setupCode = init.setupCode === true
    session.setupCodeInLog = init.setupCodeInLog === true
  }
  session.loaded = true
}

/** Thrown by `login` for an account of a site member (e.g. a customer). */
export class MemberAccountError extends Error {}

export async function login(email: string, password: string): Promise<void> {
  const result = await api<{ user: { member?: boolean } }>('POST', '/auth/login', {
    email,
    password,
  })
  await enter(result.user)
}

/** After signing in: opens the admin, or sends a site member away. */
async function enter(user: { member?: boolean }): Promise<void> {
  if (user.member) {
    // The login set the session cookie: end it, or the member stays signed in in this browser.
    // `api` sends the CSRF header from the cookie the login set.
    await api('POST', '/auth/logout').catch(() => {})
    throw new MemberAccountError()
  }
  await loadSession()
}

/**
 * The second step after a password: the code from the app or a recovery code. Setting an app up
 * gives recovery codes, to show before the admin opens (`openAdmin`).
 */
export async function confirmTotp(token: string, code: string): Promise<string[] | null> {
  const result = await api<{ user: { member?: boolean }; recoveryCodes?: string[] }>(
    'POST',
    '/auth/totp',
    { token, code, locale: locale.value },
  )
  if (result.recoveryCodes) return result.recoveryCodes
  await enter(result.user)
  return null
}

/** Asks for a link to set a new password; the answer is the same whether the email exists. */
export async function forgotPassword(email: string, locale: string): Promise<void> {
  await api('POST', '/auth/forgot-password', { email, locale })
}

/** What a link from an email signed in: a site member stays on the site, out of the admin. */
export interface LinkResult {
  member: boolean
}

/** Sets the password from a link and signs in. */
export async function resetPassword(
  token: string,
  password: string,
  locale: string,
): Promise<LinkResult> {
  const result = await api<{ user: { member?: boolean } }>('POST', '/auth/reset-password', {
    token,
    password,
    locale,
  })
  await loadSession()
  return { member: result.user.member === true }
}

/** Confirms a member's email from the sign-up link, and signs in. */
export async function verifyEmail(token: string): Promise<LinkResult> {
  const result = await api<{ user: { member?: boolean } }>('POST', '/auth/verify-email', { token })
  await loadSession()
  return { member: result.user.member === true }
}

export async function registerFirstUser(data: {
  email: string
  password: string
  name?: string
  setupCode?: string
}) {
  await api('POST', '/auth/first-register', data)
  await loadSession()
}

/** Set while the Log out button goes to the login page: the router logs out on the way. */
export const loggingOut = { leaving: false }

/**
 * The Log out button: goes to the login page, and the router ends the session on the way, after
 * the page being left agreed. A page with unsaved changes asks first, and staying keeps the
 * user logged in; leaving logs out before the address changes.
 */
export async function logOutAndLeave(router: Router): Promise<void> {
  loggingOut.leaving = true
  try {
    await router.push({ name: 'login' })
  } finally {
    loggingOut.leaving = false
  }
}

export async function logout(): Promise<void> {
  await api('POST', '/auth/logout').catch(() => {})
  session.user = null
  session.schema = null
  forgetUserData()
  // The login page's sign-in buttons and password options: read when the admin was opened
  // signed in, they were never loaded.
  await loadSession().catch(() => {})
}

/**
 * What the admin kept in this browser about the content (unsaved drafts, recent documents, the
 * last folder and list positions): gone after logging out, for whoever uses the browser next.
 * Preferences such as the theme stay.
 */
function forgetUserData() {
  const userKeys = /^easy-cms-(draft:|list:|recent$|media-folder$)/
  for (const storage of [localStorage, sessionStorage]) {
    try {
      for (const key of Object.keys(storage)) if (userKeys.test(key)) storage.removeItem(key)
    } catch {
      // Storage may be blocked; there is nothing kept then.
    }
  }
}

export function findCollection(slug: string): AdminCollection | undefined {
  return session.schema?.collections.find((c) => c.slug === slug)
}

export function findGlobal(slug: string): AdminGlobal | undefined {
  return session.schema?.globals.find((g) => g.slug === slug)
}

/** A one-time message shown by the next view, e.g. "Created" after redirecting to the new document. */
let flashMessage: string | null = null
export function setFlash(message: string) {
  flashMessage = message
}
export function takeFlash(): string | null {
  const message = flashMessage
  flashMessage = null
  return message
}
