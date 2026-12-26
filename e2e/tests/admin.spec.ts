import { createHash, createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, type Page, type Route, request, test } from '@playwright/test'
import sharp from 'sharp'

const ADMIN = { email: 'admin@e2e.test', password: 'admin-password-1' }
const EDITOR = { email: 'editor@e2e.test', password: 'editor-password-1' }
const SHOTS = process.env.E2E_SCREENSHOTS
const PHOTO = fileURLToPath(new URL('../fixtures/photo.png', import.meta.url))

// Tests build on each other: the first creates the admin, later ones use its content.
test.describe.configure({ mode: 'serial' })

// Any uncaught error in the page fails the test.
let pageErrors: string[] = []
test.beforeEach(({ page }) => {
  pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
})
test.afterEach(() => {
  expect(pageErrors, 'uncaught errors in the page').toEqual([])
})

async function english(page: Page) {
  await page.addInitScript(() => localStorage.setItem('easy-cms-locale', 'en'))
}

/** The dashboard's heading. */
const GREETING = /^Good (morning|afternoon|evening)/

async function login(page: Page, user: { email: string; password: string }) {
  await page.goto('/admin/login')
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Log in' }).click()
  // Every test starts here: checking the password is slow work, and slower on a busy CI runner.
  await expect(page.getByRole('heading', { level: 1, name: GREETING })).toBeVisible({
    timeout: 15_000,
  })
}

/**
 * Opens the app's public site: the example blog for Nuxt and Next, and for the standalone server
 * its frontend example on another origin, which reads the API from the browser (CORS).
 */
/** Opens a page from the menu: its group's icon in the rail, then the item in the panel. */
async function fromMenu(page: Page, group: string, name: string, exact = false) {
  const menu = page.getByRole('navigation', { name: 'Main menu' })
  await menu.getByRole('button', { name: group, exact: true }).click()
  await menu.getByRole('link', { name, exact }).click()
}

/** Opens the Account page from the account menu, at the foot of the rail. */
async function openAccount(page: Page) {
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByRole('link', { name: 'Account', exact: true }).click()
}

/** Logs out from the account menu, at the foot of the rail. */
async function logOut(page: Page) {
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByRole('button', { name: 'Log out' }).click()
}

async function publicSite(page: Page) {
  if (standalone()) {
    const api = new URL('/api/cms', test.info().project.use.baseURL).href
    await page.goto(`http://localhost:3103/?api=${encodeURIComponent(api)}`)
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('…')
  } else {
    await page.goto('/')
  }
}

const standalone = () => test.info().project.name === 'standalone'

/** A status badge in the editor header (the history panel has badges too). */
/** A status badge next to the document's title. */
const badge = (page: Page, text: string) =>
  page.locator('.editor-header .title-row').getByText(text, { exact: true })

/**
 * A password link's token, signed like the CMS does with the e2e secret: only for accounts
 * without a password (an invitation), whose fingerprint is known.
 */
/**
 * Holds the admin's API requests matching `url` until `release()`, so a test can see what a
 * screen shows while it waits for data. Later requests go straight through.
 */
async function hold(page: Page, url: RegExp) {
  let open!: () => void
  const released = new Promise<void>((resolve) => {
    open = resolve
  })
  await page.route(url, async (route: Route) => {
    await released
    await route.fallback()
  })
  return { release: () => open() }
}

function passwordToken(userId: string, purpose: 'invite' | 'reset') {
  const payload = Buffer.from(
    JSON.stringify({ u: userId, p: purpose, e: Date.now() + 3_600_000 }),
  ).toString('base64url')
  const fingerprint = createHash('sha256').update('no-password').digest('base64url').slice(0, 22)
  const signature = createHmac('sha256', E2E_SECRET)
    .update(`password:${payload}:${fingerprint}`)
    .digest('base64url')
  return `${payload}.${signature}`
}
/** The secret in playwright.config.ts. */
const E2E_SECRET = '3f9c1e7a52b84d06a1c9e3f7b25d8c4e'

/** The code an authenticator app shows for this key (RFC 6238); `step` 1 is the next one. */
function appCode(key: string, step = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...key.replace(/\s/g, '')]
    .map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0'))
    .join('')
  const bytes = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step))
  const mac = createHmac('sha1', bytes).update(counter).digest()
  const at = (mac[19] ?? 0) & 15
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
}

test('shows Thai by default and asks for the first admin (FR-ADM-02, FR-ADM-11)', async ({
  page,
}) => {
  await page.goto('/admin/')
  await expect(page).toHaveURL(/\/admin\/setup$/)
  await expect(page.getByRole('heading', { name: 'สร้างผู้ดูแลระบบคนแรก' })).toBeVisible()
  await shot(page, '01-setup-th')

  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByRole('heading', { name: 'Create the first admin' })).toBeVisible()
  await page.getByLabel('Setup code').fill('e2e-setup-code')
  await page.getByLabel('Name').fill('Ada Admin')
  await page.getByLabel('Email').fill(ADMIN.email)
  await page.getByLabel('Password').fill(ADMIN.password)
  await page.getByRole('button', { name: 'Create admin' }).click()
  // The dashboard greets the user by name.
  await expect(page.getByRole('heading', { level: 1, name: GREETING })).toHaveText(/, Ada Admin$/)
  await shot(page, '02-dashboard')
})

test('themes the admin with brand.font and admin.css, the login page too (#389)', async ({
  page,
}) => {
  test.skip(!standalone(), 'The standalone example has a theme')
  const response = await page.goto('/admin/login')
  const csp = response?.headers()['content-security-policy'] ?? ''
  expect(csp).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;")
  expect(csp).toContain("font-src 'self' data: https://fonts.gstatic.com;")
  await expect(page.locator('[data-ecms="auth"]')).toBeVisible()
  const variables = () =>
    page.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      return {
        radius: style.getPropertyValue('--radius').trim(),
        font: style.getPropertyValue('--font').trim(),
      }
    })
  // admin/theme.css, and the font in front of the admin's own (Thai still drawn).
  expect(await variables()).toEqual({
    radius: '10px',
    font: expect.stringMatching(/^"Sarabun", "Anuphan Variable"/),
  })

  // The hooks the docs promise, on the pages they name.
  await english(page)
  await login(page, ADMIN)
  // The top bar is there on wide screens too, hidden.
  for (const hook of ['app', 'topbar', 'sidebar', 'nav', 'main', 'page-header'])
    await expect(page.locator(`[data-ecms="${hook}"]`).first()).toBeAttached()
  const main = page.locator('[data-ecms="main"]')
  await expect(main).toHaveAttribute('data-ecms-view', 'dashboard')
  await page.goto('/admin/collections/posts')
  await expect(main).toHaveAttribute('data-ecms-view', 'list')
  await expect(page.locator('[data-ecms="page-header"]')).toBeVisible()
  await page.goto('/admin/collections/posts/new')
  await expect(main).toHaveAttribute('data-ecms-view', 'create')
  await expect(page.locator('[data-ecms="edit-sidebar"]')).toBeVisible()
  expect((await variables()).radius).toBe('10px')

  // A post's edit page, a global, and an admin page of a plugin (the form builder's overview).
  const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
  const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
  const created = await page.request.post('/api/cms/posts', {
    headers,
    data: { title: `hooks${Date.now()}` },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: number }
  await page.goto(`/admin/collections/posts/${id}`)
  await expect(main).toHaveAttribute('data-ecms-view', 'edit')
  await expect(page.locator('[data-ecms="page-header"]')).toBeVisible()
  await expect(page.locator('[data-ecms="edit-sidebar"]')).toBeVisible()
  await page.goto('/admin/globals/site')
  await expect(main).toHaveAttribute('data-ecms-view', 'global')
  await expect(page.locator('[data-ecms="page-header"]')).toBeVisible()
  await expect(page.locator('[data-ecms="edit-sidebar"]')).toBeVisible()
  await page.goto('/admin/p/forms-overview')
  await expect(main).toHaveAttribute('data-ecms-view', 'page')
  await expect(page.locator('[data-ecms="page-header"]')).toBeVisible()
  expect((await page.request.delete(`/api/cms/posts/${id}`, { headers })).ok()).toBe(true)
})

