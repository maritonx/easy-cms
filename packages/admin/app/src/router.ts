import { createRouter, createWebHistory, START_LOCATION } from 'vue-router'
import { setUnauthorizedHandler } from './lib/api'
import { navigating } from './lib/loading'
import { homePath, loadSession, loggingOut, logout, session } from './lib/session'
import { settings } from './lib/settings'

const PUBLIC = new Set(['login', 'setup', 'forgot-password'])

export const router = createRouter({
  history: createWebHistory(settings.adminPath),
  routes: [
    { path: '/login', name: 'login', component: () => import('./views/LoginView.vue') },
    { path: '/setup', name: 'setup', component: () => import('./views/SetupView.vue') },
    {
      path: '/forgot-password',
      name: 'forgot-password',
      component: () => import('./views/ForgotPasswordView.vue'),
    },
    // Opened from an email: works whether or not someone is logged in in this browser.
    {
      path: '/reset-password',
      name: 'reset-password',
      component: () => import('./views/ResetPasswordView.vue'),
    },
    // A member's sign-up link without `auth.members.pages.verifyEmail`: the same.
    {
      path: '/verify-email',
      name: 'verify-email',
      component: () => import('./views/VerifyEmailView.vue'),
    },
    {
      path: '/',
      component: () => import('./components/AppLayout.vue'),
      children: [
        { path: '', name: 'dashboard', component: () => import('./views/DashboardView.vue') },
        {
          path: 'collections/:slug',
          name: 'list',
          component: () => import('./views/ListView.vue'),
        },
        {
          path: 'collections/:slug/new',
          name: 'create',
          component: () => import('./views/EditView.vue'),
        },
        {
          path: 'collections/:slug/:id',
          name: 'edit',
          component: () => import('./views/EditView.vue'),
        },
        {
          path: 'globals/:slug',
          name: 'global',
          component: () => import('./views/GlobalView.vue'),
        },
        { path: 'account', name: 'account', component: () => import('./views/AccountView.vue') },
        // Settings → Roles (admins, with `auth.rbac`).
        { path: 'roles', name: 'roles', component: () => import('./views/RolesView.vue') },
        // Settings → Audit log (`audit`; admins, roles given it).
        { path: 'audit', name: 'audit', component: () => import('./views/AuditView.vue') },
        // Settings → SSO (admins, with `auth.providers`).
        { path: 'sso', name: 'sso', component: () => import('./views/SsoView.vue') },
        // Settings → Backups (admins).
        { path: 'backups', name: 'backups', component: () => import('./views/BackupsView.vue') },
        // Settings → Email (admins).
        { path: 'email', name: 'email', component: () => import('./views/EmailView.vue') },
        // The Calendar page: documents with `admin.calendar` and scheduled publishing (#272).
        {
          path: 'calendar',
          name: 'calendar',
          component: () => import('./views/CalendarPageView.vue'),
        },
        // Settings → Integrations (plugins' `integrations`; admins, roles given it, #311).
        {
          path: 'integrations',
          name: 'integrations',
          component: () => import('./views/IntegrationsView.vue'),
        },
        // Settings → Jobs (admins, roles given it).
        { path: 'jobs', name: 'jobs', component: () => import('./views/JobsView.vue') },
        // Saved webhook deliveries and emails (admins, roles given them).
        {
          path: 'deliveries',
          name: 'deliveries',
          component: () => import('./views/DeliveriesView.vue'),
        },
        // Pages from `admin.pages`, e.g. a plugin's report; the rest of the path is the page's.
        {
          path: 'p/:path/:rest(.*)*',
          name: 'page',
          component: () => import('./views/PageView.vue'),
        },
        {
          path: ':rest(.*)*',
          name: 'not-found',
          component: () => import('./views/NotFoundView.vue'),
        },
      ],
    },
  ],
})

// The navigation bar: from the start of a route change until it ends, or fails.
router.beforeEach(() => {
  navigating.value = true
})
router.afterEach(() => {
  navigating.value = false
})
router.onError(() => {
  navigating.value = false
})

router.beforeEach(async (to, from) => {
  if (!session.loaded) await loadSession()
  const name = String(to.name ?? '')
  // The Log out button (logOutAndLeave). Leave guards ran first, so a page with unsaved changes
  // has already agreed; the session ends before the address changes.
  if (name === 'login' && loggingOut.leaving) {
    await logout()
    return true
  }
  if (name === 'reset-password' || name === 'verify-email') return true
  if (!session.user) {
    if (!session.hasUsers) return name === 'setup' ? true : { name: 'setup' }
    if (name === 'login' || name === 'forgot-password') return true
    return { name: 'login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} }
  }
  if (PUBLIC.has(name)) return homePath()
  // Opening the admin: the page the config starts people on (`admin.home`, ADR-0078). The Home
  // item of the menu, from inside the admin, still opens the dashboard.
  if (from === START_LOCATION && to.path === '/' && session.schema?.home) return session.schema.home
  return true
})

// A 401 from the API means the session expired: go back to the login page.
setUnauthorizedHandler(() => {
  session.user = null
  session.schema = null
  if (router.currentRoute.value.name !== 'login') {
    void router.push({ name: 'login', query: { redirect: router.currentRoute.value.fullPath } })
  }
})

// A new version was deployed while this tab was open: the page files it knows of are gone.
// Load the page the user was going to from the server once, instead of failing silently.
const RELOADED = 'easy-cms-reloaded-for'
const staleChunk = (error: unknown) =>
  // Browsers word a missing module differently; Vite says so when a page's CSS is missing.
  /dynamically imported module|importing a module script failed|error loading dynamically|unable to preload css/i.test(
    String((error as Error)?.message ?? error),
  )
router.onError((error, to) => {
  if (!staleChunk(error)) return
  const target = router.resolve(to).href
  try {
    // Once per address: if the files are still missing after a reload, show the error.
    if (sessionStorage.getItem(RELOADED) === target) return
    sessionStorage.setItem(RELOADED, target)
  } catch {
    // no storage: reload anyway
  }
  window.location.assign(target)
})
router.afterEach(() => {
  try {
    sessionStorage.removeItem(RELOADED)
  } catch {
    // ignore
  }
})