test('list actions and components in the list’s and edit page’s headers (#508)', async ({
  page,
}) => {
  test.skip(!standalone(), 'The standalone example has the posts’ headers')
  await english(page)
  await login(page, ADMIN)
  const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
  const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
  const token = `hdr${Date.now()}`
  const ids: number[] = []
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  for (const [n, status, days] of [
    [1, 'draft', 3],
    [2, 'draft', 20],
    [3, 'published', 60],
  ] as const) {
    const created = await page.request.post('/api/cms/posts', {
      headers,
      data: { title: `${token} post ${n}`, status, publishedAt: daysAgo(days) },
    })
    expect(created.ok()).toBe(true)
    ids.push(((await created.json()) as { id: number }).id)
  }

  // Above the list: a filter of its own (published lately), which keeps the search and shows in
  // the filter.
  await page.goto(`/admin/collections/posts?q=${token}`)
  const header = page.locator('[data-ecms="list-header"]')
  await header.getByRole('button', { name: 'Last 7 days' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await header.getByRole('button', { name: 'Last 30 days' }).click()
  await expect(page).toHaveURL(/where\[and\]\[0\]\[publishedAt\]\[gte\]=/)
  await expect(page).toHaveURL(new RegExp(`q=${token}`))
  await expect(header.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await shot(page, 'list-header')

  // A list action runs on the list as filtered.
  await page.locator('[data-ecms="page-header"]').getByRole('button', { name: 'Summarize' }).click()
  await expect(page.getByRole('status')).toHaveText('2 posts in this list, 0 published')
  await header.getByRole('button', { name: 'Any time' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(3)
  await page.locator('[data-ecms="page-header"]').getByRole('button', { name: 'Summarize' }).click()
  await expect(page.getByRole('status')).toHaveText('3 posts in this list, 1 published')
  // On a small screen, list actions are in More.
  await page.setViewportSize({ width: 390, height: 800 })
  const pageHeader = page.locator('[data-ecms="page-header"]')
  await expect(pageHeader.getByRole('button', { name: 'Summarize' })).toBeHidden()
  const more = pageHeader.getByRole('button', { name: 'More' })
  await more.click()
  // The menu takes the focus, stays on the screen, and Escape closes it back on More.
  const summarize = pageHeader.getByRole('menuitem', { name: 'Summarize' })
  await expect(summarize).toBeFocused()
  const box = await pageHeader.getByRole('menu').boundingBox()
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0)
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390)
  await page.keyboard.press('Escape')
  await expect(pageHeader.getByRole('menu')).toHaveCount(0)
  await expect(more).toBeFocused()
  await page.setViewportSize({ width: 1280, height: 720 })

  // Beside Save: a component that sets a field of the form.
  await page.goto(`/admin/collections/posts/${ids[0]}`)
  const publishedAt = page.getByLabel('Published at')
  // Three days ago (made above), then now.
  await expect(publishedAt).not.toHaveValue('')
  const before = await publishedAt.inputValue()
  await page
    .locator('[data-ecms="edit-header"]')
    .getByRole('button', { name: 'Publish date: now' })
    .click()
  await expect(publishedAt).not.toHaveValue(before)
  await shot(page, 'edit-header')
  // The later list tests count the posts.
  for (const id of ids)
    expect((await page.request.delete(`/api/cms/posts/${id}`, { headers })).ok()).toBe(true)
})

test('a layout of the list of your own: cards in place of the table (#387)', async ({ page }) => {
  test.skip(!standalone(), 'The standalone example has the posts’ cards')
  await english(page)
  await login(page, ADMIN)
  const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
  const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
  const token = `lay${Date.now()}`
  const ids: number[] = []
  // 13 posts: the cards load 12 at a time (`limit`), so two pages.
  for (let n = 1; n <= 13; n++) {
    const created = await page.request.post('/api/cms/posts', {
      headers,
      data: { title: `${token} post ${String(n).padStart(2, '0')}`, status: 'draft' },
    })
    expect(created.ok()).toBe(true)
    ids.push(((await created.json()) as { id: number }).id)
  }

  await page.goto(`/admin/collections/posts?q=${token}&sort=title`)
  await expect(page.locator('tbody tr')).toHaveCount(13)
  await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Cards' }).click()
  await expect(page).toHaveURL(/show=cards/)
  const layout = page.locator('[data-ecms="list-layout"]')
  const cards = layout.locator('li')
  await expect(cards).toHaveCount(12)
  await expect(page.locator('table')).toHaveCount(0)
  // The search and the order stay; the density and columns are the table's.
  await expect(page).toHaveURL(new RegExp(`q=${token}`))
  await expect(page.getByRole('button', { name: 'Compact rows' })).toHaveCount(0)
  await expect(layout.getByText('Page 1 of 2')).toBeVisible()
  await shot(page, 'list-layout')

  // No column headers: the sort is a menu above the layout, and the page can be selected.
  const order = layout.getByRole('combobox', { name: 'Sort' })
  await expect(order).toHaveValue('title')
  await order.selectOption('-title')
  await expect(page).toHaveURL(/sort=-title/)
  await expect(cards.first()).toContainText(`${token} post 13`)
  await layout.getByRole('checkbox', { name: 'Select all on this page' }).check()
  await expect(page.getByRole('toolbar')).toContainText('12 selected')
  await layout.getByRole('checkbox', { name: 'Select all on this page' }).uncheck()
  await order.selectOption('title')
  await expect(cards.first()).toContainText(`${token} post 01`)

  // `query` with a page: the list loads it and the URL follows.
  await layout.getByRole('button', { name: 'Next' }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText(`${token} post 13`)

  // `select`: the bar of selected documents, as with the table's rows.
  await layout.getByRole('checkbox', { name: `Select ${token} post 13` }).check()
  await expect(page.getByRole('toolbar')).toContainText('1 selected')

  // `open`: the post, as a row opens it.
  await layout.getByRole('button', { name: `${token} post 13` }).click()
  await expect(page).toHaveURL(new RegExp(`/admin/collections/posts/${ids[12]}$`))
  await page.goBack()
  await expect(cards).toHaveCount(1)

  // Back to the table.
  await page
    .getByRole('group', { name: 'Show as' })
    .getByRole('button', { name: 'List', exact: true })
    .click()
  await expect(page).not.toHaveURL(/show=/)
  await expect(page.locator('tbody tr')).toHaveCount(13)
  // A layout that's gone (an old link): the table.
  await page.goto(`/admin/collections/posts?q=${token}&show=gone`)
  await expect(page.locator('tbody tr')).toHaveCount(13)
  // The later list tests count the posts.
  for (const id of ids)
    expect((await page.request.delete(`/api/cms/posts/${id}`, { headers })).ok()).toBe(true)
})

test('a form of your own in place of the edit page’s (#390)', async ({ page }) => {
  test.skip(!standalone(), 'The standalone example has the Contact form')
  await english(page)
  await login(page, ADMIN)
  await fromMenu(page, 'Settings', 'Contact')
  const own = page.locator('[data-ecms="edit-component"]')
  await expect(own.getByLabel('Opening hours')).toBeVisible()
  // The admin draws no field of its own in the main form; the side column's field stays.
  await expect(page.getByLabel('Email')).toHaveCount(1)
  await expect(
    page.locator('[data-ecms="edit-sidebar"]').getByLabel('Note for editors'),
  ).toBeVisible()

  // A save's errors reach the component by path, and the summary lists them.
  await own.getByLabel('Email').fill('not an email')
  await own.getByLabel('Phone').fill('02 123 4567')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(own.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true')
  await expect(own.locator('#field-email-error')).not.toBeEmpty()
  // The summary's link goes to the component's input (`id="field-email"`).
  await page.locator('.error-summary').getByRole('link', { name: 'Email' }).click()
  await expect(own.getByLabel('Email')).toBeFocused()
  await shot(page, 'edit-component')

  // The message about the errors leaves Save free: it shows at the top centre.
  const message = await page.locator('.toast').boundingBox()
  const save = await page.getByRole('button', { name: 'Save' }).boundingBox()
  expect(message && save && message.x + message.width <= save.x).toBe(true)
  await own.getByLabel('Email').fill('hello@example.com')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await expect(own.getByLabel('Email')).toHaveAttribute('aria-invalid', 'false')
  const saved = (await (await page.request.get('/api/cms/globals/contact')).json()) as {
    email: string
    phone: string
  }
  expect([saved.email, saved.phone]).toEqual(['hello@example.com', '02 123 4567'])
  await page.reload()
  await expect(own.getByLabel('Phone')).toHaveValue('02 123 4567')
})

test.describe('logged in as admin', () => {
  test.beforeEach(async ({ page }) => {
    await english(page)
    await login(page, ADMIN)
  })

  test('redirects to login after logout and rejects a wrong password (FR-ADM-01)', async ({
    page,
  }) => {
    await logOut(page)
    await expect(page).toHaveURL(/\/admin\/login$/)
    await page.goto('/admin/collections/posts')
    await expect(page).toHaveURL(/\/admin\/login\?redirect=/)
    await page.getByLabel('Email').fill(ADMIN.email)
    await page.getByLabel('Password').fill('wrong password')
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page.getByRole('alert')).toHaveText('Invalid email or password')
    await page.getByLabel('Password').fill(ADMIN.password)
    await page.getByRole('button', { name: 'Log in' }).click()
    // Back where we were going.
    await expect(page.getByRole('heading', { name: 'Posts' })).toBeVisible()
  })

  test('asks before logging out of unsaved changes, and stays logged in on cancel', async ({
    page,
  }) => {
    const signedIn = async () =>
      Boolean((await (await page.request.get('/api/cms/auth/me')).json()).user)
    await page.goto('/admin/collections/posts/new')
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Not saved yet')
    // Cancel: still on the page, still logged in, the text still there.
    page.once('dialog', (dialog) => void dialog.dismiss())
    await logOut(page)
    await expect(page).toHaveURL(/\/collections\/posts\/new$/)
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      'Not saved yet',
    )
    expect(await signedIn()).toBe(true)
    // Leave: logged out, on the login page.
    page.once('dialog', (dialog) => void dialog.accept())
    await logOut(page)
    await expect(page).toHaveURL(/\/admin\/login$/)
    expect(await signedIn()).toBe(false)
  })

  test('shows collections and globals in the sidebar (FR-ADM-03)', async ({ page }) => {
    const nav = page.getByRole('navigation', { name: 'Main' })
    const groups = {
      Home: ['Media'],
      Content: ['Categories', 'Posts'],
      Settings: ['Users', 'Site'],
    }
    for (const [group, names] of Object.entries(groups)) {
      await nav.getByRole('button', { name: group, exact: true }).click()
      for (const name of names) {
        await expect(nav.getByRole('link', { name, exact: true })).toBeVisible()
      }
    }
  })

  test('creates documents with every kind of input (FR-ADM-05/06/07/10, FR-RTX)', async ({
    page,
  }) => {
    // A category to relate to.
    await page.goto('/admin/collections/categories/new')
    await page.getByLabel('Name').fill('Guides')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('Created')

    await page.goto('/admin/collections/posts')
    // The list's button: the menu has a "+" with the same name.
    await page.getByRole('main').getByRole('link', { name: 'New Post' }).click()
    await expect(page.getByRole('heading', { name: 'Create Post' })).toBeVisible()

    // Server-side validation errors appear on the field.
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Please fix the highlighted fields.')
    const title = page.getByRole('textbox', { name: 'Title', exact: true })
    await expect(title).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByText('is required', { exact: true })).toBeVisible()
    // The summary at the top lists it, and takes focus.
    const summary = page.getByRole('alert').filter({ hasText: 'Fix 1 field(s) before saving' })
    await expect(summary).toBeFocused()
    await expect(summary.getByRole('link', { name: 'Title' })).toBeVisible()
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('x')
    await expect(page.getByText('is required', { exact: true })).toHaveCount(0)
    await expect(summary).toHaveCount(0)

    await title.fill('Hello from Playwright')
    await page.getByLabel('Excerpt').fill('Written by an end-to-end test.')

    // Rich text: type, then bold a word with the toolbar.
    const editor = page.locator('.rte-content')
    await editor.click()
    await page.keyboard.type('Rich ')
    await page.getByRole('button', { name: 'Bold' }).click()
    await page.keyboard.type('bold')
    await page.getByRole('button', { name: 'Bold' }).click()
    await page.keyboard.type(' text.')
    await expect(editor.locator('strong')).toHaveText('bold')

    // Relationship picker: search and choose. While the search is under way it says so,
    // not "No matches" (#145).
    const categories = await hold(page, /\/categories\?/)
    await page.getByLabel('Category', { exact: true }).fill('Gui')
    await expect(page.getByRole('listbox').getByRole('status')).toHaveText('Loading…')
    await expect(page.getByRole('listbox')).not.toContainText('No matches')
    categories.release()
    await page.getByRole('option', { name: 'Guides' }).click()
    await expect(page.getByRole('link', { name: 'Guides' })).toBeVisible()

    await page.getByRole('checkbox', { name: 'nuxt' }).check()
    await page.getByRole('checkbox', { name: 'thai' }).check()
    await page.getByLabel('Published at').fill('2026-09-01T10:30')
    await shot(page, '03-post-form')

    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Created')
    await expect(page).toHaveURL(/\/admin\/collections\/posts\/\d+$/)
    await expect(badge(page, 'Published')).toBeVisible()
    await expect(page.getByLabel('Slug')).toHaveValue('hello-from-playwright')

    // Reload: everything was stored.
    await page.reload()
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      'Hello from Playwright',
    )
    await expect(page.locator('.rte-content strong')).toHaveText('bold')
    await expect(page.getByRole('link', { name: 'Guides' })).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'thai' })).toBeChecked()

    // The public site shows it.
    await publicSite(page)
    await expect(page.getByRole('link', { name: 'Hello from Playwright' })).toBeVisible()
  })

  test('saves drafts that the public site does not show (FR-ADM-07)', async ({ page }) => {
    await page.goto('/admin/collections/posts/new')
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Secret draft')
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByRole('status')).toHaveText('Created')
    await expect(badge(page, 'Draft')).toBeVisible()
    await publicSite(page)
    await expect(page.getByText('Secret draft')).toHaveCount(0)
  })

  test('uploads to the media library and uses a file as a cover (FR-UPL, FR-ADM-09)', async ({
    page,
  }) => {
    await fromMenu(page, 'Home', 'Media')
    await page.getByLabel('Upload files').setInputFiles(PHOTO)
    await expect(page.getByText('Uploaded 1 file(s)')).toBeVisible()
    // The library is a grid of cards.
    const row = page.locator('.media-card').filter({ hasText: /photo-[0-9a-f]{8}\.png/ })
    await expect(row.locator('img')).toBeVisible()
    await shot(page, '05-media-library')

    // From a link (upload.fromURL): the server refuses addresses on this machine or network.
    const link = page.getByRole('textbox', { name: 'From a link' })
    await link.fill('http://localhost:9/photo.png')
    await page.getByRole('button', { name: 'Import' }).click()
    await expect(page.getByRole('alert')).toContainText(
      'localhost points to a private network address',
    )
    await expect(link).toHaveValue('')

    // Alt text is editable; file metadata is not.
    await row.getByRole('link').click()
    await expect(page.locator('.thumb.large img')).toBeVisible()
    await expect(page.getByText(/640 × 360 px/)).toBeVisible()
    await page.getByLabel('Alternative text').fill('A green circle')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved')

    // Pick it as the cover of the published post.
    await page.goto('/admin/collections/posts?q=Hello')
    await page.getByRole('link', { name: 'Hello from Playwright' }).click()
    // The first upload field is the cover; the SEO plugin's share image comes later.
    // While the library loads, the picker says so instead of claiming it is empty (#145).
    const library = await hold(page, /\/media\?/)
    await page.getByRole('button', { name: 'Choose from media library' }).first().click()
    const picker = page.getByRole('dialog', { name: 'Choose a file' })
    await expect(picker.getByRole('status')).toHaveText('Loading…')
    await expect(picker).not.toContainText('No files yet')
    library.release()
    await picker.getByRole('button', { name: 'A green circle' }).click()
    await expect(picker).toBeHidden()
    await expect(page.getByRole('link', { name: 'A green circle' })).toBeVisible()

    // Insert the same image into the body from the toolbar.
    await page.locator('.rte-content').click()
    await page.keyboard.press('End')
    await page.getByRole('button', { name: 'Image', exact: true }).click()
    await picker.getByRole('button', { name: 'A green circle' }).click()
    await expect(page.locator('.rte-content img')).toHaveAttribute('alt', 'A green circle')
    await shot(page, '06-post-with-media')

    // Posts keep versions: on a live post, Publish updates the site.
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Saved')

    await publicSite(page)
    const cover = page.getByRole('img', { name: 'A green circle' })
    await expect(cover).toBeVisible()
    await expect(cover).toHaveAttribute('src', /\/api\/cms\/media\/file\/photo-[0-9a-f]{8}\.png$/)
    if (!standalone()) {
      await page.getByRole('link', { name: 'Hello from Playwright' }).click()
      await expect(page.locator('.body img')).toHaveAttribute('alt', 'A green circle')
    }
  })

  test('shows a large image whole on its own page, linking to the original', async ({ page }) => {
    const square = await sharp({
      create: { width: 2400, height: 2400, channels: 3, background: '#2f6f5e' },
    })
      .png()
      .toBuffer()
    await page.goto('/admin/collections/media')
    await page
      .getByLabel('Upload files')
      .setInputFiles({ name: 'square.png', mimeType: 'image/png', buffer: square })
    await expect(page.getByText('Uploaded 1 file(s)')).toBeVisible()
    await page
      .locator('.media-card')
      .filter({ hasText: /square-[0-9a-f]{8}\.png/ })
      .getByRole('link')
      .click()
    const frame = page.locator('.thumb.large')
    const image = frame.locator('img')
    await expect(image).toBeVisible()
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete)).toBe(true)
    // Scaled down to fit: nothing is cut off by the frame.
    const [outer, inner] = await Promise.all([frame.boundingBox(), image.boundingBox()])
    if (!outer || !inner) throw new Error('not laid out')
    expect(inner.width).toBeLessThanOrEqual(outer.width)
    expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height)
    expect(Math.round(inner.width)).toBe(Math.round(inner.height))
    await expect(frame.getByRole('link')).toHaveAttribute('href', /square-[0-9a-f]{8}\.png$/)
  })

  test('adds a gallery of several images and orders them (upload hasMany)', async ({ page }) => {
    await page.goto('/admin/collections/posts?q=Hello')
    await page.getByRole('link', { name: 'Hello from Playwright' }).click()
    await expect(page).toHaveURL(/\/admin\/collections\/posts\/\d+$/)
    const postId = page.url().split('/').pop() as string
    const gallery = page.getByRole('group', { name: 'Gallery' })
    const tiles = gallery.getByRole('listitem')

    // Two files dropped straight into the gallery.
    const photo = readFileSync(PHOTO)
    await gallery.getByLabel('Upload files').setInputFiles([
      { name: 'first.png', mimeType: 'image/png', buffer: photo },
      { name: 'second.png', mimeType: 'image/png', buffer: photo },
    ])
    await expect(tiles).toHaveCount(2)
    await expect(gallery).toContainText('2 / 12')

    // Several more from the library at once (here the one already there).
    await gallery.getByRole('button', { name: 'Choose from media library' }).click()
    const picker = page.getByRole('dialog', { name: 'Choose a file' })
    await picker.getByRole('button', { name: 'A green circle' }).click()
    await expect(picker.getByRole('button', { name: 'A green circle' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await picker.getByRole('button', { name: 'Add 1' }).click()
    await expect(picker).toBeHidden()
    await expect(tiles).toHaveCount(3)

    // Reorder from the keyboard: the green circle first.
    await gallery.getByRole('button', { name: 'Move A green circle earlier' }).click()
    await gallery.getByRole('button', { name: 'Move A green circle earlier' }).click()
    await expect(tiles.first()).toContainText('A green circle')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Saved')

    // The site shows the gallery in that order.
    if (standalone()) {
      const api = new URL('/api/cms', test.info().project.use.baseURL).href
      await page.goto(`http://localhost:3103/?post=${postId}&api=${encodeURIComponent(api)}`)
    } else {
      await page.goto('/posts/hello-from-playwright')
    }
    const images = page.locator('.gallery img')
    await expect(images).toHaveCount(3)
    await expect(images.first()).toHaveAttribute('alt', 'A green circle')
    await page.waitForLoadState('load')
  })

  test('unpublishes and republishes (FR-DRF-05)', async ({ page }) => {
    await page.goto('/admin/collections/posts?q=Hello')
    await page.getByRole('link', { name: 'Hello from Playwright' }).click()
    await page.getByRole('button', { name: 'Unpublish' }).click()
    await expect(page.getByRole('status')).toHaveText('Unpublished')
    await expect(badge(page, 'Draft')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeVisible()

    await publicSite(page)
    await expect(page.getByRole('link', { name: 'Hello from Playwright' })).toHaveCount(0)

    await page.goto('/admin/collections/posts?q=Hello')
    await page.getByRole('link', { name: 'Hello from Playwright' }).click()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(badge(page, 'Published')).toBeVisible()
    await publicSite(page)
    await expect(page.getByRole('link', { name: 'Hello from Playwright' })).toBeVisible()
  })

  test('reads published posts from an edge route with @easy-cms/core/client (#336)', async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the edge route')
    const res = await page.request.get('/edge')
    expect(res.ok()).toBe(true)
    const body = await res.json()
    expect(body.runtime).toBe('edge-runtime')
    expect(body.posts).toContainEqual(expect.objectContaining({ title: 'Hello from Playwright' }))
  })

  test('updates a visitor’s live list as the admin publishes in another tab (realtime)', async ({
    page,
    browser,
  }) => {
    test.skip(
      test.info().project.name === 'standalone',
      'The Nuxt and Next.js examples have the live page',
    )
    // A visitor in their own browser window, without the admin's session.
    const visitorContext = await browser.newContext()
    const visitor = await visitorContext.newPage()
    try {
      await visitor.goto('/live')
      const list = visitor.getByTestId('live-posts')
      await expect(list.getByRole('link', { name: 'Hello from Playwright' })).toBeVisible()

      await page.goto('/admin/collections/posts?q=Hello')
      await page.getByRole('link', { name: 'Hello from Playwright' }).click()
      await page.getByRole('button', { name: 'Unpublish' }).click()
      await expect(page.getByRole('status')).toHaveText('Unpublished')
      // Gone from the visitor's list, with no reload.
      await expect(list.getByRole('link', { name: 'Hello from Playwright' })).toHaveCount(0)

      await page.getByRole('button', { name: 'Publish', exact: true }).click()
      await expect(badge(page, 'Published')).toBeVisible()
      await expect(list.getByRole('link', { name: 'Hello from Playwright' })).toBeVisible()
    } finally {
      await visitorContext.close()
    }
  })

  test('shows another admin’s saves and deletes live in the list and the edit page (realtime)', async ({
    page,
    browser,
  }) => {
    test.skip(
      test.info().project.name !== 'next',
      'Posts have realtime: true in the Next.js example',
    )
    // Admin A is `page`; admin B works in their own browser window.
    const contextB = await browser.newContext()
    await contextB.addInitScript(() => localStorage.setItem('easy-cms-locale', 'en'))
    const b = await contextB.newPage()
    const errorsB: string[] = []
    b.on('pageerror', (error) => errorsB.push(error.message))
    const title = page.getByRole('textbox', { name: 'Title', exact: true })
    const titleB = b.getByRole('textbox', { name: 'Title', exact: true })
    try {
      await login(b, ADMIN)
      await page.goto('/admin/collections/posts/new')
      await title.fill('Live target')
      await page.getByRole('button', { name: 'Publish', exact: true }).click()
      await expect(page.getByRole('status')).toHaveText('Created')
      await expect(page).toHaveURL(/\/posts\/\d+$/)
      const targetUrl = new URL(page.url()).pathname

      // B's list: live, the row there.
      await b.goto('/admin/collections/posts?q=Live')
      await expect(b.getByTestId('live-dot')).toHaveAttribute('data-status', 'live')
      await expect(b.getByRole('link', { name: 'Live target' })).toBeVisible()

      // A saves: B's row changes in place.
      await title.fill('Live target, renamed')
      await page.getByRole('button', { name: 'Publish', exact: true }).click()
      await expect(page.getByRole('status')).toHaveText('Saved')
      await expect(b.getByRole('link', { name: 'Live target, renamed' })).toBeVisible()
      // A's own save says nothing on A's page.
      await expect(page.getByText('Updated from the latest save')).toHaveCount(0)

      // A new post isn't inserted under B's cursor: B is told, and shows it.
      const second = await page.context().newPage()
      await second.goto('/admin/collections/posts/new')
      await second.getByRole('textbox', { name: 'Title', exact: true }).fill('Live second')
      await second.getByRole('button', { name: 'Save draft' }).click()
      await expect(second.getByRole('status')).toHaveText('Created')
      const pill = b.getByRole('button', { name: /1 change.*Show/ })
      await expect(pill).toBeVisible()
      await expect(b.getByRole('link', { name: 'Live second' })).toHaveCount(0)
      await pill.click()
      await expect(b.getByRole('link', { name: 'Live second' })).toBeVisible()
      await expect(pill).toHaveCount(0)

      // B's list greys out a row deleted elsewhere.
      await second.getByRole('button', { name: 'Delete' }).click()
      await second.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
      await expect(second).toHaveURL(/\/admin\/collections\/posts$/)
      await second.close()
      const deletedRow = b.getByRole('row', { name: /Live second/ })
      await expect(deletedRow.getByText('Deleted', { exact: true })).toBeVisible()
      await expect(deletedRow.getByRole('checkbox')).toBeDisabled()

      // B opens the post: with nothing unsaved, A's save loads silently.
      await b.goto(targetUrl)
      await expect(titleB).toHaveValue('Live target, renamed')
      await title.fill('Live target, third')
      await page.getByRole('button', { name: 'Publish', exact: true }).click()
      await expect(page.getByRole('status')).toHaveText('Saved')
      await expect(titleB).toHaveValue('Live target, third')
      await expect(b.getByText('Updated from the latest save')).toBeVisible()

      // With unsaved changes, B is asked; keeping theirs, saving asks before overwriting.
      await titleB.fill('B’s version')
      await title.fill('A’s version')
      await page.getByRole('button', { name: 'Publish', exact: true }).click()
      await expect(page.getByRole('status')).toHaveText('Saved')
      await expect(b.getByText('This document was saved elsewhere', { exact: true })).toBeVisible()
      await expect(titleB).toHaveValue('B’s version')
      await b.getByRole('button', { name: 'Keep mine' }).click()
      await expect(b.getByText('This document was saved elsewhere', { exact: true })).toHaveCount(0)
      await b.getByRole('button', { name: 'Publish', exact: true }).click()
      const confirm = b.getByRole('dialog')
      await expect(confirm).toContainText('saved elsewhere after you opened it')
      await confirm.getByRole('button', { name: 'Save mine' }).click()
      await expect(b.getByRole('status')).toHaveText('Saved')
      // A had nothing unsaved: B's save shows there.
      await expect(title).toHaveValue('B’s version')
      await expect(
        page.getByText('This document was saved elsewhere', { exact: true }),
      ).toHaveCount(0)

      // A deletes it: B keeps what they typed, and can't save it.
      await titleB.fill('B’s last words')
      await page.getByRole('button', { name: 'Delete' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
      await expect(page).toHaveURL(/\/admin\/collections\/posts$/)
      await expect(b.getByText('This document was deleted')).toBeVisible()
      await expect(titleB).toHaveValue('B’s last words')
      await expect(b.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled()
      expect(errorsB).toEqual([])
    } finally {
      await contextB.close()
    }
  })

  test('edits a draft while the published version stays live, and restores history (FR-VER)', async ({
    page,
  }) => {
    await page.goto('/admin/collections/posts?q=Hello')
    await page.getByRole('link', { name: 'Hello from Playwright' }).click()
    const title = page.getByRole('textbox', { name: 'Title', exact: true })
    await title.fill('Hello, edited in a draft')
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByRole('status')).toHaveText(
      'Draft saved. The published version is still live.',
    )
    await expect(badge(page, 'Published')).toBeVisible()
    await expect(badge(page, 'Unpublished changes')).toBeVisible()
    await shot(page, '07-pending-draft')

    // Visitors still see the published title.
    await publicSite(page)
    await expect(page.getByRole('link', { name: 'Hello from Playwright' })).toBeVisible()
    await expect(page.getByText('Hello, edited in a draft')).toHaveCount(0)

    // The list shows the draft, still marked as published, with unpublished changes.
    await page.goto('/admin/collections/posts?q=Hello')
    const row = page.getByRole('row', { name: /Hello, edited in a draft/ })
    await expect(row.getByText('Published', { exact: true })).toBeVisible()
    await expect(row.getByText('Unpublished changes')).toBeVisible()

    // The editor sees the draft; discarding goes back to the live content.
    await row.getByRole('link').click()
    await expect(title).toHaveValue('Hello, edited in a draft')
    await page.getByRole('button', { name: 'Discard changes' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Discard changes' }).click()
    await expect(page.getByRole('status')).toHaveText('Changes discarded')
    await expect(title).toHaveValue('Hello from Playwright')
    await expect(badge(page, 'Unpublished changes')).toHaveCount(0)

    // History: open the first version and restore it as a draft.
    const history = page.getByRole('complementary', { name: 'History' })
    const versions = history.getByRole('listitem')
    await expect(versions.first()).toBeVisible()
    await versions.last().getByRole('button').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: /^Version from / })).toBeVisible()
    await shot(page, '08-version')
    await dialog.getByRole('button', { name: 'Restore as draft' }).click()
    await expect(page.getByRole('status')).toHaveText('Version restored')
    await expect(badge(page, 'Unpublished changes')).toBeVisible()
    // Keep the live post as it was for the next tests.
    await page.getByRole('button', { name: 'Discard changes' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Discard changes' }).click()
    await expect(page.getByRole('status')).toHaveText('Changes discarded')
  })

  test('previews unsaved changes on the real page (FR-PRV)', async ({ page, context }) => {
    // Standalone: the frontend is on another origin and reads the draft with a preview token.
    await page.goto('/admin/collections/posts?q=Hello')
    await page.getByRole('link', { name: 'Hello from Playwright' }).click()
    await page.getByRole('button', { name: 'Preview' }).click()
    const preview = page.frameLocator('iframe[title="Live preview"]')
    await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Hello from Playwright')

    // Typing updates the page right away, without saving.
    const title = page.getByRole('textbox', { name: 'Title', exact: true })
    await title.fill('Hello, previewed live')
    await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Hello, previewed live')
    await expect(preview.getByRole('img', { name: 'A green circle' }).first()).toBeVisible()
    await shot(page, '09-live-preview')

    // Visitors still see the saved post.
    const visitor = await context.newPage()
    if (standalone()) {
      await publicSite(visitor)
      await expect(visitor.getByRole('link', { name: 'Hello from Playwright' })).toBeVisible()
      await expect(visitor.getByText('Hello, previewed live')).toHaveCount(0)
    } else {
      await visitor.goto(page.url().replace(/\/admin\/.*$/, '/posts/hello-from-playwright'))
      await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Hello from Playwright')
    }
    await visitor.close()

    // Put the title back so the form is clean again.
    await title.fill('Hello from Playwright')
    await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Hello from Playwright')
    await page.getByRole('button', { name: 'Close preview' }).click()
    await expect(page.getByRole('complementary', { name: 'History' })).toBeVisible()
  })

  test('previews a draft that was never published (FR-PRV-03)', async ({ page }) => {
    await page.goto('/admin/collections/posts?q=Secret')
    await page.getByRole('link', { name: 'Secret draft' }).click()
    await page.getByRole('button', { name: 'Preview' }).click()
    const preview = page.frameLocator('iframe[title="Live preview"]')
    await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Secret draft')
    await expect(preview.getByText('Draft preview')).toBeVisible()
  })

  test('translates a post into another language (FR-L10N)', async ({ page }) => {
    await page.goto('/admin/collections/posts?q=Hello')
    await page.getByRole('link', { name: 'Hello from Playwright' }).click()
    const languages = page.getByRole('group', { name: 'Content language' })
    const title = page.getByRole('textbox', { name: 'Title', exact: true })
    await expect(languages.getByRole('button', { name: 'Thai' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    // Not translated yet: the English button says so.
    await expect(
      languages.getByRole('button', { name: 'English (not translated yet)' }),
    ).toBeVisible()

    // English starts empty for translated fields; shared fields keep their values.
    await languages.getByRole('button', { name: 'English' }).click()
    await expect(title).toHaveValue('')
    await expect(page.getByLabel('Slug')).toHaveValue('hello-from-playwright')
    await title.fill('Hello in English')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Saved')
    await shot(page, '10-english')

    // Thai is untouched.
    await languages.getByRole('button', { name: 'Thai' }).click()
    await expect(title).toHaveValue('Hello from Playwright')

    // The list shows the default language and which translations each post has.
    await page.goto('/admin/collections/posts')
    const row = page.getByRole('row', { name: /Hello from Playwright/ })
    await expect(row.getByText('Thai: translated')).toBeAttached()
    // Only the title is in English; the excerpt and body are still Thai only.
    await expect(row.getByText('English: not translated yet')).toBeAttached()
    await expect(page.getByRole('group', { name: 'Content language' })).toHaveCount(0)

    // The site shows the default language.
    await publicSite(page)
    await expect(page.getByRole('link', { name: 'Hello from Playwright' })).toBeVisible()
  })

  test('adds content blocks (FR-BLK)', async ({ page }) => {
    await page.goto('/admin/collections/posts?q=Hello')
    await page.getByRole('link', { name: 'Hello from Playwright' }).click()
    await page.getByRole('button', { name: 'Add block' }).click()
    await page.getByRole('menuitem', { name: 'Quote' }).click()
    const quote = page.getByRole('listitem', { name: 'Block 1: Quote' })
    await quote.getByRole('textbox', { name: 'Text' }).fill('Blocks let editors lay out a page.')
    await quote.getByRole('textbox', { name: 'Author' }).fill('Ann')
    await page.getByRole('button', { name: 'Add block' }).click()
    await page.getByRole('menuitem', { name: 'Callout' }).click()
    const callout = page.getByRole('listitem', { name: 'Block 2: Callout' })
    await callout.getByRole('textbox', { name: 'Text' }).fill('Heads up')
    // Reorder: the callout first.
    await callout.getByRole('button', { name: 'Move row 2 up' }).click()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Saved')
    await shot(page, '11-blocks')

    await page.reload()
    await expect(page.getByRole('listitem', { name: 'Block 1: Callout' })).toBeVisible()
    await expect(
      page.getByRole('listitem', { name: 'Block 2: Quote' }).getByRole('textbox', { name: 'Text' }),
    ).toHaveValue('Blocks let editors lay out a page.')

    if (!standalone()) {
      await page.goto(page.url().replace(/\/admin\/.*$/, '/posts/hello-from-playwright'))
      await expect(page.getByText('Blocks let editors lay out a page.')).toBeVisible()
      await expect(page.getByText('Heads up')).toBeVisible()
    }
  })

  test('schedules publishing (FR-SCH)', async ({ page }) => {
    await page.goto('/admin/collections/posts?q=Secret')
    await page.getByRole('link', { name: 'Secret draft' }).click()
    await page.getByRole('button', { name: 'Schedule' }).click()
    const dialog = page.getByRole('dialog', { name: 'Schedule' })
    await expect(dialog.getByLabel('Action')).toHaveValue('publish')
    await dialog.getByRole('button', { name: 'Schedule' }).click()
    const notice = page.getByText(/^Publishes on /)
    await expect(notice).toBeVisible()
    await shot(page, '12-scheduled')
    // The status says so (#303): in the header, a button back to the dialog; in the list, with
    // its own filter.
    const chip = page.getByRole('button', { name: /^Scheduled · / })
    await expect(chip).toBeVisible()
    await chip.click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await page.goto('/admin/collections/posts?scheduled=1')
    await expect(page.getByRole('row')).toHaveCount(2)
    await expect(page.getByRole('row').nth(1)).toContainText(/Secret draft.*Scheduled · /s)
    await page.getByRole('link', { name: 'Secret draft' }).click()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(notice).toHaveCount(0)
  })

  test('lists, searches, sorts and bulk-deletes (FR-ADM-04)', async ({ page }) => {
    for (const title of ['Alpha note', 'Beta note', 'Gamma note']) {
      await page.goto('/admin/collections/posts/new')
      await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
      await page.getByRole('button', { name: 'Save draft' }).click()
      await expect(page.getByRole('status')).toHaveText('Created')
    }
    await page.goto('/admin/collections/posts')
    await expect(page.getByRole('row')).toHaveCount(6) // header + 5 posts
    await shot(page, '04-list')

    await page.getByPlaceholder('Search Title').fill('note')
    await expect(page.getByRole('row')).toHaveCount(4)
    await expect(page).toHaveURL(/q=note/)

    await page.getByRole('button', { name: /^Title/ }).click()
    await expect(page.getByRole('row').nth(1)).toContainText('Alpha note')
    await page.getByRole('button', { name: /^Title/ }).click()
    await expect(page.getByRole('row').nth(1)).toContainText('Gamma note')

    await page.getByRole('checkbox', { name: 'Select Alpha note' }).check()
    await page.getByRole('checkbox', { name: 'Select Beta note' }).check()
    await expect(page.getByText('2 selected')).toBeVisible()
    await page.getByRole('button', { name: 'Delete selected' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByRole('row')).toHaveCount(2)
    await expect(page.getByRole('row').nth(1)).toContainText('Gamma note')
  })

  test('filters a list by several conditions, kept in the URL (#88)', async ({ page }) => {
    await page.goto('/admin/collections/posts')
    await page.getByRole('button', { name: /^Filter/ }).click()
    const panel = page.getByRole('dialog', { name: 'Show documents where' })
    await panel.getByRole('combobox', { name: 'Field', exact: true }).first().selectOption('title')
    // A condition without a value says so, rather than being dropped.
    await panel.getByRole('button', { name: 'Apply filters' }).click()
    await expect(panel.getByRole('alert')).toHaveText('Enter a value, or remove this condition.')
    await expect(panel.getByRole('textbox', { name: 'Value', exact: true }).first()).toBeFocused()
    await panel.getByRole('textbox', { name: 'Value', exact: true }).first().fill('note')
    await panel.getByRole('button', { name: 'Add condition' }).click()
    await panel
      .getByRole('combobox', { name: 'Field', exact: true })
      .nth(1)
      .selectOption('createdAt')
    await panel
      .getByRole('combobox', { name: 'Condition', exact: true })
      .nth(1)
      .selectOption('after')
    await panel.getByRole('button', { name: 'Last 7 days' }).click()
    await panel.getByRole('button', { name: 'Apply filters' }).click()
    await expect(panel).toBeHidden()

    await expect(page.getByRole('row')).toHaveCount(2)
    await expect(page.getByRole('row').nth(1)).toContainText('Gamma note')
    const url = () => decodeURIComponent(page.url())
    expect(url()).toContain('where[and][0][title][like]=note')
    expect(url()).toMatch(/where\[and\]\[1\]\[createdAt\]\[gte\]=\d{4}-/)
    const chips = page.getByRole('list', { name: 'Filters' })
    await expect(chips.getByRole('listitem')).toHaveCount(2)
    await expect(page.getByRole('button', { name: /^Filter\s*2$/ })).toBeVisible()

    // The link keeps the list: shared or reloaded, it filters the same.
    await page.reload()
    await expect(page.getByRole('row')).toHaveCount(2)

    await page.getByRole('button', { name: 'Remove filter: Title contains “note”' }).click()
    await expect(chips.getByRole('listitem')).toHaveCount(1)
    expect(url()).not.toContain('[title]')
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(chips).toBeHidden()

    // Older links still work, and a chip opens the panel to change them.
    await page.goto('/admin/collections/posts?status=draft')
    await expect(chips.getByRole('listitem')).toHaveText(['Status: Draft'])
    await chips.getByRole('button', { name: 'Status: Draft', exact: true }).click()
    await expect(panel).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()

    // On a phone the panel fits the screen.
    await page.setViewportSize({ width: 375, height: 800 })
    await page.getByRole('button', { name: /^Filter/ }).click()
    const box = await panel.boundingBox()
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true)
  })

  test('pages through a list: links, Next by cursor, go to page, rows per page (#279)', async ({
    page,
  }) => {
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const ids: number[] = []
    for (let n = 1; n <= 45; n++) {
      const created = await page.request.post('/api/cms/posts?depth=0', {
        headers,
        data: { title: `Pager ${String(n).padStart(2, '0')}` },
      })
      expect(created.status()).toBe(201)
      ids.push(((await created.json()) as { id: number }).id)
    }

    await page.goto('/admin/collections/posts?q=Pager&sort=title')
    const footer = page.locator('.table-footer')
    const pager = page.getByRole('navigation', { name: 'Pagination' })
    // The rows, then the total, loaded after them.
    await expect(footer.getByText('1–20 of 45')).toBeVisible()
    await expect(pager.getByRole('button', { name: 'Page 3' })).toBeVisible()
    await expect(pager.getByRole('button', { name: 'Page 1' })).toHaveAttribute(
      'aria-current',
      'page',
    )

    // Next goes by cursor; Previous comes back the same way.
    const byCursor = page.waitForRequest((r) => /\/api\/cms\/posts\?.*cursor=[^&]+/.test(r.url()))
    await pager.getByRole('button', { name: 'Next' }).click()
    await byCursor
    await expect(page).toHaveURL(/page=2/)
    await expect(page.getByRole('link', { name: 'Pager 21', exact: true })).toBeVisible()
    await expect(footer.getByText('21–40 of 45')).toBeVisible()
    await pager.getByRole('button', { name: 'Previous' }).click()
    await expect(page.getByRole('link', { name: 'Pager 01', exact: true })).toBeVisible()

    // Go to a page past the last: the last.
    await pager.getByLabel('Go to page').fill('9')
    await pager.getByLabel('Go to page').press('Enter')
    await expect(page).toHaveURL(/page=3/)
    await expect(footer.getByText('41–45 of 45')).toBeVisible()

    // 50 rows per page, remembered: one page, no page links.
    await footer.getByLabel('Rows per page').selectOption('50')
    await expect(footer.getByText('1–45 of 45')).toBeVisible()
    await expect(pager).toBeHidden()
    await page.reload()
    await expect(footer.getByText('1–45 of 45')).toBeVisible()

    // The other tests expect the posts list as it was.
    for (const id of ids)
      expect((await page.request.delete(`/api/cms/posts/${id}`, { headers })).status()).toBe(200)
  })

  test('publishes and deletes every match in the background (#280)', async ({ page }) => {
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    for (let n = 1; n <= 105; n++) {
      const created = await page.request.post('/api/cms/posts?depth=0', {
        headers,
        data: { title: `Bulk ${String(n).padStart(3, '0')}` },
      })
      expect(created.status()).toBe(201)
    }

    await page.goto('/admin/collections/posts?q=Bulk')
    await expect(page.locator('.table-footer').getByText('1–20 of 105')).toBeVisible()
    await page.getByRole('checkbox', { name: 'Select all on this page' }).check()
    await expect(page.getByText('All 20 on this page are selected.')).toBeVisible()
    await page.getByRole('button', { name: 'Select all 105 matching' }).click()
    const bar = page.getByRole('toolbar', { name: 'Actions for selected documents' })
    await expect(bar.getByText('105 selected')).toBeVisible()

    // Publish every match: the work runs on the server, its progress in the corner.
    await bar.getByRole('button', { name: 'Publish', exact: true }).click()
    const tasks = page.getByRole('region', { name: 'Background tasks' })
    await expect(tasks.getByText('Published Posts')).toBeVisible({ timeout: 30_000 })
    await expect(tasks.getByText('105 done · 0 skipped · 0 failed')).toBeVisible()
    expect(
      (await (
        await page.request.get('/api/cms/posts?where[title][like]=Bulk&limit=1&depth=0')
      ).json()) as { totalDocs: number },
    ).toMatchObject({ totalDocs: 105 })
    await tasks.getByRole('button', { name: 'Dismiss' }).click()

    // Deleting more than 100 asks for the number first.
    await page.getByRole('checkbox', { name: 'Select all on this page' }).check()
    await page.getByRole('button', { name: 'Select all 105 matching' }).click()
    await bar.getByRole('button', { name: 'Delete selected' }).click()
    const dialog = page.getByRole('dialog').filter({ hasText: 'Delete 105 documents?' })
    const confirm = dialog.getByRole('button', { name: 'Delete', exact: true })
    await expect(confirm).toBeDisabled()
    await dialog.getByLabel('Type 105 to confirm').fill('105')
    await confirm.click()
    await expect(tasks.getByText('Deleted Posts')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('No results')).toBeVisible()
  })

  test('picks from large collections: Show more, recent picks, media by type (#282)', async ({
    page,
  }) => {
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const categories: number[] = []
    for (let n = 1; n <= 12; n++) {
      const created = await page.request.post('/api/cms/categories?depth=0', {
        headers,
        data: { name: `Pick ${String(n).padStart(2, '0')}` },
      })
      categories.push(((await created.json()) as { id: number }).id)
    }

    // The relationship field: 10 results, then Show more.
    await page.goto('/admin/collections/posts/new')
    const field = page.getByLabel('Category', { exact: true })
    await field.fill('Pick')
    const options = page.getByRole('listbox').getByRole('option')
    await expect(options.filter({ hasText: /^Pick/ })).toHaveCount(10)
    await page.getByRole('option', { name: 'Show more' }).click()
    await expect(options.filter({ hasText: /^Pick/ })).toHaveCount(12)
    await expect(page.getByRole('option', { name: 'Show more' })).toBeHidden()

    // A pick comes first next time, while nothing is typed.
    await page.getByRole('option', { name: 'Pick 12' }).click()
    await page.getByRole('button', { name: 'Remove Pick 12' }).click()
    await field.click()
    await expect(page.getByRole('listbox').getByText('Recently picked')).toBeVisible()
    await expect(options.first()).toHaveText('Pick 12')
    await page.keyboard.press('Escape')

    // The media library: by type, and by alt text.
    const photo = readFileSync(PHOTO)
    const media: number[] = []
    for (const [name, mimeType, buffer, alt] of [
      ['pick-photo.png', 'image/png', photo, 'Pick photo alt'],
      ['pick-terms.pdf', 'application/pdf', Buffer.from('%PDF-1.4\n%%EOF\n'), 'Pick terms alt'],
    ] as const) {
      const uploaded = await page.request.post('/api/cms/media', {
        headers,
        multipart: { file: { name, mimeType, buffer }, alt },
      })
      expect(uploaded.status()).toBe(201)
      media.push(((await uploaded.json()) as { id: number }).id)
    }
    await page.goto('/admin/collections/media?q=pick-')
    const types = page.getByRole('group', { name: 'File type' })
    await types.getByRole('button', { name: 'Images' }).click()
    await expect(page).toHaveURL(/type=image/)
    const photoCard = page.getByRole('link', { name: /^Pick photo alt/ })
    const termsCard = page.getByRole('link', { name: /^Pick terms alt/ })
    await expect(photoCard).toBeVisible()
    await expect(termsCard).toBeHidden()
    await types.getByRole('button', { name: 'Documents' }).click()
    await expect(termsCard).toBeVisible()
    await expect(photoCard).toBeHidden()
    await types.getByRole('button', { name: 'All' }).click()
    await page
      .getByRole('searchbox', { name: 'Search file name or alt text' })
      .fill('Pick terms alt')
    await expect(termsCard).toBeVisible()
    await expect(photoCard).toBeHidden()

    for (const id of categories) await page.request.delete(`/api/cms/categories/${id}`, { headers })
    for (const id of media) await page.request.delete(`/api/cms/media/${id}`, { headers })
  })

  test('keeps the header in view, offers compact rows, and retries a failed load (#281)', async ({
    page,
  }) => {
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const ids: number[] = []
    for (let n = 1; n <= 3; n++) {
      const created = await page.request.post('/api/cms/posts?depth=0', {
        headers,
        data: { title: `Density ${n}` },
      })
      ids.push(((await created.json()) as { id: number }).id)
    }
    await page.goto('/admin/collections/posts')
    const table = page.locator('.table-wrap.scroll')
    await expect(table.getByRole('row').nth(1)).toBeVisible()
    // The table scrolls in its own box; its header and footer stay put.
    expect(
      await table
        .locator('thead th')
        .first()
        .evaluate((th) => getComputedStyle(th).position),
    ).toBe('sticky')

    // Compact rows, remembered after a reload.
    const rowHeight = () =>
      table
        .locator('tbody tr')
        .first()
        .evaluate((tr) => tr.getBoundingClientRect().height)
    const comfortable = await rowHeight()
    await page.getByRole('button', { name: 'Compact rows' }).click()
    await expect(page.getByRole('button', { name: 'Compact rows' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(await rowHeight()).toBeLessThan(comfortable)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Compact rows' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.getByRole('button', { name: 'Comfortable rows' }).click()

    // A list that fails to load offers Retry, which loads it.
    let fail = true
    await page.route('**/api/cms/posts?**', (route) => (fail ? route.abort() : route.continue()))
    await page.getByPlaceholder('Search Title').fill('zz-no-such-post')
    const alert = page
      .getByRole('alert')
      .filter({ has: page.getByRole('button', { name: 'Retry' }) })
    await expect(alert).toBeVisible()
    fail = false
    await alert.getByRole('button', { name: 'Retry' }).click()
    await expect(alert).toBeHidden()
    await expect(page.getByText('No results.')).toBeVisible()
    await page.unroute('**/api/cms/posts?**')
    for (const id of ids) await page.request.delete(`/api/cms/posts/${id}`, { headers })
  })

  test('links rich text to a document, kept by id (#326)', async ({ page }) => {
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const create = async (data: Record<string, unknown>) =>
      (
        (await (await page.request.post('/api/cms/posts?depth=0', { headers, data })).json()) as {
          id: number
        }
      ).id
    const target = await create({ title: 'Link target', slug: 'link-target', status: 'published' })
    const linking = await create({
      title: 'Linking',
      body: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Read more' }] }],
      },
    })

    await page.goto(`/admin/collections/posts/${linking}`)
    const editor = page.locator('.rte-content')
    await editor.click()
    await page.keyboard.press('End')
    await page.keyboard.press('Shift+Home')
    await page.getByRole('button', { name: 'Link', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Link' })
    await dialog.getByLabel('A document').check()
    await dialog.getByLabel('Document', { exact: true }).fill('Link target')
    await page.getByRole('option', { name: 'Link target' }).click()
    await dialog.getByRole('button', { name: 'Apply' }).click()
    await expect(editor.locator('a[data-doc]')).toHaveText('Read more')
    const saved = page.waitForResponse(
      (r) => r.url().includes(`/api/cms/posts/${linking}`) && r.request().method() === 'PATCH',
    )
    await page.getByRole('button', { name: 'Save draft' }).click()
    expect((await saved).ok()).toBe(true)

    // Kept by id; read with the target's URL, which follows its slug.
    const linkOf = async (query: string) => {
      const doc = (await (
        await page.request.get(`/api/cms/posts/${linking}?draft=true${query}`)
      ).json()) as {
        body: { content: { content: { marks?: { attrs: Record<string, unknown> }[] }[] }[] }
      }
      return doc.body.content[0]?.content[0]?.marks?.[0]?.attrs
    }
    expect(await linkOf('&depth=0')).toMatchObject({
      doc: { relationTo: 'posts', value: target },
      href: null,
    })
    // The standalone app's preview URL names the id; the others' the slug, which can change.
    const where = standalone() ? `post=${target}` : 'link-target'
    expect(String((await linkOf(''))?.href)).toContain(where)
    if (!standalone()) {
      await page.request.patch(`/api/cms/posts/${target}`, {
        headers,
        data: { slug: 'link-moved' },
      })
      expect(String((await linkOf(''))?.href)).toContain('link-moved')
    }

    for (const id of [linking, target])
      await page.request.delete(`/api/cms/posts/${id}`, { headers })
  })

  test('shows a ui field: a component that stores nothing (#325)', async ({ page }) => {
    // The standalone app's posts have readingTime, worked out by admin/reading-time.js.
    test.skip(standalone() === false, 'the ui field is in the standalone example')
    await page.goto('/admin/collections/posts/new')
    await expect(page.getByText('Reading time', { exact: true })).toBeVisible()
    await expect(page.locator('ecms-reading-time')).toHaveText('About 1 min read')
    await page.locator('.rte-content').click()
    await page.keyboard.type('word '.repeat(500))
    await expect(page.locator('ecms-reading-time')).toHaveText('About 2 min read')
    // Saved without it: nothing stored, nothing in the API.
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Reading time test')
    const saved = page.waitForResponse(
      (r) => r.url().includes('/api/cms/posts') && r.request().method() === 'POST',
    )
    await page.getByRole('button', { name: 'Save draft' }).click()
    const doc = (await (await saved).json()) as Record<string, unknown>
    expect(doc).not.toHaveProperty('readingTime')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    await page.request.delete(`/api/cms/posts/${doc.id}`, {
      headers: { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin },
    })
  })

  test('edits a field through an admin component built from Vue, React or Svelte (#443)', async ({
    page,
  }) => {
    // examples/*/admin/components/example-excerpt-tools: .vue in Nuxt, .tsx in Next.js, .svelte
    // in the standalone app, built by `easy-cms build:admin`.
    await page.goto('/admin/collections/posts/new')
    const tools = page.locator('example-excerpt-tools')
    await expect(tools).toContainText('0 / 300')
    await expect(tools.getByRole('button', { name: 'Use the title' })).toBeDisabled()
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Built with a framework')
    await tools.getByRole('button', { name: 'Use the title' }).click()
    await expect(page.getByLabel('Excerpt')).toHaveValue('Built with a framework')
    await expect(tools).toContainText('22 / 300')
  })

  test('shows posts on a calendar, and creates one from a day (#272)', async ({ page }) => {
    // The standalone app's posts: admin.calendar by publishedAt, coloured by category.
    test.skip(test.info().project.name !== 'standalone', 'admin.calendar is set in standalone')
    await page.goto('/admin/collections/posts')
    await page.getByRole('button', { name: 'Calendar', exact: true }).click()
    await expect(page).toHaveURL(/calendar=month/)
    await expect(page.getByText(/^Time zone: /)).toBeVisible()

    // Pick 15 May 2030 (its number, by keyboard too): the side card shows that day, empty; a new
    // post starting then, in a drawer.
    await page.goto('/admin/collections/posts?calendar=month&date=2030-05-01')
    await expect(page.getByRole('heading', { name: 'May 2030' })).toBeVisible()
    await page.getByRole('button', { name: /^Wednesday,? 15 May 2030$/ }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/day=2030-05-15/)
    const day = page.getByRole('region', { name: 'Wednesday 15 May' })
    await expect(day.getByText('Nothing on this day.')).toBeVisible()
    await day.getByRole('button', { name: 'New on this day' }).click()
    const drawer = page.getByRole('dialog', { name: 'Create Post' })
    await expect(drawer.getByLabel('Published at')).toHaveValue('2030-05-15T00:00')
    await drawer.getByRole('textbox', { name: 'Title', exact: true }).fill('Calendar post')
    await drawer.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(drawer).toBeHidden()

    // On its day, named in full for screen readers, and in the day's card; a click opens it.
    const event = page.getByRole('link', { name: /^Calendar post, Wednesday,? 15 May 2030/ })
    await expect(event).toBeVisible()
    await expect(day.getByRole('link', { name: /Calendar post/ })).toContainText('All day')

    // Move it without dragging (the keyboard way): to the next day at 09:00, then undo.
    await day.getByRole('button', { name: 'Move to… Calendar post' }).click()
    const moveDialog = page.getByRole('dialog', { name: 'Move “Calendar post”' })
    await expect(moveDialog.getByLabel('Starts')).toHaveValue('2030-05-15T00:00')
    await moveDialog.getByLabel('Starts').fill('2030-05-16T09:00')
    await moveDialog.getByRole('button', { name: 'Move', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Moved.' })).toBeVisible()
    const moved = page.getByRole('link', {
      name: /^Calendar post, Thursday,? 16 May 2030 at 09:00/,
    })
    await expect(moved).toBeVisible()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Moved back.' })).toBeVisible()
    await expect(event).toBeVisible()
    await expect(moved).toBeHidden()

    await page.getByRole('button', { name: 'Week', exact: true }).click()
    await expect(page).toHaveURL(/calendar=week/)
    await page.getByRole('button', { name: 'Month', exact: true }).click()
    await event.click()
    await expect(page).toHaveURL(/\/admin\/collections\/posts\/\d+$/)
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      'Calendar post',
    )

    // The Calendar page: in the menu right after Content, every source, each one hideable.
    await fromMenu(page, 'Home', 'Calendar')
    await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible()
    await page.goto('/admin/calendar?view=month&date=2030-05-01')
    const onPage = page.getByRole('link', { name: /^Calendar post, Wednesday,? 15 May 2030/ })
    await expect(onPage).toBeVisible()
    await page.getByRole('checkbox', { name: 'Posts' }).uncheck()
    await expect(onPage).toBeHidden()
    await page.reload()
    await expect(page.getByRole('checkbox', { name: 'Posts' })).not.toBeChecked()
    await page.getByRole('checkbox', { name: 'Posts' }).check()
    await expect(onPage).toBeVisible()
  })

  test('deletes from the edit page and warns about unsaved changes (FR-ADM-08)', async ({
    page,
  }) => {
    await page.goto('/admin/collections/posts?q=Gamma')
    await page.getByRole('link', { name: 'Gamma note' }).click()
    await expect(page.getByRole('heading', { name: 'Gamma note' })).toBeVisible()
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Gamma note (edited)')

    // Leaving with unsaved changes asks first; dismissing stays on the page.
    page.once('dialog', (dialog) => dialog.dismiss())
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Categories' })
      .click()
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      'Gamma note (edited)',
    )

    await page.getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect(page).toHaveURL(/\/admin\/collections\/posts$/)
    await expect(page.getByRole('link', { name: /Gamma note/ })).toHaveCount(0)
  })

  test('edits a global', async ({ page }) => {
    await fromMenu(page, 'Settings', 'Site')
    await page.getByLabel('Tagline').fill('Tested end to end')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved')
    await publicSite(page)
    await expect(page.getByText('Tested end to end')).toBeVisible()
  })

  test('links to posts or pages from one field (#327)', async ({ page }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the field')
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const created = await page.request.post('/api/cms/pages', {
      headers,
      data: { status: 'published', title: 'Contact us', slug: 'contact-us' },
    })
    expect(created.status()).toBe(201)
    const contact = (await created.json()) as { id: number }

    await fromMenu(page, 'Settings', 'Site')
    const featured = page.getByRole('combobox', { name: 'Featured' })
    // Posts first; then the collection beside the search switches to pages.
    await featured.fill('Hello')
    await page.getByRole('option', { name: 'Hello from Playwright' }).click()
    await page.getByRole('combobox', { name: 'Collection' }).selectOption({ label: 'Page' })
    await featured.fill('Contact')
    await page.getByRole('option', { name: 'Contact us' }).click()
    const chips = page.locator('.chip')
    await expect(chips).toHaveText(['Post · Hello from Playwright', 'Page · Contact us'])
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved')

    await page.reload()
    await expect(chips).toHaveText(['Post · Hello from Playwright', 'Page · Contact us'])
    const site = (await (await page.request.get('/api/cms/globals/site?depth=0')).json()) as {
      featured: { relationTo: string; value: number }[]
    }
    expect(site.featured.map((f) => f.relationTo)).toEqual(['posts', 'pages'])
    expect(site.featured[1]?.value).toBe(contact.id)
  })

  test('places blocks between paragraphs of rich text (#328)', async ({ page }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the blocks')
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const created = await page.request.post('/api/cms/posts', {
      headers,
      data: {
        title: 'Blocks in the body',
        slug: 'blocks-in-the-body',
        body: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'First paragraph' }] },
            { type: 'paragraph' },
          ],
        },
      },
    })
    expect(created.status()).toBe(201)
    const post = (await created.json()) as { id: number }

    await page.goto(`/admin/collections/posts/${post.id}`)
    const body = page.locator('.rte-content')
    // `/` on an empty line: the callout.
    await expect(body).toContainText('First paragraph')
    await body.locator('p').last().click()
    // ProseMirror takes the click's cursor on the next selectionchange: wait for it.
    await expect(
      body.locator('p.is-empty, p:has(> br.ProseMirror-trailingBreak)').last(),
    ).toBeVisible()
    await page.waitForFunction(() => {
      const node = window.getSelection()?.anchorNode
      return node?.nodeName === 'P' && node.textContent === ''
    })
    await page.keyboard.type('/')
    await page.getByRole('option', { name: 'Callout' }).click()
    const drawer = page.getByRole('dialog', { name: 'Callout' })
    await drawer.getByLabel('Tone').selectOption('warning')
    await drawer.getByLabel('Text').fill('Mind the gap')
    await drawer.getByRole('button', { name: 'Done' }).click()
    // Its card's text comes from `admin.summary`, on the server.
    await expect(page.locator('.rte-block').first()).toContainText('warning: Mind the gap')

    // The toolbar's button: a card for a page.
    await page.getByRole('button', { name: 'Insert block' }).click()
    await page.getByRole('option', { name: 'Card' }).click()
    const card = page.getByRole('dialog', { name: 'Card' })
    await card.getByRole('combobox', { name: 'Collection' }).selectOption({ label: 'Page' })
    await card.getByRole('combobox', { name: 'Post or page' }).fill('Contact')
    await page.getByRole('option', { name: 'Contact us' }).click()
    await card.getByRole('button', { name: 'Done' }).click()
    await expect(page.locator('.rte-block').nth(1)).toContainText('Page · Contact us')

    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(badge(page, 'Published')).toBeVisible()

    await page.goto('/posts/blocks-in-the-body')
    await expect(page.getByText('First paragraph')).toBeVisible()
    await expect(page.locator('aside.callout.warning')).toHaveText('Mind the gap')
    await expect(page.locator('a.doc-card')).toHaveText('Contact us')
    await expect(page.locator('a.doc-card')).toHaveAttribute('href', '/contact-us')
  })

  test('saves a list as a view, opens it, and opens the list with it (#87)', async ({ page }) => {
    await page.goto('/admin/collections/posts')
    const views = page.getByRole('group', { name: 'Views' })
    await page.getByRole('searchbox').fill('Hello')
    await expect(page).toHaveURL(/q=Hello/)
    await page.getByRole('button', { name: 'Save view' }).click()
    await page.getByRole('textbox', { name: 'View name' }).fill('Hello posts')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('View "Hello posts" saved')
    const tab = views.getByRole('button', { name: 'Hello posts' })
    await expect(tab).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/view=\d+/)

    // All clears it; the tab brings it back.
    await views.getByRole('button', { name: 'All' }).click()
    await expect(page.getByRole('searchbox')).toHaveValue('')
    await tab.click()
    await expect(page.getByRole('searchbox')).toHaveValue('Hello')

    // The list opens with it.
    await page.getByRole('button', { name: 'Actions for Hello posts' }).click()
    await page.getByRole('button', { name: 'Open the list with this view' }).click()
    await expect(page.getByRole('status')).toHaveText('The list opens with this view')
    await page.goto('/admin/collections/posts')
    await expect(page).toHaveURL(/view=\d+/)
    await expect(page.getByRole('searchbox')).toHaveValue('Hello')

    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Actions for Hello posts' }).click()
    await page.getByRole('button', { name: 'Delete view' }).click()
    await expect(views.getByRole('button', { name: 'Hello posts' })).toHaveCount(0)
  })

  test('exports the list to CSV (#89)', async ({ page }) => {
    await page.goto('/admin/collections/posts?q=Hello')
    await page.getByRole('button', { name: 'Export CSV' }).click()
    const dialog = page.getByRole('dialog', { name: 'Export to CSV' })
    await expect(dialog.getByRole('radio', { name: /^All \d+ matching the list$/ })).toBeChecked()
    const download = page.waitForEvent('download')
    await dialog.getByRole('button', { name: /^Download/ }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^posts-\d{4}-\d{2}-\d{2}\.csv$/)
    const text = (await readFile((await file.path()) as string, 'utf8')).replace(/^\uFEFF/, '')
    const [header, ...rows] = text.trimEnd().split('\r\n')
    expect(header).toMatch(/^ID,Title,.*Updated$/)
    expect(rows.some((row) => row.includes('Hello from Playwright'))).toBe(true)
    await expect(dialog).toHaveCount(0)
  })

  test('connects an account on the Integrations page (#311)', async ({ page }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has an integration')
    await page.goto('/admin/integrations')
    await expect(page.getByRole('heading', { level: 1, name: 'Integrations' })).toBeVisible()
    // One row per integration; its drawer holds the accounts.
    const row = page.getByRole('listitem').filter({ hasText: 'Status webhook' })
    await expect(row).toContainText('Not connected')
    await page.getByRole('button', { name: 'Connect Status webhook' }).click()
    const card = page.getByRole('dialog', { name: 'Status webhook' })
    await expect(page).toHaveURL(/open=status-webhook/)
    // On and off is a switch.
    const onOff = card.getByRole('switch', { name: 'Turn on Status webhook' })
    await expect(onOff).toBeChecked()
    if (SHOTS) await card.locator('header').screenshot({ path: `${SHOTS}/integrations-switch.png` })
    // Nothing connected yet: the form is open.
    await card.getByRole('textbox', { name: 'URL' }).fill('not a url')
    await card.getByLabel('Token').fill('token-0001')
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(card.getByRole('alert')).toHaveText('Not a URL')
    await card.getByRole('textbox', { name: 'URL' }).fill('https://status.example.com/hook')
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('"Status webhook" connected')
    // The token is masked; the account comes from the test.
    await expect(card.getByText('status.example.com')).toBeVisible()
    await expect(card.getByText('Default')).toBeVisible()
    await card.getByRole('button', { name: 'Test' }).click()
    await expect(page.getByRole('status')).toHaveText('It works: status.example.com')
    await card.getByRole('button', { name: 'Close' }).click()
    await expect(card).toBeHidden()
    await expect(row).toContainText('1 connected')
    // The search and the categories narrow the list; what the code sets is listed too.
    const search = page.getByRole('searchbox', { name: 'Search integrations' })
    await search.fill('status')
    await expect(page.getByRole('listitem').filter({ hasText: 'Telegram' })).toHaveCount(0)
    await expect(row).toBeVisible()
    await search.fill('')
    await page.getByRole('button', { name: /^Set in code/ }).click()
    await expect(row).toHaveCount(0)
    await expect(page.getByRole('listitem').filter({ hasText: 'Storage' })).toBeVisible()
    await page.getByRole('button', { name: 'All', exact: true }).click()
    await page.getByRole('button', { name: 'Manage Status webhook' }).click()
    page.once('dialog', (dialog) => dialog.accept())
    await card.getByRole('button', { name: 'Disconnect Status webhook' }).click()
    await expect(card.getByText('No account connected yet.')).toBeVisible()
  })

  test('connects Telegram for notifications, finding the chat (#356)', async ({ page }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the notify plugin')
    await page.goto('/admin/integrations')
    await page.getByRole('button', { name: 'Connect Telegram' }).click()
    const card = page.getByRole('dialog', { name: 'Telegram' })
    await card.getByLabel('Bot token').fill('123456:e2e-token')
    // The chats the bot was written to (the mock Telegram, TELEGRAM_API_URL).
    await card.getByRole('button', { name: 'Find Chat ID' }).click()
    await card
      .getByRole('group', { name: 'Found for Chat ID' })
      .getByRole('button', { name: 'Site team (group)' })
      .click()
    await expect(card.getByRole('textbox', { name: 'Chat ID' })).toHaveValue('-1001')
    // The example's admin is in Thai; these messages in English.
    await card.getByRole('combobox', { name: 'Language' }).selectOption('en')
    const events = card.getByRole('group', { name: 'Events' })
    await events.getByRole('checkbox', { name: 'A form was sent' }).check()
    await events.getByRole('checkbox', { name: 'A backup failed' }).check()
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('"Telegram" connected')
    await expect(card.getByText('@easy_cms_e2e_bot')).toBeVisible()
    // Connecting sent a test message to the chat.
    const sent = (await (await page.request.get('http://localhost:3112/sent')).json()) as {
      chat_id: string
      text: string
    }[]
    expect(sent.at(-1)).toMatchObject({ chat_id: '-1001' })
    expect(sent.at(-1)?.text).toContain('test message')
  })

  test('connects an AI provider after accepting its policy, and sets AI up (#357)', async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the AI plugin')
    await page.goto('/admin/integrations?category=ai')
    await expect(page.getByRole('listitem').filter({ hasText: 'AI settings' })).toContainText(
      'No AI provider connected yet',
    )
    await page.getByRole('button', { name: 'Connect Anthropic (Claude)' }).click()
    const card = page.getByRole('dialog', { name: 'Anthropic (Claude)' })
    // The provider's policy first, once (the mock Anthropic API, ANTHROPIC_API_URL).
    const consent = card.getByRole('group', { name: 'Before connecting' })
    await expect(consent).toContainText('are sent to Anthropic')
    await expect(consent.getByRole('link', { name: /Privacy policy/ })).toHaveAttribute(
      'href',
      'https://www.anthropic.com/legal/privacy',
    )
    await consent.getByRole('button', { name: 'Accept and connect' }).click()
    await card.getByLabel('API key').fill('sk-ant-e2e')
    await card.getByRole('button', { name: 'Find Model' }).click()
    await card
      .getByRole('group', { name: 'Found for Model' })
      .getByRole('button', { name: 'Claude E2E (claude-e2e-1)' })
      .click()
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('"Anthropic (Claude)" connected')
    // Connecting tested it: the model answered, and its tokens count on the card.
    await expect(card.getByText('claude-e2e-1')).toBeVisible()
    await expect(card.getByText('This month: requests 1, tokens 13')).toBeVisible()
    await card.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'Manage AI settings' }).click()
    const box = page.getByRole('dialog', { name: 'AI settings' })
    await box
      .getByRole('combobox', { name: 'Main connection' })
      .selectOption('anthropic:Anthropic (Claude)')
    await expect(page.getByRole('status')).toHaveText('AI settings saved')
    const limit = box.getByRole('spinbutton', { name: 'Requests per user per day' })
    await limit.fill('50')
    await box.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('AI settings saved')
    // The drawer is in the address: a reload opens it again.
    await page.reload()
    await expect(limit).toHaveValue('50')
    await expect(box.getByRole('combobox', { name: 'Main connection' })).toHaveValue(
      'anthropic:Anthropic (Claude)',
    )
    await expect(box.getByRole('table', { name: 'By feature' })).toContainText('Test button')
    await page.keyboard.press('Escape')
    await expect(box).toBeHidden()
    await expect(page.getByRole('listitem').filter({ hasText: 'AI settings' })).toContainText(
      'Main: Anthropic (Claude)',
    )
  })

  test('writes alt text with AI, from an upload field and the media library (#358)', async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the AI plugin')
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const images = (await (
      await page.request.get('/api/cms/media?where[filename][like]=.png&limit=50&depth=0')
    ).json()) as { docs: { id: number; filename: string; alt?: string | null }[] }
    const [first, second] = images.docs.filter((d) => !d.alt)
    expect(second).toBeTruthy()

    // A post whose cover has no alt text: the field says so, and opens the file to add it.
    const post = (await (
      await page.request.post('/api/cms/posts', {
        headers,
        data: { title: 'A cover without words', cover: second?.id },
      })
    ).json()) as { id: number }
    await page.goto(`/admin/collections/posts/${post.id}`)
    await page.getByRole('button', { name: 'No alt text' }).click()
    const drawer = page.getByRole('dialog').filter({ has: page.getByLabel('Alternative text') })
    const alt = drawer.getByLabel('Alternative text')
    await drawer.getByRole('button', { name: 'Write with AI' }).click()
    // Written into the form, for review; Undo takes it back.
    await expect(alt).toHaveValue('A mountain lake at sunrise')
    const hint = drawer.getByRole('status').filter({ hasText: 'Written by AI' })
    await hint.getByRole('button', { name: 'Undo' }).click()
    await expect(alt).toHaveValue('')
    await drawer.getByRole('button', { name: 'Write with AI' }).click()
    await expect(alt).toHaveValue('A mountain lake at sunrise')
    await drawer.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('button', { name: 'No alt text' })).toHaveCount(0)

    // In the media library.
    await page.goto(`/admin/collections/media/${first?.id}`)
    await page.getByRole('button', { name: 'Write with AI' }).click()
    await expect(page.getByLabel('Alternative text')).toHaveValue('A mountain lake at sunrise')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect
      .poll(async () => {
        const doc = (await (await page.request.get(`/api/cms/media/${first?.id}`)).json()) as {
          alt?: string
        }
        return doc.alt
      })
      .toBe('A mountain lake at sunrise')
  })

  test('writes the SEO title and description with AI (#358)', async ({ page }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the AI plugin')
    await page.goto('/admin/collections/posts?q=A cover without words')
    await page.getByRole('link', { name: 'A cover without words' }).click()
    await page.getByRole('tab', { name: 'SEO' }).click()
    const metaTitle = page.getByRole('textbox', { name: 'Meta title' })
    const metaDescription = page.getByRole('textbox', { name: 'Meta description' })
    await page.getByRole('button', { name: 'Write title and description with AI' }).click()
    // Into the form, for review: the preview follows, and Undo is beside it.
    await expect(metaTitle).toHaveValue('Covers that speak: writing alt text with AI')
    await expect(metaDescription).toHaveValue(
      'How Easy CMS writes alt text for images, and why it matters to readers.',
    )
    await expect(page.getByText('Written by AI: check that they fit the page.')).toBeVisible()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(metaTitle).toHaveValue('')
    await page.getByRole('button', { name: 'Write title and description with AI' }).click()
    await expect(metaTitle).toHaveValue('Covers that speak: writing alt text with AI')
    // Something is there now: replacing it asks first.
    page.once('dialog', (dialog) => dialog.dismiss())
    await page.getByRole('button', { name: 'Write title and description with AI' }).click()
    await expect(metaTitle).toHaveValue('Covers that speak: writing alt text with AI')
    await page.getByRole('button', { name: 'Save draft' }).click()
    const id = page.url().split('/').pop()?.split('?')[0]
    await expect
      .poll(async () => {
        const doc = (await (await page.request.get(`/api/cms/posts/${id}?draft=true`)).json()) as {
          meta?: { title?: string }
        }
        return doc.meta?.title
      })
      .toBe('Covers that speak: writing alt text with AI')
  })

  test('translates a post with AI, a field at a time or all missing at once (#358)', async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the AI plugin')
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const created = (await (
      await page.request.post('/api/cms/posts?locale=th', {
        headers,
        data: {
          title: 'สวัสดีชาวโลก',
          excerpt: 'บทความแรก',
          body: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: 'อ่าน ' },
                  { type: 'text', text: 'ที่นี่', marks: [{ type: 'bold' }] },
                ],
              },
            ],
          },
        },
      })
    ).json()) as { id: number }
    await page.goto(`/admin/collections/posts/${created.id}`)
    await page
      .getByRole('group', { name: 'Content language' })
      .getByRole('button', { name: /^English/ })
      .click()

    // One field: from Thai, into the form, with Undo beside it.
    const excerpt = page.getByRole('textbox', { name: 'Excerpt' })
    const excerptField = page.locator('.field').filter({ has: excerpt })
    await excerptField.getByRole('button', { name: 'Translate from TH' }).click()
    await expect(excerpt).toHaveValue('[EN] บทความแรก')
    await expect(excerptField.getByText('Translated by AI: check it before saving.')).toBeVisible()
    await excerptField.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(excerpt).toHaveValue('')

    // All that is missing in English at once: title, excerpt and body.
    await expect(page.getByText('3 fields are not translated into EN yet.')).toBeVisible()
    await page.getByRole('button', { name: 'Translate them from TH' }).click()
    await expect(page.getByRole('status')).toContainText('3 fields translated by AI')
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      '[EN] สวัสดีชาวโลก',
    )
    await expect(excerpt).toHaveValue('[EN] บทความแรก')
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect
      .poll(async () => {
        const doc = (await (
          await page.request.get(`/api/cms/posts/${created.id}?draft=true&locale=en`)
        ).json()) as { title?: string; body?: unknown }
        return [doc.title, doc.body]
      })
      .toEqual([
        '[EN] สวัสดีชาวโลก',
        {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: '[EN] อ่าน ' },
                { type: 'text', text: 'ที่นี่', marks: [{ type: 'bold' }] },
              ],
            },
          ],
        },
      ])
  })

  test('shares a post to social channels, posting to each on its own (#312)', async ({ page }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the social plugin')
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    // Two scenarios (the mock, social-mock.ts): one posts, one is off.
    for (const [name, path] of [
      ['Make', '/ok'],
      ['n8n', '/down'],
    ])
      expect(
        (
          await page.request.post('/api/cms/admin/integrations/social-webhook/connections', {
            headers,
            data: { name, values: { url: `http://localhost:3114${path}` } },
          })
        ).status(),
      ).toBe(201)

    // Share on a post's edit page writes a social post from it.
    await page.goto('/admin/collections/posts?q=Hello from Playwright')
    await page.getByRole('link', { name: 'Hello from Playwright' }).click()
    await page.getByRole('button', { name: 'Share on social media' }).click()
    await expect(page).toHaveURL(/\/admin\/collections\/social-posts\/\d+$/)
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      'Hello from Playwright',
    )
    const pickers = page.getByRole('combobox', { name: 'Choose a channel' })
    await expect(pickers).toHaveCount(2)
    await expect(pickers.first()).toHaveValue('social-webhook:Make')

    // The text written by AI from the shared post, for review (the mock Anthropic API).
    const text = page.getByRole('textbox', { name: 'Text', exact: true })
    page.once('dialog', (dialog) => dialog.accept())
    await page
      .locator('ecms-social-count')
      .first()
      .getByRole('button', { name: 'Write with AI' })
      .click()
    await expect(text).toHaveValue(
      'Hello from Playwright: our end-to-end test has something to say.',
    )
    await expect(page.getByText('Written by AI: check it before posting.')).toBeVisible()

    // The post's cover came along; without serverURL channels couldn't fetch it: said up front.
    const panel = page.locator('ecms-social-panel')
    await expect(panel).toContainText('Set `serverURL` so channels can fetch the image')
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    // A title of its own (later tests search for the post's).
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Launch post')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(panel).not.toContainText('serverURL')

    // Post now: Make posts; n8n is tried again later, on its own.
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Post now' }).click()
    const make = panel.getByRole('listitem').filter({ hasText: 'Webhook (social) · Make' })
    const n8n = panel.getByRole('listitem').filter({ hasText: 'Webhook (social) · n8n' })
    await expect(make).toContainText('Posted')
    await expect(make.getByRole('link', { name: 'View post' })).toHaveAttribute(
      'href',
      /^https:\/\/x\.example\/status\//,
    )
    await expect(n8n).toContainText('Trying again at')
    await expect(n8n).toContainText('503')
    const sent = (await (await page.request.get('http://localhost:3114/sent')).json()) as {
      path: string
      body: { channel: string; source: unknown }
    }[]
    expect(sent.find((s) => s.path === '/ok')?.body).toMatchObject({
      channel: 'social-webhook:Make',
      source: { collection: 'posts' },
    })
  })

  test('connects a Facebook Page and a LINE OA, and posts to both (#313)', async ({ page }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the social plugin')
    // Facebook: through its login dialog (the mock, social-mock.ts), then the Page to post as.
    await page.goto('/admin/integrations?category=social')
    await page.getByRole('button', { name: 'Connect Facebook Page' }).click()
    const facebook = page.getByRole('dialog', { name: 'Facebook Page' })
    await facebook.getByRole('button', { name: 'Connect with Facebook Page' }).click()
    const choose = page.getByRole('dialog', { name: 'Choose the account to connect' })
    await choose.getByRole('button', { name: 'Easy CMS Page' }).click()
    await expect(page.getByRole('status')).toContainText('connected')
    await page.getByRole('button', { name: 'Manage Facebook Page' }).click()
    await expect(facebook.getByText('Easy CMS Page')).toBeVisible()
    await facebook.getByRole('button', { name: 'Close' }).click()

    // LINE: the channel access token, tested against the bot.
    await page.getByRole('button', { name: 'Connect LINE OA' }).click()
    const line = page.getByRole('dialog', { name: 'LINE OA' })
    await line.getByLabel('Channel access token').fill('e2e-line-token')
    await line.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('"LINE OA" connected')
    await expect(line.getByText('Easy CMS @easycms')).toBeVisible()
    await line.getByRole('button', { name: 'Close' }).click()

    // A social post to both; LINE says up front whom it reaches and the month's messages.
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const created = (await (
      await page.request.post('/api/cms/social-posts?depth=0', {
        headers: { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin },
        data: {
          title: 'Two channels',
          text: 'Out on Facebook and LINE',
          link: 'https://easycms.dev/docs/social',
          channels: [
            { connection: 'facebook-page:Facebook Page' },
            { connection: 'line-oa:LINE OA' },
          ],
        },
      })
    ).json()) as { id: number }
    await page.goto(`/admin/collections/social-posts/${created.id}`)
    const panel = page.locator('ecms-social-panel')
    await expect(panel).toContainText('Reaches about 40 followers · messages this month: 10 / 200')
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Post now' }).click()
    const fb = panel.getByRole('listitem').filter({ hasText: 'Facebook Page' })
    await expect(fb).toContainText('Posted')
    await expect(fb.getByRole('link', { name: 'View post' })).toHaveAttribute(
      'href',
      /^https:\/\/www\.facebook\.com\/101_\d+$/,
    )
    await expect(panel.getByRole('listitem').filter({ hasText: 'LINE OA' })).toContainText('Posted')
    const sent = (await (await page.request.get('http://localhost:3114/sent')).json()) as {
      path: string
      body: Record<string, unknown> & { messages?: { altText: string }[] }
    }[]
    expect(sent.find((s) => s.path.endsWith('/101/feed'))?.body).toMatchObject({
      message: 'Out on Facebook and LINE',
      link: 'https://easycms.dev/docs/social',
      access_token: 'e2e-page-token',
    })
    expect(sent.find((s) => s.path.endsWith('/broadcast'))?.body.messages?.[0].altText).toBe(
      'Two channels: Out on Facebook and LINE',
    )
  })

  test('connects X with its four keys, counts X’s way, and posts (#380)', async ({ page }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the social plugin')
    await page.goto('/admin/integrations?category=social')
    await page.getByRole('button', { name: 'Connect X', exact: true }).click()
    const card = page.getByRole('dialog', { name: 'X', exact: true })
    await card.getByLabel(/^API key/).fill('e2e-key')
    await card.getByLabel(/^API secret/).fill('e2e-key-secret')
    await card.getByLabel(/^Access token(?! secret)/).fill('e2e-token')
    await card.getByLabel(/^Access token secret/).fill('e2e-token-secret')
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('"X" connected')
    await expect(card.getByText('@easycms_e2e')).toBeVisible()
    await card.getByRole('button', { name: 'Close' }).click()

    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const created = (await (
      await page.request.post('/api/cms/social-posts?depth=0', {
        headers: { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin },
        data: {
          title: 'On X',
          text: 'Out on X 🎉',
          link: 'https://easycms.dev/docs/social',
          channels: [{ connection: 'x:X' }],
        },
      })
    ).json()) as { id: number }
    await page.goto(`/admin/collections/social-posts/${created.id}`)
    // X counts the emoji as two.
    await expect(page.locator('ecms-social-count').first()).toContainText('11 / 255 characters')
    const panel = page.locator('ecms-social-panel')
    await expect(panel).toContainText('X API: about $0.20 for a post with a link')
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Post now' }).click()
    const row = panel.getByRole('listitem').filter({ hasText: 'X · X' })
    await expect(row).toContainText('Posted')
    await expect(row.getByRole('link', { name: 'View post' })).toHaveAttribute(
      'href',
      /^https:\/\/x\.com\/easycms_e2e\/status\/\d+$/,
    )
    const sent = (await (await page.request.get('http://localhost:3114/sent')).json()) as {
      path: string
      body: { text?: string }
    }[]
    expect(sent.find((s) => s.path === '/x/2/tweets')?.body.text).toBe(
      'Out on X 🎉\n\nhttps://easycms.dev/docs/social',
    )
  })

  test('runs a collection’s actions from the page, a row and the selection (#386)', async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has post actions')
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const ids: number[] = []
    for (const title of ['Review me', 'Review me too']) {
      const created = await page.request.post('/api/cms/posts?depth=0', {
        headers,
        data: { title, status: 'draft' },
      })
      ids.push(((await created.json()) as { id: number }).id)
    }
    // Over REST: its form is checked.
    const refused = await page.request.post(`/api/cms/posts/${ids[0]}/actions/send-for-review`, {
      headers,
      data: { input: {} },
    })
    expect(refused.status()).toBe(400)

    // The page: unsaved changes are saved first, then its form.
    await page.goto(`/admin/collections/posts/${ids[0]}`)
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Review me, please')
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Send for review' }).click()
    const form = page.getByRole('dialog', { name: 'Send for review' })
    await form.getByRole('button', { name: 'Send for review' }).click()
    await expect(form.getByText('is required')).toBeVisible()
    await form.getByLabel('Reviewer’s email').fill('reviewer@e2e.test')
    // Typing in it takes the message away.
    await expect(form.getByText('is required')).toBeHidden()
    await form.getByLabel('Note').fill('Before Friday')
    await shot(page, 'actions-form')
    await form.getByRole('button', { name: 'Send for review' }).click()
    await expect(page.getByRole('status')).toHaveText('Sent to reviewer@e2e.test')
    await expect(form).toBeHidden()
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      'Review me, please',
    )
    // `when`: a draft isn't on the site yet.
    await expect(page.getByRole('button', { name: 'Actions', exact: true })).toHaveCount(0)

    // A row's menu.
    await page.goto('/admin/collections/posts?q=Review me')
    await page.getByRole('button', { name: 'More actions for Review me too' }).click()
    await page.getByRole('menuitem', { name: 'Send for review' }).click()
    await form.getByLabel('Reviewer’s email').fill('reviewer@e2e.test')
    await form.getByRole('button', { name: 'Send for review' }).click()
    await expect(page.getByRole('status')).toHaveText('Sent to reviewer@e2e.test')

    // The selection: on both at once.
    await page.getByRole('checkbox', { name: 'Select Review me, please' }).check()
    await page.getByRole('checkbox', { name: 'Select Review me too' }).check()
    await page
      .getByRole('toolbar', { name: 'Actions for selected documents' })
      .getByRole('button', { name: 'Send for review' })
      .click()
    await expect(form).toContainText('On 2 documents.')
    await shot(page, 'actions-bulk')
    await form.getByLabel('Reviewer’s email').fill('team@e2e.test')
    await form.getByRole('button', { name: 'Send for review' }).click()
    await expect(page.getByRole('status')).toHaveText('Send for review: done on 2')

    // ⌘K on the page lists it too.
    await page.goto(`/admin/collections/posts/${ids[1]}`)
    await expect(page.getByRole('button', { name: 'Send for review' })).toBeVisible()
    await page.keyboard.press('ControlOrMeta+k')
    await page.getByRole('combobox', { name: 'Search and commands' }).fill('send for')
    await expect(page.getByRole('option', { name: 'Send for review', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')

    // "Open on the site" is a right of its own, for roles to be given.
    await page.goto('/admin/roles?role=editor')
    await expect(page.getByRole('checkbox', { name: 'Posts: Open on the site' })).not.toBeChecked()
    await shot(page, 'actions-roles')
  })

  test('sends email with a provider chosen in the admin, and keeps bounces off (#404)', async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the email plugin')
    await page.goto('/admin/integrations?category=email')
    // The config's email is the default, shown among the providers.
    const code = page.getByRole('listitem').filter({ hasText: 'From the code' })
    await expect(code).toContainText('console · the default when no provider here sends')
    await expect(code).toContainText('Sends email')
    await page.getByRole('button', { name: 'Connect Resend' }).click()
    const card = page.getByRole('dialog', { name: 'Resend' })
    await card.getByLabel(/^API key/).fill('re_e2e')
    await card.getByLabel(/^Send as/).fill('Blog <blog@e2e.test>')
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toContainText('Resend')
    // A test email to the admin first, then it sends the site's email.
    await card.getByRole('button', { name: 'Send email with Resend' }).click()
    await expect(
      page.getByRole('status').filter({ hasText: 'A test email went to' }),
    ).toContainText(`${ADMIN.email}: the site now sends email with Resend`)
    await expect(card).toContainText('Sends email')
    await expect(card.getByRole('button', { name: 'Disconnect Resend' })).toBeDisabled()
    const sent = (await (await page.request.get('http://localhost:3116/sent')).json()) as {
      to: string[]
      from: string
    }[]
    expect(sent.at(-1)).toMatchObject({ to: [ADMIN.email], from: 'Blog <blog@e2e.test>' })
    // The webhook URL to give Resend, and a bounce posted to it.
    const webhook =
      (await card.locator('code').filter({ hasText: '/webhook/' }).textContent()) ?? ''
    expect(webhook).toContain('/api/cms/admin/integrations/resend/webhook/')
    await shot(page, 'email-provider')
    // From Resend: no session, so no cookie.
    const outside = await request.newContext()
    const posted = await outside.post(webhook, {
      data: {
        type: 'email.bounced',
        data: {
          email_id: 're-unknown',
          to: ['bounced@e2e.test'],
          bounce: { type: 'Permanent', message: 'No such mailbox' },
        },
      },
    })
    expect(await posted.json()).toEqual({ received: 1, recorded: 1 })
    await outside.dispose()
    await card.getByRole('button', { name: 'Close' }).click()

    // Settings → Email: what sends, and the address kept off.
    await fromMenu(page, 'Settings', 'Email', true)
    const summary = page.getByRole('region', { name: 'Settings in use' })
    await expect(summary).toContainText('Sends with')
    await expect(summary).toContainText('Resend · Resend')
    await expect(summary).toContainText('Chosen in the admin')
    await expect(summary).toContainText('from Blog <blog@e2e.test>')
    // The bounce shows on the tabs: one blocked address.
    const blockedTab = page.getByRole('tab', { name: /^Blocked addresses/ })
    await expect(blockedTab).toContainText('1')
    await blockedTab.click()
    await expect(page).toHaveURL(/tab=blocked/)
    const list = page.getByRole('tabpanel', { name: /^Blocked addresses/ })
    await expect(list).toContainText('bounced@e2e.test')
    await expect(list).toContainText('No such mailbox')
    await shot(page, 'email-suppressions')
    page.once('dialog', (dialog) => void dialog.accept())
    await list.getByRole('button', { name: 'Remove bounced@e2e.test' }).click()
    await expect(page.getByRole('status')).toHaveText('bounced@e2e.test gets email again')
    // Back to the code's, as the rest of the suite expects.
    page.once('dialog', (dialog) => void dialog.accept())
    await page.getByRole('button', { name: 'Use the code’s' }).click()
    await expect(summary).toContainText('console')
    await expect(summary).toContainText('From the code')
  })

  test('sends backups to Google Drive, set up in the admin (#395)', async ({ page }) => {
    test.skip(test.info().project.name !== 'next', 'The Next.js example has the backups plugin')
    await page.goto('/admin/integrations?category=backups')
    await page.getByRole('button', { name: 'Connect Google Drive' }).click()
    const card = page.getByRole('dialog', { name: 'Google Drive' })
    // The app's keys first, with the redirect URI to give Google.
    const keys = card.getByRole('region', { name: 'App keys' })
    await expect(keys).toContainText('/api/cms/admin/integrations/google-drive/callback')
    await keys.getByLabel(/^Client ID/).fill('e2e-client')
    await keys.getByLabel(/^Client secret/).fill('e2e-secret')
    await keys.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('App keys saved')
    await expect(keys).toContainText('Entered.')
    // What leaves the site, accepted once (asked at once: nothing is connected yet); then
    // Google's sign-in (the mock says yes at once).
    const consent = card.getByRole('group', { name: 'Before connecting' })
    await expect(consent).toContainText('sent to Google Drive')
    await consent.getByRole('button', { name: 'Accept and connect' }).click()
    await card.getByRole('button', { name: 'Connect with Google Drive' }).click()
    await expect(page.getByRole('status')).toContainText('connected')
    await page.getByRole('button', { name: 'Manage Google Drive' }).click()
    await expect(card.getByText('owner@e2e.test')).toBeVisible()
    await card.getByRole('button', { name: 'Close' }).click()

    // Settings → Backups: the drive as a place, then a backup sent there.
    await page.goto('/admin/backups')
    await page
      .getByRole('region', { name: 'Settings' })
      .getByRole('button', { name: 'Edit' })
      .click()
    const drawer = page.getByRole('dialog', { name: 'Backup settings' })
    await drawer.getByRole('checkbox', { name: 'Google Drive · Google Drive' }).check()
    await expect(drawer.getByRole('note')).toContainText('unencrypted')
    await drawer.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('status')).toHaveText('Backup settings saved')
    await expect(drawer).toBeHidden()
    await page.getByRole('button', { name: 'Back up now' }).click()
    const latest = page.getByRole('region', { name: 'Backups' }).getByRole('listitem').first()
    await expect(latest).toContainText('Google Drive · Google Drive: kept', { timeout: 20_000 })
    await expect(
      latest.getByRole('link', { name: 'Open at Google Drive · Google Drive' }),
    ).toHaveAttribute('href', /^https:\/\/drive\.e2e\.test\/file-\d+$/)
    const uploaded = (await (await page.request.get('http://localhost:3115/files')).json()) as {
      name: string
      size: number
    }[]
    expect(uploaded.at(-1)?.name).toMatch(/\.db\.gz$/)
    expect(uploaded.at(-1)?.size).toBeGreaterThan(0)
  })

  test('shows one group at a time, follows the page, and folds the panel away', async ({
    page,
  }) => {
    await page.goto('/admin/')
    const menu = page.getByRole('navigation', { name: 'Main menu' })
    const home = menu.getByRole('button', { name: 'Home', exact: true })
    const settings = menu.getByRole('button', { name: 'Settings', exact: true })
    const users = menu.getByRole('link', { name: 'Users', exact: true })
    // The dashboard is in Home.
    await expect(home).toHaveAttribute('aria-pressed', 'true')
    await expect(users).toHaveCount(0)
    // An icon shows its group in the panel, without leaving the page.
    await settings.click()
    await expect(settings).toHaveAttribute('aria-pressed', 'true')
    await expect(users).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/$/)
    // The panel follows the page to its group.
    await page.goto('/admin/collections/posts')
    await expect(menu.getByRole('button', { name: 'Content', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Folded away, remembered, and back with an icon.
    const posts = menu.getByRole('link', { name: 'Posts', exact: true })
    await menu.getByRole('button', { name: 'Collapse menu' }).click()
    await expect(posts).toBeHidden()
    await page.reload()
    await expect(posts).toBeHidden()
    await settings.click()
    await expect(users).toBeVisible()
    // Pinned: in Home.
    await page.goto('/admin/collections/users')
    await page.getByRole('button', { name: 'Pin to the menu' }).click()
    await home.click()
    await expect(menu.getByRole('heading', { name: 'Pinned' })).toBeVisible()
    await page.getByRole('button', { name: 'Unpin from the menu' }).click()
    await expect(menu.getByRole('heading', { name: 'Pinned' })).toHaveCount(0)
  })

  test('finds documents and runs commands with ⌘K, and lists the shortcuts', async ({ page }) => {
    await page.goto('/admin/')
    await expect(page.getByRole('heading', { level: 1, name: GREETING })).toBeVisible()
    await page.keyboard.press('ControlOrMeta+k')
    const search = page.getByRole('combobox', { name: 'Search and commands' })
    await expect(search).toBeFocused()
    await search.fill('Hello from')
    const option = page.getByRole('option', { name: /Hello from Playwright/ })
    await expect(option).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await option.click()
    await expect(page).toHaveURL(/\/admin\/collections\/posts\/\w+/)
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      /Hello from Playwright/,
    )
    // Opened lately: offered before typing.
    await page.keyboard.press('ControlOrMeta+k')
    await expect(page.getByRole('option', { name: /Hello from Playwright/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(search).toHaveCount(0)
    // After a collection's results: its whole list, searched for the same words (#283).
    await page.keyboard.press('ControlOrMeta+k')
    await search.fill('Hello from')
    await page.getByRole('option', { name: 'See all in Posts' }).click()
    await expect(page).toHaveURL(/\/admin\/collections\/posts\?q=Hello(%20|\+)from$/)
    await expect(page.getByRole('searchbox')).toHaveValue('Hello from')
    // Go to a place by name.
    await page.keyboard.press('ControlOrMeta+k')
    await search.fill('categ')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/admin\/collections\/categories$/)
    // ? lists the shortcuts.
    await page.locator('body').click({ position: { x: 5, y: 5 } })
    await page.keyboard.press('?')
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
    await page.keyboard.press('Escape')
  })

  test('fills SEO fields with the SEO plugin (admin modules, endpoints)', async ({ page }) => {
    await page.goto('/admin/collections/posts/new')
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Plugins work')
    await page.getByLabel('Excerpt').fill('Web Components from the SEO plugin, end to end.')
    // The SEO fields have a tab of their own (admin.layout); the others are in the first.
    await expect(page.getByRole('tab', { name: 'Content' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await page.getByRole('tab', { name: 'SEO' }).click()

    // The plugin's components: length meters with Generate buttons, and a search preview.
    const metaTitle = page.getByRole('textbox', { name: 'Meta title' })
    const generate = page.getByRole('button', { name: 'Generate', exact: true })
    await expect(generate).toHaveCount(2)
    await expect(page.getByText('0 / 60 characters')).toBeVisible()
    await generate.first().click()
    await expect(metaTitle).toHaveValue('Plugins work | Easy CMS Blog')
    await expect(page.getByText('28 / 60 characters')).toBeVisible()
    await generate.last().click()
    await expect(page.getByRole('textbox', { name: 'Meta description' })).toHaveValue(
      'Web Components from the SEO plugin, end to end.',
    )
    const preview = page.getByRole('region', { name: 'Search result preview' })
    await expect(preview).toContainText('Plugins work | Easy CMS Blog')
    await metaTitle.fill('Custom SEO title')
    await expect(preview).toContainText('Custom SEO title')
    await shot(page, '13-seo-plugin')

    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Created')
    // "Created" shows before the address becomes the new post's; reloading /new gives a blank form.
    await expect(page).toHaveURL(/\/admin\/collections\/posts\/\d+$/)
    await page.reload()
    await expect(metaTitle).toHaveValue('Custom SEO title')

    // Nuxt and Next pages use seoMeta() for their metadata.
    if (!standalone()) {
      await page.goto('/posts/plugins-work')
      await expect(page).toHaveTitle('Custom SEO title')
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
        'content',
        'Custom SEO title',
      )
      // Next.js streams metadata; let the response finish before the test closes the page.
      await page.waitForLoadState('load')
    }
  })

  test('asks for consent before Tag Manager counts anything (analytics plugin)', async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'nuxt', 'The Nuxt example has the analytics plugin')
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const settings = (data: Record<string, unknown>) =>
      page.request.patch('/api/cms/globals/analytics', { headers, data })
    // The other tests click near the bottom of pages: the banner is on only here.
    expect((await settings({ banner: true, gtm: 'GTM-E2ETEST' })).status()).toBe(200)
    try {
      // Tag Manager itself stays out of the test; what matters is that it is asked for.
      const loaded: string[] = []
      await page.route('https://www.googletagmanager.com/**', (route) => {
        loaded.push(route.request().url())
        return route.fulfill({ contentType: 'text/javascript', body: '' })
      })
      // The admin never loads it.
      const adminScripts = await page.locator('script[src*="analytics.js"]').count()
      expect(adminScripts).toBe(0)

      await page.goto('/posts/plugins-work')
      // The Nuxt module adds the script to every page.
      await expect(page.locator('script[src="/api/cms/analytics.js"]')).toHaveCount(1)
      const banner = page.locator('[data-easy-consent-banner]')
      await expect(banner.getByRole('dialog', { name: 'Cookies on this site' })).toBeVisible()
      const reject = banner.getByRole('button', { name: 'Reject all' })
      const accept = banner.getByRole('button', { name: 'Accept all' })
      await expect(reject).toBeVisible()
      await expect(accept).toBeVisible()
      // Denied before anything else, then Tag Manager.
      const layer = await page.evaluate(() =>
        (window as unknown as { dataLayer: unknown[] }).dataLayer.map((e) =>
          e && typeof e === 'object' && 'length' in e ? Array.from(e as ArrayLike<unknown>) : e,
        ),
      )
      expect(layer[0]).toEqual([
        'consent',
        'default',
        expect.objectContaining({ analytics_storage: 'denied', ad_storage: 'denied' }),
      ])
      await expect
        .poll(() => loaded)
        .toEqual(['https://www.googletagmanager.com/gtm.js?id=GTM-E2ETEST'])

      const recorded = page.waitForResponse((r) => r.url().endsWith('/api/cms/analytics/consent'))
      await reject.click()
      expect((await recorded).status()).toBe(204)
      await expect(banner).toHaveCount(0)
      const cookie = (await page.context().cookies()).find((c) => c.name === 'easy_consent')
      expect(cookie?.sameSite).toBe('Lax')

      // Remembered on the next page, and kept as a record admins can read.
      await page.goto('/')
      await expect(page.locator('script[src="/api/cms/analytics.js"]')).toHaveCount(1)
      await expect(banner).toHaveCount(0)
      const records = (await (
        await page.request.get('/api/cms/consent-records?sort=-createdAt&limit=1')
      ).json()) as { docs: { analytics: boolean; marketing: boolean }[] }
      expect(records.docs[0]).toMatchObject({ analytics: false, marketing: false })
    } finally {
      await settings({ banner: false, gtm: '' })
      await page.context().clearCookies({ name: 'easy_consent' })
    }
  })

  test('publishes a sitemap, robots.txt, hreflang and JSON-LD (SEO plugin)', async ({ page }) => {
    // A post hidden from search engines.
    await page.goto('/admin/collections/posts/new')
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Hidden page')
    await page.getByRole('tab', { name: 'SEO' }).click()
    await page.getByRole('checkbox', { name: 'Hide from search engines' }).check()
    await expect(page.getByRole('region', { name: 'Search result preview' })).toContainText(
      'Hidden from search engines',
    )
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Created')
    const hiddenId = page.url().split('/').pop()

    const origin = new URL(page.url()).origin
    const sitemap = await (await page.request.get('/sitemap.xml')).text()
    const robots = await (await page.request.get('/robots.txt')).text()
    expect(robots).toContain('Disallow: /admin/')
    expect(robots).toContain(`Sitemap: ${origin}/sitemap.xml`)

    if (standalone()) {
      // The standalone server serves both from its root; posts link to the frontend.
      expect(sitemap).toContain('<loc>http://localhost:3103/?post=')
      expect(sitemap).not.toContain(`?post=${hiddenId}<`)
      return
    }
    // Published posts in both languages, with hreflang; not the hidden one.
    expect(sitemap).toContain(`<loc>${origin}/posts/plugins-work</loc>`)
    expect(sitemap).toContain(
      `<xhtml:link rel="alternate" hreflang="en" href="${origin}/posts/plugins-work?locale=en"/>`,
    )
    expect(sitemap).not.toContain('hidden-page')

    await page.goto('/posts/plugins-work')
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
      'href',
      `${origin}/posts/plugins-work?locale=en`,
    )
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'article')
    const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents()
    expect(jsonLd.map((text) => JSON.parse(text)['@type'] ?? 'graph')).toEqual(
      expect.arrayContaining(['BlogPosting', 'graph']),
    )
    await page.goto('/posts/hidden-page')
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    await page.waitForLoadState('load')
  })

  test('opens the site to AI assistants: llms.txt, Markdown and crawler rules', async ({
    page,
  }) => {
    const get = async (path: string) => {
      const response = await page.request.get(path)
      return { status: response.status(), text: await response.text() }
    }
    // Training crawlers are kept out; AI search crawlers are not named, so they may read.
    const robots = (await get('/robots.txt')).text
    expect(robots).toMatch(/User-agent: GPTBot\n(User-agent: .+\n)*Disallow: \/\n/)
    expect(robots).not.toContain('OAI-SearchBot')
    // The IndexNow key file.
    expect(await get('/e2e-indexnow-key.txt')).toEqual({ status: 200, text: 'e2e-indexnow-key' })

    const llms = await get('/llms.txt')
    expect(llms.status).toBe(200)
    expect(llms.text).toMatch(/^# /)
    expect(llms.text).not.toContain('Hidden page')
    const full = await get('/llms-full.txt')
    expect(full.text).toContain('# Custom SEO title')
    if (standalone()) {
      // The frontend has no Markdown pages: llms.txt links to the frontend's addresses.
      expect(llms.text).toContain('](http://localhost:3103/?post=')
      return
    }
    const origin = test.info().project.use.baseURL as string
    expect(llms.text).toContain(`- [Custom SEO title](${origin}/posts/plugins-work.md)`)
    const markdown = await get('/posts/plugins-work.md')
    expect(markdown.status).toBe(200)
    expect(markdown.text).toContain('# Custom SEO title')
    expect(markdown.text).toContain(`URL: ${origin}/posts/plugins-work`)
    expect((await get('/posts/hidden-page.md')).status).toBe(404)
  })

  test('creates an API key that scripts can use (apiKeys)', async ({ page }) => {
    await fromMenu(page, 'Settings', 'API keys', true)
    await page.getByRole('link', { name: 'Create the first one' }).click()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('E2E importer')
    // Creating posts needs reading them: ticking Create ticks Read too.
    await page.getByRole('checkbox', { name: 'Posts: Create', exact: true }).check()
    await expect(page.getByRole('checkbox', { name: 'Posts: Read', exact: true })).toBeChecked()
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    const dialog = page.getByRole('dialog', { name: 'Copy your new API key' })
    const key = await dialog.getByRole('textbox', { name: 'API key' }).inputValue()
    expect(key).toMatch(/^ecms_[0-9a-f]{8}_/)
    await dialog.getByRole('button', { name: "I've copied it" }).click()
    await expect(page).toHaveURL(/\/admin\/collections\/api-keys\/\d+$/)

    // The key works over REST, only for what it lists, without cookies.
    const api = test.info().project.use.baseURL
    const headers = { authorization: `Bearer ${key}` }
    const created = await page.request.post(`${api}/api/cms/posts`, {
      headers,
      data: { title: 'Written with an API key' },
    })
    expect(created.status()).toBe(201)
    expect((await created.json()).status).toBe('draft')
    const denied = await page.request.get(`${api}/api/cms/categories`, { headers })
    expect(denied.status()).toBe(403)

    // The same key connects AI assistants to the MCP plugin: tools for what it allows.
    const mcp = await page.request.post(`${api}/api/cms/mcp`, {
      headers: { ...headers, accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    })
    expect(mcp.status()).toBe(200)
    const { result } = await mcp.json()
    expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual([
      'create_posts',
      'find_posts',
      'get_posts',
    ])

    // And the GraphQL plugin: the same access rules, for the key and for the admin's session.
    const graphql = async (query: string) => {
      const response = await page.request.post(`${api}/api/cms/graphql`, {
        headers,
        data: { query },
      })
      expect(response.status()).toBe(200)
      return response.json()
    }
    const read = await graphql(
      '{ posts(where: { title: { like: "API key" } }, draft: true) { totalDocs } }',
    )
    expect(read).toEqual({ data: { posts: { totalDocs: 1 } } })
    const written = await graphql(
      'mutation { createPost(data: { title: "Written over GraphQL" }) { title status } }',
    )
    expect(written).toEqual({
      data: { createPost: { title: 'Written over GraphQL', status: 'draft' } },
    })
    const forbidden = await graphql('{ categories { totalDocs } }')
    expect(forbidden.errors[0].extensions.code).toBe('FORBIDDEN')
    const me = await page.request.get(
      `${api}/api/cms/graphql?query=${encodeURIComponent('{ me { email } }')}`,
    )
    expect(await me.json()).toEqual({ data: { me: { email: ADMIN.email } } })
  })

  test('lists your own API keys on Account, to revoke them', async ({ page }) => {
    await openAccount(page)
    const panel = page.getByRole('region', { name: 'Your API keys' })
    await expect(panel.getByText('E2E importer')).toBeVisible()
    await panel.getByRole('button', { name: 'Revoke', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke', exact: true }).click()
    await expect(panel.getByText('You have no API keys.')).toBeVisible()
    const keys = await page.request.get('/api/cms/api-keys')
    expect((await keys.json()).totalDocs).toBe(0)
  })

  test('ends a session elsewhere from Account, after asking for the password (#170)', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const phone = await playwright.request.newContext({
      baseURL: baseURL as string,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Safari/604.1',
      extraHTTPHeaders: { origin: baseURL as string },
    })
    expect((await phone.post('/api/cms/auth/login', { data: ADMIN })).status()).toBe(200)
    // As if this browser signed in long ago: the server asks once.
    let asked = false
    await page.route('**/api/cms/auth/sessions/*', (route) => {
      if (asked) return route.continue()
      asked = true
      return route.fulfill({
        status: 403,
        json: { errors: [{ message: 'Confirm', code: 'CONFIRM_REQUIRED' }] },
      })
    })
    await openAccount(page)
    const panel = page.getByRole('region', { name: 'Where you are signed in' })
    await expect(panel).toContainText('This browser')
    const row = panel.getByRole('listitem').filter({ hasText: 'Safari on iOS' })
    await shot(page, 'account-sessions')
    await row.getByRole('button', { name: 'Sign out' }).click()
    const dialog = page.getByRole('dialog', { name: 'Confirm it’s you' })
    await dialog.getByLabel('Your password').fill('wrong-password')
    await dialog.getByRole('button', { name: 'Continue' }).click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await shot(page, 'account-confirm')
    await dialog.getByLabel('Your password').fill(ADMIN.password)
    await dialog.getByRole('button', { name: 'Continue' }).click()
    await expect(dialog).toBeHidden()
    await expect(row).toHaveCount(0)
    expect((await (await phone.get('/api/cms/auth/me')).json()).user).toBeNull()
    await phone.dispose()
  })

  test('redirects old addresses, and renamed posts (redirects plugin)', async ({ page }) => {
    // Under Settings in the menu, edited in a drawer.
    await page.goto('/admin/')
    await fromMenu(page, 'Settings', 'Redirects', true)
    // The list's button, once the list is there: the menu has a "+" with the same name.
    await page.getByRole('main').getByRole('link', { name: 'New Redirect' }).click()
    const drawer = page.getByRole('dialog', { name: 'Create Redirect' })
    await drawer.getByRole('textbox', { name: 'From', exact: true }).fill('/old-page/')
    await drawer.getByRole('textbox', { name: 'To (address)' }).fill('/posts/plugins-work')
    await drawer.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('Created')
    // Stored without the trailing slash.
    await expect(page.getByRole('row', { name: /\/old-page/ })).toBeVisible()

    if (standalone()) {
      // Frontends on another server ask the API.
      const response = await page.request.get('/api/cms/resolve-redirect?path=/old-page')
      expect(await response.json()).toEqual({ location: '/posts/plugins-work', status: 301 })
      return
    }
    await page.goto('/old-page?ref=e2e')
    await expect(page).toHaveURL(/\/posts\/plugins-work\?ref=e2e$/)

    // A published post with a new slug keeps its old address working.
    await page.goto('/admin/collections/posts/new')
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Renamed soon')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Created')
    await page.getByRole('textbox', { name: 'Slug', exact: true }).fill('renamed-now')
    await page
      .getByRole('button', { name: /^Publish/ })
      .first()
      .click()
    await expect(page.getByRole('status')).toHaveText(/Published|Saved/)
    await page.goto('/posts/renamed-soon')
    await expect(page).toHaveURL(/\/posts\/renamed-now$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Renamed soon' })).toBeVisible()
    await page.waitForLoadState('load')
  })

  test('nests pages: a tree, breadcrumbs and paths that follow a move (nested docs plugin)', async ({
    page,
  }) => {
    // Pages through the REST API, as the logged-in admin.
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const create = async (data: Record<string, unknown>) => {
      const response = await page.request.post('/api/cms/pages', {
        headers,
        data: { status: 'published', ...data },
      })
      expect(response.status()).toBe(201)
      return (await response.json()) as { id: number; path: string }
    }
    const about = await create({ title: 'About', slug: 'about' })
    const team = await create({ title: 'Team', slug: 'team', parent: about.id })
    await create({ title: 'History', slug: 'history', parent: about.id })
    await create({ title: 'Services', slug: 'services' })
    expect(team.path).toBe('/about/team')

    // The list is a tree: pages under About open below it.
    await page.goto('/admin/collections/pages')
    await expect(page.getByRole('link', { name: 'About', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Team', exact: true })).toBeHidden()
    await page.getByRole('button', { name: 'Show pages under About' }).click()
    await expect(page.getByRole('link', { name: 'Team', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'History', exact: true })).toBeVisible()
    // Searching lists the matches flat.
    await page.getByPlaceholder('Search Title').fill('Tea')
    await expect(page.getByRole('link', { name: 'About', exact: true })).toBeHidden()
    await expect(page.getByRole('link', { name: 'Team', exact: true })).toBeVisible()

    // A page shows where it sits.
    await page.goto(`/admin/collections/pages/${team.id}`)
    const trail = page.getByRole('list', { name: 'Where this page sits' })
    await expect(trail).toContainText('About')
    await expect(trail).toContainText('Team')
    await expect(page.getByRole('textbox', { name: 'Path', exact: true })).toHaveValue(
      '/about/team',
    )

    // About's parent can't be About or a page under it.
    await page.goto(`/admin/collections/pages/${about.id}`)
    await expect(page.getByText('2 pages under it')).toBeVisible()
    await page.getByLabel('Parent page').click()
    await expect(page.getByRole('option', { name: 'Services' })).toBeVisible()
    await expect(page.getByRole('option', { name: 'Team' })).toHaveCount(0)
    await expect(page.getByRole('option', { name: 'About' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // A new slug for About moves the pages under it.
    await page.getByRole('textbox', { name: 'Slug', exact: true }).fill('about-us')
    await page
      .getByRole('button', { name: /^Publish/ })
      .first()
      .click()
    await expect(page.getByRole('status')).toHaveText(/Published|Saved/)
    const moved = await page.request.get(`/api/cms/pages/${team.id}?depth=0`)
    expect(((await moved.json()) as { path: string }).path).toBe('/about-us/team')

    // Deleting a page with pages under it is refused.
    const refused = await page.request.delete(`/api/cms/pages/${about.id}`, { headers })
    expect(refused.status()).toBe(400)
    expect(await refused.text()).toContain('2 pages under it')

    // The site: the page with its breadcrumbs, the menu, and the old address redirected.
    if (standalone()) {
      const api = new URL('/api/cms', test.info().project.use.baseURL).href
      await page.goto(`http://localhost:3103/?page=/about-us/team&api=${encodeURIComponent(api)}`)
      await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible()
      await expect(
        page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'About' }),
      ).toBeVisible()
      return
    }
    await page.goto('/p/about/team')
    await expect(page).toHaveURL(/\/p\/about-us\/team$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible()
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' })
    await breadcrumb.getByRole('link', { name: 'About' }).click()
    await expect(page).toHaveURL(/\/p\/about-us$/)
    await expect(page.getByRole('heading', { level: 1, name: 'About' })).toBeVisible()
    const menu = page.getByRole('navigation', { name: 'Pages' })
    await expect(menu.getByRole('link', { name: 'History' })).toHaveAttribute(
      'href',
      '/p/about-us/history',
    )
    // BreadcrumbList JSON-LD for search results.
    const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents()
    expect(jsonLd.some((text) => text.includes('"BreadcrumbList"'))).toBe(true)
    await page.waitForLoadState('load')
  })

  test('builds a form, takes submissions on the site and exports them (form builder)', async ({
    page,
  }) => {
    // A published form through the REST API, as the logged-in admin.
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const created = await page.request.post('/api/cms/forms', {
      headers: { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin },
      data: {
        title: 'Contact',
        status: 'published',
        submitLabel: 'Send message',
        fields: [
          { blockType: 'text', name: 'name', label: 'Your name', required: true, width: 'half' },
          { blockType: 'email', name: 'email', label: 'Your email', required: true, width: 'half' },
          { blockType: 'textarea', name: 'message', label: 'Message' },
        ],
        confirmationMessage: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Thanks, we will reply soon.' }] },
          ],
        },
      },
    })
    expect(created.status()).toBe(201)
    const form = (await created.json()) as { id: number }

    // The form's side panel: no submissions yet, and the snippet for a page.
    await page.goto(`/admin/collections/forms/${form.id}`)
    const panel = page.getByRole('region', { name: 'Submissions' })
    await expect(panel).toContainText('None yet')
    await expect(panel).toContainText('<easy-form form="contact"></easy-form>')

    if (standalone()) {
      const api = new URL('/api/cms', test.info().project.use.baseURL).href
      await page.goto(`http://localhost:3103/?contact&api=${encodeURIComponent(api)}`)
    } else {
      await page.goto('/contact')
    }
    const send = page.getByRole('button', { name: 'Send message' })
    await expect(send).toBeVisible()
    await send.click()
    // The form's messages follow the page's language (the Nuxt example's default is Thai).
    await expect(
      page.getByText(/Please check the fields marked below\.|โปรดตรวจช่องที่มีเครื่องหมายด้านล่าง/),
    ).toBeVisible()
    await expect(page.getByText(/^(is required|ต้องกรอก)$/).first()).toBeVisible()
    await page.getByLabel('Your name').fill('Somchai')
    await page.getByLabel('Your email').fill('somchai@example.test')
    await page.getByLabel('Message').fill('Hello from the e2e test')
    // People take a moment: forms sent sooner than 2 seconds after loading are treated as bots.
    await page.waitForTimeout(2_100)
    await send.click()
    await expect(page.getByText('Thanks, we will reply soon.')).toBeVisible()

    // The submission in the admin, and as CSV.
    await page.goto(`/admin/collections/forms/${form.id}`)
    await expect(panel).toContainText('1 received')
    await panel.getByRole('link', { name: 'View submissions' }).click()
    await expect(page.getByRole('row', { name: /Somchai/ })).toBeVisible()
    const csv = await page.request.get('/api/cms/form/contact/submissions.csv')
    expect(await csv.text()).toContain('Somchai,somchai@example.test,Hello from the e2e test')
    // The Next.js example tells its Telegram chat: the form and who sent it, not the message.
    if (test.info().project.name === 'next')
      await expect(async () => {
        const told = (await (await page.request.get('http://localhost:3112/sent')).json()) as {
          text: string
        }[]
        const text = told.at(-1)?.text ?? ''
        expect(text).toContain('A form was sent')
        expect(text).toContain('From: somchai@example.test')
        expect(text).not.toContain('Hello from the e2e test')
      }).toPass()

    // At a glance: the dashboard panel and the overview page (admin.dashboard, admin.pages).
    await page.goto('/admin/')
    const widget = page.locator('ecms-forms-widget')
    await expect(widget.getByRole('heading', { name: 'Form submissions' })).toBeVisible()
    await expect(widget.locator('.total')).toHaveText('1 submission')
    await widget.getByRole('link', { name: /Form overview/ }).click()
    await expect(page).toHaveURL(/\/admin\/p\/forms-overview$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Form overview' })).toBeVisible()
    await expect(page).toHaveTitle(/^Form overview · /)
    const overview = page.locator('ecms-forms-overview')
    await expect(overview.getByRole('row', { name: /Contact/ })).toContainText('1')
    const month = overview.getByRole('button', { name: 'Last 30 days' })
    await month.click()
    await expect(page).toHaveURL(/\?range=30$/)
    await expect(month).toHaveAttribute('aria-pressed', 'true')
    // The range is in the address: a reload keeps it.
    await page.reload()
    await expect(month).toHaveAttribute('aria-pressed', 'true')
    // Listed in the menu under Content.
    await expect(
      page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Form overview' }),
    ).toHaveClass(/active/)
  })

  test('groups the dashboard: content tiles, drafts first, plugin panels beside them', async ({
    page,
  }) => {
    await page.goto('/admin/')
    const tiles = page.getByRole('region', { name: 'Content' })
    // Content only: users and API keys are in the menu, not here.
    await expect(tiles.getByRole('link', { name: /^Posts/ })).toBeVisible()
    await expect(tiles.getByRole('link', { name: /^Users/ })).toHaveCount(0)
    // + creates; media is created by uploading, so it has none.
    await expect(tiles.getByRole('link', { name: 'Create Post' })).toBeVisible()
    await expect(tiles.getByRole('link', { name: /^Create Media/ })).toHaveCount(0)
    // Drafts to review come before what was edited recently.
    const drafts = page.getByRole('heading', { name: 'Drafts to review' })
    const recent = page.getByRole('heading', { name: 'Recently edited' })
    const [d, r] = await Promise.all([drafts.boundingBox(), recent.boundingBox()])
    expect(d && r && d.y < r.y).toBe(true)
    // A plugin's half-width panel sits in the side column, at the top of the page.
    const panel = page.locator('.side ecms-forms-widget')
    await expect(panel).toBeVisible()
    // Both measured again together: what loads above them moves them.
    await expect(async () => {
      const [widget, top] = await Promise.all([panel.boundingBox(), drafts.boundingBox()])
      expect(Math.abs((widget?.y ?? Number.NaN) - (top?.y ?? Number.NaN))).toBeLessThan(80)
    }).toPass({ timeout: 5_000 })
    // For admins: the system, with the plugins and their versions.
    const system = page.getByRole('region', { name: 'System' })
    await expect(system).toContainText('Easy CMS')
    await expect(system).toContainText(/\d+\.\d+\.\d+/)
    await expect(system.getByText('@easy-cms/plugin-seo')).toBeVisible()
    await expect(system).toContainText('color')

    // Settings → Backups: back up now, then download it.
    await fromMenu(page, 'Settings', 'Backups')
    await expect(page.getByRole('heading', { level: 1, name: 'Backups' })).toBeVisible()
    await page.getByRole('button', { name: 'Back up now' }).click()
    const latest = page.getByRole('region', { name: 'Backups' }).getByRole('listitem').first()
    await expect(latest).toContainText('Done', { timeout: 20_000 })
    await expect(latest).toContainText(/\.db\.gz/)
    // Where it is: this server (no destination connected in the examples).
    await expect(latest).toContainText('This server: kept')
    // When and where in one line; changed in a drawer, where the config's values are defaults.
    const summary = page.getByRole('region', { name: 'Settings' })
    await expect(summary.getByRole('list', { name: 'Where they go' })).toContainText('This server')
    await shot(page, 'backups-page')
    await summary.getByRole('button', { name: 'Edit' }).click()
    const drawer = page.getByRole('dialog', { name: 'Backup settings' })
    // The examples set `backups` in the code, unlocked: their values are where the admin starts.
    await expect(drawer).toContainText('The default from the code')
    await expect(drawer).toContainText('Keeps the default from the code')
    const keep = drawer.getByRole('spinbutton', { name: 'Keep', exact: true })
    await keep.fill('5')
    await expect(drawer).toContainText('The code keeps 7')
    await shot(page, 'backups-drawer')
    await drawer.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('status')).toHaveText('Backup settings saved')
    await expect(drawer).toBeHidden()
    await expect(summary).toContainText('This server · 5')
    // And back to the code's.
    await summary.getByRole('button', { name: 'Edit' }).click()
    await drawer.getByRole('button', { name: "Use the code's" }).click()
    await expect(keep).toHaveValue('7')
    await drawer.getByRole('button', { name: 'Save settings' }).click()
    await expect(drawer).toBeHidden()
    await expect(summary).toContainText('This server · 7')
    // How to restore it: the file's own commands to copy.
    await latest.getByRole('button', { name: 'More for this backup' }).click()
    await page.getByRole('menuitem', { name: 'How to restore' }).click()
    const restore = page.getByRole('dialog', { name: /^Restore the backup of/ })
    await expect(restore).toContainText(/gunzip .+\.db\.gz/)
    await shot(page, 'backups-restore')
    await restore.getByRole('button', { name: 'Close' }).click()
    const href = await latest.getByRole('link', { name: 'Download' }).getAttribute('href')
    const file = await page.request.get(href as string)
    expect(file.status()).toBe(200)
    expect(file.headers()['content-type']).toBe('application/gzip')
    expect([...(await file.body()).subarray(0, 2)]).toEqual([0x1f, 0x8b])

    // Settings → Email: the adapter in use (console in the examples) and a test email.
    await fromMenu(page, 'Settings', 'Email', true)
    await expect(page.getByRole('heading', { level: 1, name: 'Email' })).toBeVisible()
    const emailSummary = page.getByRole('region', { name: 'Settings in use' })
    await expect(emailSummary).toContainText('console')
    // The examples print emails to the log: the admin warns that nothing is sent.
    await expect(
      page.getByText(/^Not really sent: emails are printed to the server log/),
    ).toBeVisible()
    // What the adapter tells about itself, folded away.
    await emailSummary.getByRole('button', { name: 'Details' }).click()
    await expect(emailSummary).toContainText('Adapter')
    await shot(page, 'email-page')
    // The test, in a dialog.
    await emailSummary.getByRole('button', { name: 'Send test email' }).click()
    const test = page.getByRole('dialog', { name: 'Send a test email' })
    await test.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(test.getByRole('status')).toBeVisible()
    await shot(page, 'email-test')
    await expect(
      page.getByRole('status').filter({ hasText: /^Not sent to .*: printed to the server log/ }),
    ).toBeVisible()
    await test.getByRole('button', { name: 'Close' }).click()

    // Saved emails and webhook deliveries, under Settings (email is set up in the examples).
    await fromMenu(page, 'Settings', 'Deliveries')
    await expect(page.getByRole('heading', { level: 1, name: 'Deliveries' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Failed \(\d+\)$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.getByRole('button', { name: /^Waiting/ }).click()
    await expect(page).toHaveURL(/state=pending/)
    await page.goto('/admin/')

    await tiles.getByRole('link', { name: 'Create Post' }).click()
    await expect(page).toHaveURL(/\/admin\/collections\/posts\/new$/)
  })

  test('edits small collections in a drawer, and creates related documents in place', async ({
    page,
  }) => {
    // Categories open in a panel over their list (editIn: 'drawer').
    await page.goto('/admin/collections/categories')
    // The list's button, once the list is there: the menu has a "+" with the same name.
    await page.getByRole('main').getByRole('link', { name: 'New Category' }).click()
    const drawer = page.getByRole('dialog', { name: 'Create Category' })
    await drawer.getByLabel('Name').fill('Recipes')
    // A field type from a package (@easy-cms/fields): a color from the suggested ones.
    await drawer.getByRole('button', { name: '#e8a33d' }).click()
    await expect(drawer.getByRole('textbox', { name: 'Color: Color code' })).toHaveValue('#e8a33d')
    await drawer.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('Created')
    await expect(page).toHaveURL(/edit=\d+/)
    const row = page.getByRole('row', { name: /Recipes/ })
    await expect(row).toBeVisible()
    // Shown in the list as a swatch with its code.
    await expect(row.locator('ecms-color-cell code')).toHaveText('#e8a33d')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).not.toHaveURL(/edit=/)

    // From a post: create the category it should belong to without leaving the page.
    await page.goto('/admin/collections/posts/new')
    await page.getByRole('button', { name: 'Create Category' }).click()
    const inline = page.getByRole('dialog', { name: 'Create Category' })
    await inline.getByLabel('Name').fill('Travel')
    await inline.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Travel' })).toBeVisible()
  })

  test("lists a category's posts on its page, and all of them on the list (join, ADR-0082)", async ({
    page,
  }) => {
    // The standalone app's categories have a `join` of their posts.
    test.skip(!standalone(), 'the join is in the standalone example')
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const category = (await (
      await page.request.post('/api/cms/categories?depth=0', { headers, data: { name: 'Joined' } })
    ).json()) as { id: number }
    const posts: number[] = []
    for (let n = 1; n <= 6; n++) {
      const created = await page.request.post('/api/cms/posts?depth=0', {
        headers,
        data: { title: `Joined post ${n}`, category: category.id },
      })
      posts.push(((await created.json()) as { id: number }).id)
    }

    // On the category's page: the newest five, each a link to the post.
    await page.goto(`/admin/collections/categories?edit=${category.id}`)
    const list = page.getByRole('dialog').getByRole('group', { name: 'Posts' })
    await expect(list.getByRole('listitem')).toHaveCount(5)
    await expect(list.getByRole('listitem').first()).toContainText('Joined post 6')
    await expect(list.getByRole('link', { name: 'Joined post 1' })).toHaveCount(0)
    // Posts have drafts: created on their own page, not from here.
    await expect(list.getByRole('button', { name: 'Create Post' })).toHaveCount(0)

    // "See all": the posts list, filtered to this category.
    await list.getByRole('link', { name: 'See all (6)' }).click()
    await expect(page).toHaveURL(/\/admin\/collections\/posts\?/)
    await expect(page.getByRole('list', { name: 'Filters' }).getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('row', { name: /Joined post/ })).toHaveCount(6)

    for (const id of posts) await page.request.delete(`/api/cms/posts/${id}`, { headers })
    await page.request.delete(`/api/cms/categories/${category.id}`, { headers })
  })

  test('invites a user by email and resets forgotten passwords (password links)', async ({
    page,
    browser,
  }) => {
    // Nuxt and Next.js run as production builds without serverURL: links could point anywhere,
    // so the admin doesn't offer them. The standalone server has its URL.
    const links = standalone()
    await page.goto('/admin/collections/users/new')
    await page.getByLabel('Email').fill('invitee@e2e.test')
    await page.getByLabel('Role').selectOption('editor')
    if (!links) {
      await expect(page.getByText('Leave it empty to email an invitation instead.')).toBeHidden()
      return
    }
    await expect(page.getByText('Leave it empty to email an invitation instead.')).toBeVisible()
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Created. Invitation sent to invitee@e2e.test')).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/collections\/users\/\d+$/)
    const id = page.url().split('/').pop() as string
    await expect(
      page.getByRole('button', { name: 'Email a link to set the password' }),
    ).toBeVisible()

    // The invitation's link, as the email has it: a user without a password has no fingerprint.
    const token = passwordToken(id, 'invite')
    const guest = await browser.newContext()
    const tab = await guest.newPage()
    await english(tab)
    await tab.goto(`/admin/reset-password?token=${encodeURIComponent(token)}`)
    await expect(tab.getByRole('heading', { name: 'Set your password' })).toBeVisible()
    await expect(tab.getByText('Choose a password for invitee@e2e.test')).toBeVisible()
    await tab.getByLabel('New password').fill('invitee-password-1')
    await tab.getByLabel('Repeat the password').fill('invitee-password-1')
    await tab.getByRole('button', { name: 'Set the password and start' }).click()
    await expect(tab.getByRole('heading', { level: 1, name: GREETING })).toBeVisible()
    // The link worked once.
    await tab.goto(`/admin/reset-password?token=${encodeURIComponent(token)}`)
    await expect(tab.getByText('This link has expired or was already used.')).toBeVisible()
    await guest.close()

    // "Forgot your password?" on the login page answers the same for any email.
    const visitor = await browser.newContext()
    const login = await visitor.newPage()
    await english(login)
    await login.goto('/admin/login')
    await login.getByRole('link', { name: 'Forgot your password?' }).click()
    await expect(login.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
    await login.getByLabel('Email').fill('someone@e2e.test')
    await login.getByRole('button', { name: 'Send the link' }).click()
    await expect(login.getByText(/If an account has the email someone@e2e\.test/)).toBeVisible()
    await visitor.close()

    // Settings → Email lists the invitation: who, what kind, sent; never the link in it.
    await page.goto('/admin/email')
    const emails = page.getByRole('tabpanel', { name: /^Emails sent/ })
    await emails.getByRole('combobox', { name: 'Kind' }).selectOption('invite')
    const row = emails.getByRole('row').filter({ hasText: 'invitee@e2e.test' }).first()
    await expect(row).toContainText('Invitation')
    await expect(row).toContainText('Sent')
    await expect(emails).not.toContainText('reset-password?token=')
  })

  test('gives roles permissions without code in Settings → Roles (auth.rbac)', async ({ page }) => {
    await fromMenu(page, 'Settings', 'Roles')
    await expect(page.getByRole('heading', { level: 1, name: 'Roles' })).toBeVisible()
    const list = page.getByRole('list', { name: 'Roles' })
    await expect(list.getByRole('button', { name: /Admin/ })).toBeVisible()
    await expect(list.getByRole('button', { name: /Editor/ })).toBeVisible()
    // Editors start with everything they could do before roles.
    await expect(page.getByRole('checkbox', { name: 'Posts: Publish', exact: true })).toBeChecked()

    // A new role from the editor's permissions.
    await page.getByRole('button', { name: 'New role' }).click()
    const dialog = page.getByRole('dialog', { name: 'New role' })
    await dialog.getByLabel('Name').fill('Reviewer')
    await dialog.getByLabel('Key').fill('reviewer')
    await dialog.getByLabel('Start from').selectOption('editor')
    await dialog.getByRole('button', { name: 'Create role' }).click()
    await expect(page.getByRole('status')).toHaveText('Role created')
    await expect(list.getByRole('button', { name: /Reviewer/ })).toHaveAttribute(
      'aria-current',
      'true',
    )

    // Unticking Read unticks the rest; ticking Delete ticks Read again.
    await page.getByRole('checkbox', { name: 'Posts: Read', exact: true }).uncheck()
    await expect(
      page.getByRole('checkbox', { name: 'Posts: Publish', exact: true }),
    ).not.toBeChecked()
    await page.getByRole('checkbox', { name: 'Posts: Update', exact: true }).check()
    await expect(page.getByRole('checkbox', { name: 'Posts: Read', exact: true })).toBeChecked()
    await page.getByRole('checkbox', { name: 'System status on the dashboard' }).check()
    // Updating only their own posts; tags hidden; the title must stay editable (required).
    const ownUpdate = page.getByRole('button', {
      name: 'Posts: Update own documents only',
      exact: true,
    })
    await ownUpdate.click()
    await expect(ownUpdate).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Fields of Posts' }).click()
    await page.getByRole('radiogroup', { name: 'Tags' }).getByText('Hidden').click()
    const titleHidden = page.getByRole('radiogroup', { name: 'Title' }).getByLabel('Hidden')
    await expect(titleHidden).toBeEnabled()
    await page.getByRole('checkbox', { name: 'Posts: Create', exact: true }).check()
    await expect(titleHidden).toBeDisabled()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('Role saved')

    await page.reload()
    await expect(page.getByRole('checkbox', { name: 'Posts: Update', exact: true })).toBeChecked()
    await expect(
      page.getByRole('checkbox', { name: 'Posts: Delete', exact: true }),
    ).not.toBeChecked()
    await expect(
      page.getByRole('checkbox', { name: 'System status on the dashboard' }),
    ).toBeChecked()
    await expect(
      page.getByRole('button', { name: 'Posts: Update own documents only', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Fields of Posts' }).click()
    await expect(page.getByRole('radiogroup', { name: 'Tags' }).getByLabel('Hidden')).toBeChecked()
    await page.getByRole('button', { name: 'History' }).click()
    await expect(page.getByRole('listitem').filter({ hasText: ADMIN.email })).toHaveCount(2)

    // Users can be given it.
    await page.goto('/admin/collections/users/new')
    await expect(page.getByLabel('Role').locator('option', { hasText: 'Reviewer' })).toHaveCount(1)

    // Roles from the config can't be deleted; others can.
    await page.goto('/admin/roles?role=editor')
    await expect(page.getByRole('button', { name: 'Delete role' })).toBeDisabled()
    await page.goto('/admin/roles?role=reviewer')
    await page.getByRole('button', { name: 'Delete role' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete role' }).click()
    await expect(page.getByRole('status')).toHaveText('Role deleted')
    await expect(list.getByRole('button', { name: /Reviewer/ })).toHaveCount(0)
  })

  test('gives the documents of a deleted user to someone else (auth.rbac)', async ({ page }) => {
    await page.goto('/admin/')
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as {
      csrfToken: string
      user: { id: number }
    }
    const headers = { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin }
    const leaver = (await (
      await page.request.post('/api/cms/users', {
        headers,
        data: { email: 'leaver@e2e.test', password: 'leaver-password-1', role: 'editor' },
      })
    ).json()) as { id: number }
    const post = (await (
      await page.request.post('/api/cms/posts?depth=0', {
        headers,
        data: { title: 'Left behind', author: leaver.id },
      })
    ).json()) as { id: number; createdBy: number }
    // Who created it is recorded: the admin.
    expect(post.createdBy).toBe(me.user.id)

    // Mine: what the admin owns (by author, the posts' owner field), so not this one.
    await page.goto('/admin/collections/posts')
    await page.getByRole('button', { name: 'Mine' }).click()
    await expect(page.getByRole('link', { name: 'Left behind' })).toHaveCount(0)

    await page.goto(`/admin/collections/users/${leaver.id}`)
    await page.getByRole('button', { name: 'Delete' }).click()
    const dialog = page.getByRole('dialog', { name: 'What happens to their documents?' })
    await expect(dialog).toContainText('This user owns: Posts 1.')
    await dialog.getByLabel('Give them to').selectOption(String(me.user.id))
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await expect(page).toHaveURL(/\/admin\/collections\/users$/)
    const moved = (await (
      await page.request.get(`/api/cms/posts/${post.id}?depth=0&draft=true`)
    ).json()) as { author: number }
    expect(moved.author).toBe(me.user.id)
  })

  test('keeps an audit log of changes, sign-ins and admin actions (audit)', async ({ page }) => {
    await fromMenu(page, 'Settings', 'Audit log')
    await expect(page.getByRole('heading', { level: 1, name: 'Audit log' })).toBeVisible()
    const list = page.getByRole('region', { name: 'Audit log' })
    // The user deleted in the test before, and who did it.
    await page.getByLabel('Action').selectOption('delete')
    const deleted = list.getByRole('listitem').filter({ hasText: 'leaver@e2e.test' })
    // The list reloads with the filter: the user's creation goes, the deletion stays.
    await expect(deleted).toHaveCount(1)
    await expect(deleted).toContainText('Deleted')
    await expect(deleted).toContainText(ADMIN.email)

    // A change, field by field.
    await page.getByLabel('Action').selectOption('update')
    await page.getByLabel('Where').selectOption('posts')
    await list.getByRole('listitem').first().getByRole('button').click()
    await expect(list.getByRole('columnheader', { name: 'Before' })).toBeVisible()

    // Sign-ins are logged too.
    await page.getByLabel('Where').selectOption('')
    await page.getByLabel('Action').selectOption('login')
    await expect(list.getByRole('listitem').filter({ hasText: 'Signed in' }).first()).toBeVisible()

    await page.getByRole('button', { name: 'Check integrity' }).click()
    await expect(page.getByRole('status')).toContainText('entries check out')

    // On a post's page: its activity.
    await page.goto('/admin/collections/posts')
    await page.getByRole('row').nth(1).getByRole('link').first().click()
    await expect(page.getByRole('region', { name: 'Activity' })).toContainText('Created')
  })

  test('goes back from a document to the list as it was left', async ({ page }) => {
    await page.goto('/admin/collections/posts?sort=title')
    await page.locator('tbody').getByRole('link').first().click()
    await expect(page).toHaveURL(/\/admin\/collections\/posts\/\d+$/)
    await page.locator('a.back').click()
    await expect(page).toHaveURL(/\/admin\/collections\/posts\?sort=title$/)
  })

  test('shows skeletons while slow pages load, then the content (#146)', async ({ page }) => {
    // A collection's first page: skeleton rows with a "Loading…" status, then the posts.
    const list = await hold(page, /\/api\/cms\/posts\?/)
    await page.goto('/admin/collections/posts')
    const table = page.locator('.table-wrap')
    await expect(table.locator('.skeleton-row').first()).toBeVisible()
    await expect(table).toHaveAttribute('aria-busy', 'true')
    await expect(table.getByText('Loading…')).toBeAttached()
    list.release()
    await expect(table.locator('.skeleton-row')).toHaveCount(0)
    const first = table.locator('tbody').getByRole('link').first()
    await expect(first).toBeVisible()

    // A document: a form skeleton, then the form.
    const href = String(await first.getAttribute('href'))
    const doc = await hold(page, /\/api\/cms\/posts\/\d+/)
    await page.goto(href)
    await expect(page.locator('.form-skeleton')).toBeVisible()
    doc.release()
    await expect(page.locator('.form-skeleton')).toHaveCount(0)
    await expect(page.locator('form.editor')).toBeVisible()
  })

  test('creates an editor account', async ({ page }) => {
    await page.goto('/admin/collections/users/new')
    await page.getByLabel('Email').fill(EDITOR.email)
    await page.getByLabel('Name').fill('Eddie Editor')
    await page.getByLabel('Role').selectOption('editor')
    await page.getByLabel('Password').fill(EDITOR.password)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toHaveText('Created')
  })
})

test.describe('logged in as editor', () => {
  test.beforeEach(async ({ page }) => {
    await english(page)
    await login(page, EDITOR)
  })

  test('hides actions the editor may not take (FR-ACL-06)', async ({ page }) => {
    await page.goto('/admin/collections/users')
    await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'New User' })).toHaveCount(0)

    await page.getByRole('link', { name: ADMIN.email }).click()
    await expect(page.getByText('You can view but not change this document.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0)

    // The system and its problems are for admins.
    await page.goto('/admin/')
    await expect(page.getByRole('heading', { name: 'Drafts to review' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'System' })).toHaveCount(0)
    expect((await page.request.get('/api/cms/admin/status')).status()).toBe(403)
    await expect(
      page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Deliveries' }),
    ).toHaveCount(0)
    expect((await page.request.get('/api/cms/admin/deliveries?kind=email')).status()).toBe(403)
    expect((await page.request.get('/api/cms/admin/email')).status()).toBe(403)
    expect((await page.request.get('/api/cms/admin/backups')).status()).toBe(403)
    await expect(
      page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Roles' }),
    ).toHaveCount(0)
    expect((await page.request.get('/api/cms/admin/roles')).status()).toBe(403)
    expect((await page.request.get('/api/cms/admin/audit')).status()).toBe(403)
  })

  test('changes their own password (FR-ADM-13)', async ({ page }) => {
    await openAccount(page)
    await page.getByLabel('Change password').fill('a-brand-new-password')
    // Not without the current one.
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText('is required to change your password or email')).toBeVisible()
    await page.getByLabel('Current password').fill(EDITOR.password)
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('status')).toHaveText('Password changed')
    // Still logged in with the new cookie.
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Account', exact: true })).toBeVisible()
    await logOut(page)
    await login(page, { email: EDITOR.email, password: 'a-brand-new-password' })
  })
})

test.describe('single sign-on', () => {
  // Nuxt and Next.js run from the examples' migrations, made without a provider; standalone has
  // one (OIDC).
  test.skip(() => test.info().project.name !== 'standalone', 'no provider in this app')
  test.beforeEach(async ({ page }) => {
    await english(page)
  })

  test('signs an existing user in with the provider once they linked it', async ({ page }) => {
    const ssoAs = async (email: string) => {
      await page.getByRole('link', { name: 'Sign in with SSO' }).click()
      // The provider's own page: who signs in.
      await page.getByLabel('Email').fill(email)
      await page.getByRole('button', { name: 'Continue' }).click()
    }
    // Staff link the provider from their account first: an email alone doesn't open it.
    await page.goto('/admin/collections/posts')
    await expect(page).toHaveURL(/\/admin\/login/)
    await ssoAs(EDITOR.email)
    await expect(page.getByRole('alert')).toContainText('You already have an account here')

    await login(page, { email: EDITOR.email, password: 'a-brand-new-password' })
    await openAccount(page)
    const accounts = page.getByRole('region', { name: 'Sign-in accounts' })
    await accounts.getByRole('button', { name: 'Link SSO' }).click()
    await page.getByLabel('Email').fill(EDITOR.email)
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('status')).toContainText('Account linked')
    await expect(accounts.getByRole('listitem')).toContainText(['SSO'])
    await expect(accounts).toContainText(EDITOR.email)

    // Now the provider signs them in, back where they were going.
    await logOut(page)
    await page.goto('/admin/collections/posts')
    await ssoAs(EDITOR.email)
    await expect(page).toHaveURL(/\/admin\/collections\/posts$/)
    await expect(page.getByRole('heading', { name: 'Posts' })).toBeVisible()
  })

  test('says when there is no account for the email', async ({ page }) => {
    await page.goto('/admin/login')
    await page.getByRole('link', { name: 'Sign in with SSO' }).click()
    await page.getByLabel('Email').fill('stranger@elsewhere.test')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('alert')).toHaveText(
      'There is no account for that email here. Ask an admin to add you.',
    )
  })

  test('turns a provider on in the admin after a test sign-in (ADR-0066)', async ({ page }) => {
    await login(page, ADMIN)
    await page.goto('/admin/integrations?category=sign-in')
    // The config's provider is shown, on.
    const code = page.getByRole('listitem').filter({ hasText: 'From the code (auth.providers)' })
    await expect(code).toContainText('Signs people in')
    await page.getByRole('button', { name: 'Connect OpenID Connect' }).click()
    const card = page.getByRole('dialog', { name: 'OpenID Connect' })
    await card.getByLabel(/^Name/).fill('Okta')
    await card.getByLabel(/^Button text/).fill('Okta')
    await card.getByLabel(/^Id/).fill('okta')
    await card.getByLabel(/^Issuer/).fill('http://localhost:3110')
    await card.getByLabel(/^Client ID/).fill('easy-cms-test')
    await card.getByLabel(/^Client secret/).fill('test-secret')
    await card.getByRole('button', { name: 'Save' }).click()
    await expect(card).toContainText('Not tested yet')
    const origin = new URL(page.url()).origin
    await expect(card).toContainText(`${origin}/api/cms/auth/okta/callback`)
    await expect(card.getByRole('button', { name: 'Use Okta for sign-in' })).toBeDisabled()

    // The test: at the provider and back, with the email it gave. Nobody signs in by it.
    await card.getByRole('button', { name: 'Test signing in with Okta' }).click()
    await page.getByLabel('Email').fill('someone@okta.test')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('status')).toContainText('the provider said someone@okta.test')
    const back = page.getByRole('dialog', { name: 'OpenID Connect' })
    await expect(back).toContainText('Tested with someone@okta.test')
    await shot(page, 'sign-in-integrations')
    await back.getByRole('button', { name: 'Use Okta for sign-in' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'now signs people in' })).toBeVisible()
    await expect(back).toContainText('Signs people in')
    await expect(back.getByRole('button', { name: 'Disconnect Okta' })).toBeDisabled()
    await back.getByRole('button', { name: 'Close' }).click()

    // The login page has its button.
    await logOut(page)
    await expect(page.getByRole('link', { name: 'Sign in with Okta' })).toBeVisible()

    // Turned off again: the button goes.
    await login(page, ADMIN)
    await page.goto('/admin/integrations?category=sign-in&open=oidc-sign-in')
    page.once('dialog', (dialog) => void dialog.accept())
    await page
      .getByRole('dialog', { name: 'OpenID Connect' })
      .getByRole('button', { name: 'Turn off signing in with Okta' })
      .click()
    await expect(page.getByRole('status').filter({ hasText: 'is off' })).toBeVisible()
    await page
      .getByRole('dialog', { name: 'OpenID Connect' })
      .getByRole('button', { name: 'Close' })
      .click()
    await logOut(page)
    await expect(page.getByRole('link', { name: 'Sign in with SSO' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Sign in with Okta' })).toHaveCount(0)
  })

  test('shows admins the callback URL to give the provider', async ({ page }) => {
    await login(page, ADMIN)
    await fromMenu(page, 'Settings', 'Single sign-on')
    const origin = new URL(page.url()).origin
    await expect(page.getByRole('region', { name: /SSO/ })).toContainText(
      `${origin}/api/cms/auth/sso/callback`,
    )
  })

  test('lets admins choose who signs in, over the config (#409)', async ({ page }) => {
    await login(page, ADMIN)
    await fromMenu(page, 'Settings', 'Single sign-on')
    const who = page.getByRole('region', { name: 'Who can sign in' })
    const newPeople = who.getByRole('group', { name: /New people/ })
    await expect(newPeople).toContainText('From the code')

    // Here every role was given everything, other accounts included: none is offered.
    await newPeople.getByLabel(/get an account the first time they sign in/).check()
    await expect(newPeople.getByRole('alert')).toContainText('Every role can change other accounts')
    await expect(newPeople.getByRole('button', { name: 'Save' })).toBeDisabled()
    // A role that only writes posts.
    const me = (await (await page.request.get('/api/cms/auth/me')).json()) as { csrfToken: string }
    const made = await page.request.post('/api/cms/admin/roles', {
      headers: { 'x-csrf-token': me.csrfToken, origin: new URL(page.url()).origin },
      data: {
        key: 'writer',
        name: 'Writer',
        permissions: { collections: { posts: ['read', 'create', 'update'] } },
      },
    })
    expect(made.status()).toBe(201)
    await page.reload()

    // Anyone can get a gmail.com address: refused.
    await newPeople.getByLabel(/get an account the first time they sign in/).check()
    await newPeople.getByLabel('Email domains').fill('gmail.com')
    await newPeople.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status')).toContainText('anyone can get an address at gmail.com')

    await newPeople.getByLabel('Email domains').fill('newcomers.test')
    await newPeople.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
    await expect(newPeople).toContainText('Changed here')
    await shot(page, 'sso-who')

    // Someone from that domain gets an account the first time they sign in.
    await logOut(page)
    await page.getByRole('link', { name: 'Sign in with SSO' }).click()
    await page.getByLabel('Email').fill('first@newcomers.test')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page).toHaveURL(/\/admin\/?$/)

    // Back to the config's: nobody signs themselves up.
    await logOut(page)
    await login(page, ADMIN)
    await fromMenu(page, 'Settings', 'Single sign-on')
    await newPeople.getByRole('button', { name: 'Use the code’s value' }).click()
    await expect(newPeople).toContainText('From the code')
    await logOut(page)
    await page.getByRole('link', { name: 'Sign in with SSO' }).click()
    await page.getByLabel('Email').fill('second@newcomers.test')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('alert')).toContainText('There is no account for that email here')
  })

  test('gives roles from groups at the provider (#164)', async ({ page }) => {
    await login(page, ADMIN)
    await fromMenu(page, 'Settings', 'Single sign-on')
    const roles = page.getByRole('group', { name: /Roles from groups at SSO/ })
    await expect(roles).toContainText('From the code')
    await roles.getByLabel(/give their role, each time they sign in/).check()
    await roles.getByLabel('Group', { exact: true }).fill('newsroom')
    await roles.getByLabel('Note (optional)').fill('The newsroom')
    await roles.getByLabel('Role', { exact: true }).selectOption('editor')
    await shot(page, 'sso-roles')
    // The editor linked SSO before: the admin is told.
    page.once('dialog', (dialog) => {
      expect(dialog.message()).toContain('linked to SSO')
      void dialog.accept()
    })
    await roles.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
    await expect(roles).toContainText('Changed here')

    // The editor's role is locked on their page.
    const found = (await (
      await page.request.get(`/api/cms/users?where[email][equals]=${EDITOR.email}`)
    ).json()) as { docs: { id: number }[] }
    await page.goto(`/admin/collections/users/${found.docs[0]?.id}`)
    await expect(page.getByText('Comes from their groups at SSO')).toBeVisible()
    await shot(page, 'user-role-from-groups')

    const signIn = async (groups: string) => {
      await page.getByRole('link', { name: 'Sign in with SSO' }).click()
      await page.getByLabel('Email').fill(EDITOR.email)
      await page.getByLabel('Groups').fill(groups)
      await page.getByRole('button', { name: 'Continue' }).click()
    }
    await logOut(page)
    await signIn('other')
    await expect(page.getByRole('alert')).toContainText('None of your groups gives access here')
    await signIn('')
    await expect(page.getByRole('alert')).toContainText('didn’t say which groups you are in')
    await signIn('other,newsroom')
    await expect(page).toHaveURL(/\/admin\/?$/)

    await logOut(page)
    await login(page, ADMIN)
    await fromMenu(page, 'Settings', 'Single sign-on')
    await roles.getByRole('button', { name: 'Use the code’s value' }).click()
    await expect(roles).toContainText('From the code')
  })

  test('says who loses their password before turning passwords off (#409)', async ({ page }) => {
    await login(page, ADMIN)
    await fromMenu(page, 'Settings', 'Single sign-on')
    const passwords = page
      .getByRole('region', { name: 'Who can sign in' })
      .getByRole('group', { name: /Passwords/ })
    await passwords.getByLabel(/Only admins/).check()
    let asked = ''
    page.once('dialog', (dialog) => {
      asked = dialog.message()
      void dialog.dismiss()
    })
    await passwords.getByRole('button', { name: 'Save' }).click()
    await expect.poll(() => asked).toMatch(/account\(s\) will no longer sign in with a password/)
    // Not saved: still the config's.
    await expect(passwords).toContainText('From the code')
  })
})

test.describe('authenticator app (#165)', () => {
  test.beforeEach(({ page }) => english(page))
  const signIn = async (page: Page, user: { email: string; password: string }) => {
    await page.goto('/admin/login')
    await page.getByLabel('Email').fill(user.email)
    await page.getByLabel('Password').fill(user.password)
    await page.getByRole('button', { name: 'Log in' }).click()
  }
  const key = async (page: Page) =>
    (await page.locator('code').first().textContent())?.replace(/\s/g, '') ?? ''
  // The password the editor chose in the test above.
  const STAFF = { email: EDITOR.email, password: 'a-brand-new-password' }
  let recovery: string[] = []

  test('is turned on in Account, then asked for at login', async ({ page }) => {
    await login(page, STAFF)
    await openAccount(page)
    const panel = page.getByRole('region', { name: 'Authenticator app' })
    await expect(panel).toContainText('Off')
    await panel.getByRole('button', { name: 'Set up' }).click()
    await panel.getByLabel('Your password').fill(STAFF.password)
    await panel.getByRole('button', { name: 'Continue' }).click()
    await expect(panel.getByRole('img', { name: /QR code/ })).toBeVisible()
    await shot(page, 'totp-account-setup')
    const secret = await key(page)
    await panel.getByLabel(/6-digit code/).fill(appCode(secret))
    await panel.getByRole('button', { name: 'Turn on' }).click()
    const codes = page.getByRole('region', { name: 'Save your recovery codes' })
    await expect(codes.getByRole('listitem')).toHaveCount(10)
    recovery = await codes.getByRole('listitem').allTextContents()
    await codes.getByRole('button', { name: 'I saved them' }).click()
    await expect(panel).toContainText('10 recovery codes left')
    await shot(page, 'totp-account-on')

    await logOut(page)
    await signIn(page, STAFF)
    await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible()
    await expect(page.getByLabel('Code')).toBeFocused()
    await shot(page, 'totp-login')
    await page.getByLabel('Code').fill('000000')
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page.getByRole('alert')).toContainText('That code is not right')
    // The code that turned it on is used up; the next one is accepted early.
    await page.getByLabel('Code').fill(appCode(secret, 1))
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page.getByRole('heading', { level: 1, name: GREETING })).toBeVisible()
  })

  test('takes a recovery code, and an admin resets it', async ({ page }) => {
    await signIn(page, STAFF)
    await page.getByRole('button', { name: /Use a recovery code/ }).click()
    await page.getByLabel('Recovery code').fill(recovery[0] ?? '')
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page.getByRole('heading', { level: 1, name: GREETING })).toBeVisible()
    await logOut(page)

    await login(page, ADMIN)
    const found = (await (
      await page.request.get(`/api/cms/users?where[email][equals]=${STAFF.email}`)
    ).json()) as { docs: { id: number }[] }
    await page.goto(`/admin/collections/users/${found.docs[0]?.id}`)
    const panel = page.getByRole('region', { name: 'Authenticator app' })
    await expect(panel).toContainText('9 recovery codes left')
    await shot(page, 'totp-user')
    await panel.getByRole('button', { name: 'Reset' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Reset' }).click()
    await expect(panel).toContainText('Off')
    await logOut(page)
    await login(page, STAFF)
  })

  test('a role can require it: set up at the next login', async ({ page }) => {
    await login(page, ADMIN)
    await fromMenu(page, 'Settings', standalone() ? 'Single sign-on' : 'Sign-in')
    const rule = page.getByRole('group', { name: /Authenticator app/ })
    await rule.getByRole('checkbox', { name: 'editor' }).check()
    page.once('dialog', (dialog) => {
      expect(dialog.message()).toContain('set up an app')
      void dialog.accept()
    })
    await rule.getByRole('button', { name: 'Save' }).click()
    await expect(rule).toContainText('Changed here')
    await shot(page, 'totp-rule')
    await logOut(page)

    await signIn(page, STAFF)
    await expect(page.getByRole('heading', { name: 'Set up an authenticator app' })).toBeVisible()
    await shot(page, 'totp-login-setup')
    await page.getByLabel(/6-digit code/).fill(appCode(await key(page)))
    await page.getByRole('button', { name: 'Turn on' }).click()
    await expect(page.getByRole('listitem')).toHaveCount(10)
    await shot(page, 'totp-recovery-codes')
    await page.getByRole('button', { name: 'I saved them' }).click()
    await expect(page.getByRole('heading', { level: 1, name: GREETING })).toBeVisible()
    await logOut(page)

    // Back to as it was, for what runs after.
    await login(page, ADMIN)
    await fromMenu(page, 'Settings', standalone() ? 'Single sign-on' : 'Sign-in')
    await rule.getByRole('button', { name: 'Use the code’s value' }).click()
    await expect(rule).toContainText('From the code')
  })
})
