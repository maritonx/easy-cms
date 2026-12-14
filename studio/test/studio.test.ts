import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { run } from 'create-easy-cms'
import { decodeStudioLink } from 'create-easy-cms/studio-link'
import { type Browser, chromium, type Frame, type Page } from 'playwright-core'
import { build, type PreviewServer, preview } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SAMPLES } from '../src/templates/samples.ts'

// Studio, built here (CI runs tests without the build task), in headless Chrome: the editor frames
// the sandbox, which runs the CMS on the in-memory database and frames the admin (ADR-0074).

let server: PreviewServer
let browser: Browser
let base = ''
/** Where the site is built and served from: a test may change it, as a deploy would. */
const outDir = join(resolve(import.meta.dirname, '..'), 'test/.tmp/studio')

beforeAll(async () => {
  const root = resolve(import.meta.dirname, '..')
  await build({ root, logLevel: 'error', build: { outDir, emptyOutDir: true } })
  server = await preview({ root, build: { outDir }, preview: { port: 0 } })
  base = server.resolvedUrls?.local[0]?.replace(/\/$/, '') ?? ''
  browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())
})

afterAll(async () => {
  await browser?.close()
  await new Promise<void>((done) => server?.httpServer.close(() => done()))
})

/** The page's globals this test uses (its types have no DOM). */
interface Studio {
  studio: {
    getCode(): string
    setCode(code: string): void
    shareLink(): Promise<string>
    createCommand(): Promise<string>
  }
}

const admin = (page: Page): Frame | undefined =>
  page.frames().find((frame) => new URL(frame.url()).pathname.startsWith('/admin'))
async function adminFrame(page: Page): Promise<Frame> {
  await expect.poll(() => admin(page), { timeout: 60_000 }).toBeDefined()
  return admin(page) as Frame
}
const status = (page: Page) => page.locator('#status')
const setCode = (page: Page, code: string) =>
  page.evaluate((c) => (globalThis as unknown as Studio).studio.setCode(c), code)
const getCode = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as Studio).studio.getCode())

describe('Studio', () => {
  let page: Page

  it('opens the Blog template with its admin signed in and sample posts', async () => {
    page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`${base}/`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    const frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/posts`)
    await frame.getByText('Getting started with Easy CMS').first().waitFor({ timeout: 30_000 })
    expect(errors).toEqual([])
  })

  it('shows a field added in the code, and saves a document with it', async () => {
    const code = await getCode(page)
    await setCode(
      page,
      code.replace(
        "{ name: 'excerpt', type: 'textarea' },",
        "{ name: 'excerpt', type: 'textarea' },\n        { name: 'subtitle', type: 'text' },",
      ),
    )
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    const frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/posts/new`)
    await frame.getByLabel('Subtitle', { exact: true }).waitFor({ timeout: 30_000 })
    await frame.getByLabel('Title', { exact: true }).first().fill('Made in Studio')
    await frame.getByLabel('Subtitle', { exact: true }).fill('With a new field')
    await frame
      .getByRole('button', { name: /^(Save|Save draft|Publish)/ })
      .first()
      .click()
    await frame.waitForURL(/\/admin\/collections\/posts\/\d+/, { timeout: 30_000 })
    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/posts`)
    await frame.getByText('Made in Studio').first().waitFor({ timeout: 30_000 })
  })

  it('shows the admin full screen and back, keeping what is in it', async () => {
    const frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/posts`)
    await frame.getByText('Made in Studio').first().waitFor({ timeout: 30_000 })
    // Gone if the frame loads again.
    await frame.evaluate(() => {
      ;(globalThis as unknown as { kept: boolean }).kept = true
    })
    const width = async () => (await page.locator('#sandbox').boundingBox())?.width ?? 0
    const before = await width()
    const button = page.locator('#full-screen')

    await button.click()
    expect(await button.getAttribute('aria-pressed')).toBe('true')
    expect(await button.textContent()).toContain('Show code')
    expect(await page.locator('.code').isVisible()).toBe(false)
    const viewport = page.viewportSize()?.width ?? 0
    await expect.poll(width).toBeGreaterThan(before)
    expect(await width()).toBeGreaterThanOrEqual(viewport - 2)
    const same = admin(page) as Frame
    expect(await same.evaluate(() => (globalThis as unknown as { kept?: boolean }).kept)).toBe(true)
    await same.getByText('Made in Studio').first().waitFor()

    // Back with the shortcut, from outside the admin.
    await page.locator('.bar').click({ position: { x: 5, y: 5 } })
    await page.keyboard.press('ControlOrMeta+Backslash')
    expect(await button.getAttribute('aria-pressed')).toBe('false')
    expect(await page.locator('.code').isVisible()).toBe(true)
    await expect.poll(width).toBeCloseTo(before, -1)
  })

  it('shares a link that opens the same config, and create-easy-cms writes it', async () => {
    const code = await getCode(page)
    const link = await page.evaluate(() => (globalThis as unknown as Studio).studio.shareLink())
    expect((await decodeStudioLink(link)).code).toBe(code)
    // The address holds the link too, once the pause after the edit is over.
    await expect.poll(() => page.url()).toBe(link)
    const command = await page.evaluate(() =>
      (globalThis as unknown as Studio).studio.createCommand(),
    )
    expect(command).toBe(`npm create easy-cms@latest -- --from "${link}"`)

    // Opened elsewhere (another browser has no draft of it): the same config, running.
    const other = await browser.newContext()
    const shared = await other.newPage()
    await shared.goto(link)
    await expect.poll(() => status(shared).textContent(), { timeout: 60_000 }).toBe('Up to date')
    expect(await getCode(shared)).toBe(code)
    await other.close()

    // And into a project.
    const dir = mkdtempSync(join(tmpdir(), 'studio-export-'))
    try {
      const out: string[] = []
      const exit = await run([dir, '--standalone', '--skip-install', '--from', link], {
        out: (line) => out.push(line),
        err: (line) => out.push(line),
        interactive: false,
      })
      expect(exit, out.join('\n')).toBe(0)
      expect(readFileSync(join(dir, 'easy-cms.config.ts'), 'utf8')).toBe(
        code.endsWith('\n') ? code : `${code}\n`,
      )
      expect(out.join('\n')).toContain('@easy-cms/plugin-seo')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('shows an error and keeps the last admin when the config is wrong', async () => {
    const before = admin(page)?.url()
    await setCode(page, `${await getCode(page)}\nconst broken = ;\n`)
    await expect.poll(() => page.locator('#error').isVisible(), { timeout: 30_000 }).toBe(true)
    expect(await page.locator('#error').textContent()).toMatch(/Line \d+/)
    expect(await status(page).textContent()).toMatch(/^Error/)
    expect(admin(page)?.url()).toBe(before)
    await (await adminFrame(page)).getByText('Made in Studio').first().waitFor()
  })
})

describe('Templates', () => {
  let page: Page

  const pick = async (id: string) => {
    await page.locator('#templates-open').click()
    await page.locator(`#templates [data-template="${id}"]`).click()
  }
  const samplesOf = (id: string) =>
    Object.values(SAMPLES[id] ?? {}).reduce((sum, docs) => sum + docs.length, 0)
  const consoleText = () => page.locator('#console-lines').textContent()

  it('picks Shop from the dialog: its code, and its sample products in the admin', async () => {
    page = await (await browser.newContext()).newPage()
    await page.goto(`${base}/`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    await page.locator('#templates-open').click()
    expect(await page.locator('#templates').isVisible()).toBe(true)
    expect(await page.locator('#template-list button').count()).toBe(10)
    expect(
      await page
        .locator('#template-list button[aria-current="true"]')
        .getAttribute('data-template'),
    ).toBe('blog')
    await page.locator('#templates [data-template="shop"]').click()
    expect(await page.locator('#templates').isVisible()).toBe(false)
    expect(await getCode(page)).toContain("slug: 'orders'")
    await expect
      .poll(consoleText, { timeout: 60_000 })
      .toContain(`Added ${samplesOf('shop')} sample documents.`)
    const frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/products`)
    await frame.getByText('Doi Chang single origin').first().waitFor({ timeout: 30_000 })
    // Only Shop's documents: the Blog's went with the database.
    await frame.goto(`${new URL(frame.url()).origin}/admin`)
    expect(await frame.getByText('Getting started with Easy CMS').count()).toBe(0)
    // Its link keeps the template, for the samples.
    await expect.poll(() => page.url()).toMatch(/&t=shop$/)
  })

  it('asks before replacing code that was changed, offering to copy it first', async () => {
    const changed = (await getCode(page)).replace("slug: 'orders'", "slug: 'sales'")
    await setCode(page, changed)
    const ask = page.locator('#ask')
    await pick('crm')
    expect(await ask.isVisible()).toBe(true)
    expect(await page.locator('#ask-title').textContent()).toBe('Replace your code with CRM?')
    expect(await page.locator('#ask-extra').textContent()).toBe('Copy my code first')
    // Cancel is where focus goes: Enter keeps the code.
    expect(
      await page.evaluate(
        () =>
          (globalThis as unknown as { document: { activeElement: { id: string } } }).document
            .activeElement.id,
      ),
    ).toBe('ask-cancel')
    await page.locator('#ask-cancel').click()
    expect(await ask.isVisible()).toBe(false)
    expect(await getCode(page)).toBe(changed)
    await page.keyboard.press('Escape')

    await pick('crm')
    await page.locator('#ask-confirm').click()
    // The dialog's close event replaces the code: 10s for a busy CI runner, not the 1s default.
    await expect.poll(() => getCode(page), { timeout: 10_000 }).toContain("slug: 'deals'")
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
  })

  it('opens the template a link names (?template=crm)', async () => {
    const other = await browser.newContext()
    const named = await other.newPage()
    await named.goto(`${base}/?template=crm`)
    await expect.poll(() => status(named).textContent(), { timeout: 60_000 }).toBe('Up to date')
    expect(await getCode(named)).toContain("slug: 'deals'")
    const frame = await adminFrame(named)
    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/deals`)
    await frame.getByText('Online store rebuild').first().waitFor({ timeout: 30_000 })
    await other.close()
  })

  it('starts every template with all of its sample documents', async () => {
    // Every template in the dialog has samples of its own.
    await page.locator('#templates-open').click()
    const ids = await page
      .locator('#template-list button')
      .evaluateAll((buttons) =>
        buttons.map((b) => (b as unknown as { dataset: { template: string } }).dataset.template),
      )
    await page.keyboard.press('Escape')
    expect([...ids].sort()).toEqual(Object.keys(SAMPLES).sort())
    for (const id of ids) {
      // Inside the closed console: no need to open it.
      await page.locator('#console-clear').dispatchEvent('click')
      await pick(id)
      await expect
        .poll(consoleText, { timeout: 60_000, message: id })
        .toContain(`Added ${samplesOf(id)} sample documents.`)
      expect(await consoleText(), id).not.toContain('Sample documents:')
      await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    }
  })
})

describe('Workspace', () => {
  let page: Page
  /** The theme a page set on its root (`data-theme`), if any. */
  const themeOf = (target: Page | Frame) =>
    target.evaluate(
      () =>
        (
          globalThis as unknown as {
            document: { documentElement: { dataset: { theme?: string } } }
          }
        ).document.documentElement.dataset.theme,
    )

  it('opens the admin without the setup notices a deployment needs', async () => {
    page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()
    await page.goto(`${base}/`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    const frame = await adminFrame(page)
    await frame.getByText('Getting started with Easy CMS').first().waitFor({ timeout: 30_000 })
    expect(await frame.getByText('Email is not set up').count()).toBe(0)
  })

  it('switches the theme for Studio, the editor and the admin, and remembers it', async () => {
    const button = page.locator('#theme')
    expect(await button.getAttribute('aria-label')).toBe('Theme: System')
    await button.click()
    await button.click()
    expect(await button.getAttribute('aria-label')).toBe('Theme: Dark')
    expect(await themeOf(page)).toBe('dark')
    expect(await page.locator('.monaco-editor').getAttribute('class')).toContain('vs-dark')
    const frame = await adminFrame(page)
    await expect.poll(() => themeOf(frame)).toBe('dark')

    // A reload keeps it; the admin, framed afresh, gets it too.
    await page.reload()
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    expect(await page.locator('#theme').getAttribute('aria-label')).toBe('Theme: Dark')
    const again = await adminFrame(page)
    await expect.poll(() => themeOf(again), { timeout: 30_000 }).toBe('dark')

    await page.locator('#theme').click()
    expect(await page.locator('#theme').getAttribute('aria-label')).toBe('Theme: System')
    expect(await themeOf(page)).toBeUndefined()
  })

  it('counts type problems the config still runs with, and goes to the first', async () => {
    const problems = page.locator('#problems')
    expect(await problems.isHidden()).toBe(true)
    await setCode(page, `const port: number = '3000'\n${await getCode(page)}`)
    await expect
      .poll(() => problems.getAttribute('aria-label'), { timeout: 30_000 })
      .toBe('1 type problem')
    expect(await problems.getAttribute('title')).toMatch(/^1 type problem\. Line 1: /)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    await problems.click()
    await setCode(page, (await getCode(page)).replace("const port: number = '3000'\n", ''))
    await expect.poll(() => problems.isHidden(), { timeout: 30_000 }).toBe(true)
  })

  it('resizes the code with the divider, by keyboard too, and remembers the width', async () => {
    const width = async () => (await page.locator('#code').boundingBox())?.width ?? 0
    const before = await width()
    const divider = page.locator('#divider')
    await divider.focus()
    await page.keyboard.press('Shift+ArrowRight')
    expect(await width()).toBeCloseTo(before + 96, -1)
    expect(Number(await divider.getAttribute('aria-valuenow'))).toBeCloseTo(before + 96, -1)

    const box = (await divider.boundingBox()) as { x: number; y: number; width: number }
    await page.mouse.move(box.x + box.width / 2, box.y + 200)
    await page.mouse.down()
    await page.mouse.move(400, box.y + 200, { steps: 5 })
    await page.mouse.up()
    expect(await width()).toBeCloseTo(400, -1)

    await page.reload()
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    expect(await width()).toBeCloseTo(400, -1)
    await page.locator('#divider').dblclick()
    expect(await width()).toBeCloseTo(before, -1)
  })

  it('resets the sample data, keeping the code', async () => {
    const code = await getCode(page)
    await page.locator('#console-clear').dispatchEvent('click')
    await page.locator('#reset-data').click()
    expect(await page.locator('#ask-title').textContent()).toBe('Reset the sample data?')
    await page.locator('#ask-confirm').click()
    // Samples only go into empty collections: all of them again means the data went.
    await expect
      .poll(() => page.locator('#console-lines').textContent(), { timeout: 60_000 })
      .toContain(`Added ${Object.values(SAMPLES.blog ?? {}).flat().length} sample documents.`)
    expect(await getCode(page)).toBe(code)
  })

  it('copies the share link with Cmd/Ctrl+S instead of saving the page', async () => {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
    const other = await context.newPage()
    await other.goto(`${base}/`)
    await expect.poll(() => status(other).textContent(), { timeout: 60_000 }).toBe('Up to date')
    await other.locator('.bar').click({ position: { x: 5, y: 5 } })
    await other.keyboard.press('ControlOrMeta+KeyS')
    await expect.poll(() => other.locator('#share').textContent()).toBe('Copied')
    const link = await other.evaluate(() => (globalThis as unknown as Studio).studio.shareLink())
    const copied = await other.evaluate(() =>
      (
        globalThis as unknown as { navigator: { clipboard: { readText(): Promise<string> } } }
      ).navigator.clipboard.readText(),
    )
    expect(copied).toBe(link)
    await expect
      .poll(() => other.locator('#share').textContent(), { timeout: 5_000 })
      .toBe('Share link')
    await context.close()
  })
})

describe('First visit, phones and sharing', () => {
  it('shows a tip on the first visit, and not again once closed', async () => {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto(`${base}/`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    expect(await page.locator('#hint').isVisible()).toBe(true)
    await page.locator('#hint-close').click()
    expect(await page.locator('#hint').isVisible()).toBe(false)
    await page.reload()
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    expect(await page.locator('#hint').isVisible()).toBe(false)
    await context.close()
  })

  it('lets a phone pick a template, without the editing buttons', async () => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } })
    const page = await context.newPage()
    await page.goto(`${base}/`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    for (const id of ['#share', '#export', '#full-screen'])
      expect(await page.locator(id).isVisible(), id).toBe(false)
    expect(await page.locator('#theme').isVisible()).toBe(true)
    await page.locator('#templates-open').click()
    await page.locator('#templates [data-template="shop"]').click()
    const frame = await adminFrame(page)
    await expect.poll(() => frame.url(), { timeout: 30_000 }).toContain('/admin')
    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/products`)
    await frame.getByText('Doi Chang single origin').first().waitFor({ timeout: 60_000 })
    await context.close()
  })

  it('has an icon and a share card with its image', async () => {
    const html = await (await fetch(`${base}/`)).text()
    expect(html).toContain('<link rel="icon" href="/favicon.svg"')
    expect(html).toMatch(/<meta property="og:image" content="https:\/\/[^"]+\/og\.png">/)
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">')
    for (const [path, type] of [
      ['/og.png', 'image/png'],
      ['/favicon.svg', 'image/svg+xml'],
      ['/apple-touch-icon.png', 'image/png'],
    ] as const) {
      const response = await fetch(`${base}${path}`)
      expect(response.status, path).toBe(200)
      expect(response.headers.get('content-type'), path).toContain(type)
    }
    // The sandbox page is no one's to share.
    expect(await (await fetch(`${base}/sandbox.html`)).text()).not.toContain('og:image')
  })
})

describe('Plugin admin modules', () => {
  /** Whether the admin defined these elements (its admin modules loaded). */
  const defined = (frame: Frame, tags: string[]) =>
    frame.evaluate(
      (names) =>
        names.filter(
          (name) =>
            !(
              globalThis as unknown as { customElements: { get(n: string): unknown } }
            ).customElements.get(name),
        ),
      tags,
    )

  it('loads the SEO and multi-tenant admin modules, with no "not found" in the console', async () => {
    const page = await (await browser.newContext()).newPage()
    await page.goto(`${base}/?template=blog`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    let frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/posts/1`)
    await frame.getByText('Getting started with Easy CMS').first().waitFor({ timeout: 30_000 })
    await expect
      .poll(() => defined(frame, ['ecms-seo-meter', 'ecms-seo-preview']), { timeout: 30_000 })
      .toEqual([])
    await frame.getByRole('tab', { name: 'SEO' }).click()
    await frame.getByText('0 / 60 characters').first().waitFor({ timeout: 30_000 })

    await page.locator('#templates-open').click()
    await page.locator('#templates [data-template="saas"]').click()
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin`)
    await expect
      .poll(() => defined(frame, ['ecms-tenant-members']), { timeout: 30_000 })
      .toEqual([])
    expect(await page.locator('#console-lines').textContent()).not.toContain('not found')
    await page.context().close()
  })
})

describe('View as (#482)', () => {
  it('shows the admin as each role of the config, on the same page', async () => {
    const page = await (
      await browser.newContext({ viewport: { width: 1280, height: 800 } })
    ).newPage()
    await page.goto(`${base}/?template=blog`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    const select = page.locator('#view-as-role')
    expect(await page.locator('#view-as').isVisible()).toBe(true)
    expect(await select.locator('option').allTextContents()).toEqual(['Admin', 'Editor'])

    // Only admins create categories.
    await setCode(
      page,
      (await getCode(page)).replace(
        "slug: 'categories',",
        "slug: 'categories',\n      access: { create: ({ user }) => user?.role === 'admin' },",
      ),
    )
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    const frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/categories`)
    const create = frame
      .getByRole('link', { name: 'New Category' })
      .or(frame.getByRole('button', { name: 'New Category' }))
    await create.first().waitFor({ timeout: 30_000 })

    await select.selectOption('editor')
    await expect.poll(() => create.count(), { timeout: 30_000 }).toBe(0)
    expect(new URL(frame.url()).pathname).toBe('/admin/collections/categories')
    await frame.getByText('Engineering').first().waitFor()

    await select.selectOption('admin')
    await create.first().waitFor({ timeout: 30_000 })
    await page.context().close()
  })
})

describe('Plugins in the browser (#485)', () => {
  it('runs nested-docs, form-builder and social for real, their fields in the admin', async () => {
    const page = await (await browser.newContext()).newPage()
    await page.goto(`${base}/?template=blog`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    await page.locator('#console-clear').dispatchEvent('click')
    await setCode(
      page,
      `import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { formBuilderPlugin } from '@easy-cms/plugin-form-builder'
import { nestedDocsPlugin } from '@easy-cms/plugin-nested-docs'
import { socialPlugin } from '@easy-cms/plugin-social'

export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  serverURL: 'https://example.com',
  db: sqlite({ url: 'file:./cms.db' }),
  collections: [
    {
      slug: 'pages',
      useAsTitle: 'title',
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'slug', type: 'slug', from: 'title' },
      ],
    },
    { slug: 'posts', useAsTitle: 'title', fields: [{ name: 'title', type: 'text', required: true }] },
  ],
  plugins: [
    nestedDocsPlugin({ collections: ['pages'] }),
    formBuilderPlugin({ defaultTo: 'hello@example.com' }),
    socialPlugin({ collections: ['posts'] }),
  ],
})
`,
    )
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    expect(await page.locator('#error').isVisible()).toBe(false)
    // Not stubbed: no "does nothing in Studio" note for them.
    const lines = (await page.locator('#console-lines').textContent()) ?? ''
    for (const name of ['plugin-form-builder', 'plugin-nested-docs', 'plugin-social'])
      expect(lines, name).not.toContain(name)

    const frame = await adminFrame(page)
    type Schema = {
      collections: { slug: string; fields: { name?: string }[] }[]
      modules: string[]
    }
    const readSchema = () =>
      frame.evaluate(async () => {
        const at = (globalThis as unknown as { location: { search: string } }).location.search
        return (await (await fetch(`/api/cms/admin/ui/schema${at}`)).json()) as Schema
      })
    // The config applies after the editor's pause: wait for the plugins' collections.
    await expect
      .poll(async () => (await readSchema()).collections.map((c) => c.slug), { timeout: 60_000 })
      .toContain('forms')
    const schema = await readSchema()
    const slugs = schema.collections.map((c) => c.slug)
    for (const slug of ['forms', 'form-submissions', 'social-posts']) expect(slugs).toContain(slug)
    const pageFields = schema.collections.find((c) => c.slug === 'pages')?.fields.map((f) => f.name)
    expect(pageFields).toEqual(expect.arrayContaining(['parent', 'breadcrumbs']))
    expect(schema.modules).toHaveLength(3)

    await frame.goto(`${new URL(frame.url()).origin}/admin/collections/pages/new`)
    await frame.getByLabel('Parent', { exact: false }).first().waitFor({ timeout: 30_000 })
    await page.context().close()
  })
})

describe('State machine diagram (#515)', () => {
  let page: Page
  const machines = () => page.locator('#machines')
  const edges = () => page.locator('#machines .edge')
  const warnings = () => page.locator('#machines-warnings li')
  const cursorLine = async () =>
    Number(
      (
        await page.evaluate(() =>
          (globalThis as unknown as { studio: { cursor(): string } }).studio.cursor(),
        )
      ).split(':')[0],
    )
  /** The line (from 1) of the first line of the code matching `pattern`. */
  const lineOf = async (pattern: RegExp) =>
    (await getCode(page)).split('\n').findIndex((line) => pattern.test(line)) + 1

  it('draws the CRM template’s pipeline from its stateMachine', async () => {
    page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    await page.goto(`${base}/?template=crm`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    await expect.poll(() => machines().isVisible(), { timeout: 30_000 }).toBe(true)
    expect(await page.locator('#machines-title').textContent()).toBe('State machine · Deals')
    expect(
      await page
        .locator('#machines .state')
        .evaluateAll((nodes) =>
          nodes.map((n) => (n as unknown as { dataset: { state: string } }).dataset.state),
        ),
    ).toEqual(['lead', 'qualified', 'proposal', 'won', 'lost'])
    expect(await page.locator('#machines .state[data-initial]').getAttribute('data-state')).toBe(
      'lead',
    )
    expect(await page.locator('#machines .state[data-final]').getAttribute('data-state')).toBe(
      'won',
    )
    // One edge per transition and state it leaves: `lose` leaves three.
    expect(await edges().count()).toBe(7)
    expect(
      await page.locator('#machines .edge[data-transition="propose"]').textContent(),
    ).toContain('Propose [guard]')
    expect(await page.locator('#machines-count').isVisible()).toBe(false)
    expect(await warnings().count()).toBe(0)
  })

  it('warns about a state added in the code that nothing leads to', async () => {
    await setCode(
      page,
      (await getCode(page)).replace('lost: {},', 'lost: {},\n          archived: { final: true },'),
    )
    await expect.poll(() => warnings().count(), { timeout: 60_000 }).toBe(1)
    expect(await warnings().textContent()).toContain(
      'No transition leads to "archived" from "lead"',
    )
    expect(await page.locator('#machines-count').textContent()).toBe('1')
    expect(
      await page.locator('#machines .state[data-state="archived"]').getAttribute('data-warning'),
    ).toBe('')
    // The warning goes to the state in the code.
    await warnings().locator('button').click()
    expect(await cursorLine()).toBe(await lineOf(/^\s*archived:/))
  })

  it('adds an edge for a transition added in the code', async () => {
    await setCode(
      page,
      (await getCode(page)).replace(
        "reopen: { from: 'lost', to: 'lead' },",
        "reopen: { from: 'lost', to: 'lead' },\n          archive: { from: 'lost', to: 'archived' },",
      ),
    )
    await expect.poll(() => edges().count(), { timeout: 60_000 }).toBe(8)
    expect(await warnings().count()).toBe(0)
    expect(await page.locator('#machines .edge[data-transition="archive"]').count()).toBe(1)
  })

  it('goes to a transition’s and a state’s line in the code', async () => {
    // By keyboard: a transition is a button.
    await page.locator('#machines .edge[data-transition="win"]').focus()
    await page.keyboard.press('Enter')
    expect(await cursorLine()).toBe(await lineOf(/^\s*win:/))
    await page.locator('#machines .state[data-state="proposal"]').click()
    expect(await cursorLine()).toBe(await lineOf(/^\s*proposal:/))
  })

  it('goes away with the state machine, and leaves the last drawing when the code breaks', async () => {
    const code = await getCode(page)
    await setCode(page, code.replace("initial: 'lead',", "initial: 'nowhere',"))
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Error')
    expect(await edges().count()).toBe(8)
    // Without its state machine, and the board on its field.
    const start = code.indexOf('      stateMachine: {')
    const end = code.indexOf('      admin: {', start)
    const without = (code.slice(0, start) + code.slice(end))
      .split('\n')
      .filter((line) => !/^\s*board: /.test(line))
      .join('\n')
      // Nor the field in the dashboard's lists.
      .replaceAll(", 'stage']", ']')
    await setCode(page, without)
    await expect.poll(() => machines().isVisible(), { timeout: 60_000 }).toBe(false)
    expect(await status(page).textContent()).toBe('Up to date')
    await page.context().close()
  })
})

describe('Templates made for their work (#528)', () => {
  /** The dashboard's numbers, as "label value". */
  const stats = (frame: Frame) =>
    frame.locator('.stat').evaluateAll((els) =>
      els.map((el) => {
        const part = (cls: string) =>
          (el as unknown as { querySelector(s: string): { textContent: string } | null })
            .querySelector(cls)
            ?.textContent.trim()
        return `${part('.stat-label')} ${part('.stat-value')}`
      }),
    )
  const headings = (frame: Frame) =>
    frame
      .locator('.section-label')
      .evaluateAll((els) =>
        els.map((el) => (el as unknown as { textContent: string }).textContent.trim()),
      )
  /** Opens the admin again as `role`, as someone signing in would. */
  async function openAs(page: Page, role: string): Promise<Frame> {
    await page.locator('#view-as-role').selectOption(role)
    const frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin/`)
    return frame
  }

  it('opens the CRM as a sales tool: its groups, its numbers, and the board for sales', async () => {
    const page = await (
      await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage()
    await page.goto(`${base}/?template=crm`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    const frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin/`)
    await expect
      .poll(() => stats(frame), { timeout: 30_000 })
      .toEqual(['My open deals 0', 'Pipeline value 890,000', 'Won this month 1'])
    expect(await headings(frame)).toEqual(['Sales', 'Customers'])
    expect(await frame.title()).toBe('Northwind CRM')

    // A salesperson opens on the board, and sees their own numbers from Home.
    const sales = await openAs(page, 'sales')
    await expect
      .poll(() => new URL(sales.url()).pathname + new URL(sales.url()).search, {
        timeout: 30_000,
      })
      .toBe('/admin/collections/deals?board=1')
    // The brand in the menu, like Home, still opens the dashboard.
    await sales.getByRole('link', { name: 'Northwind CRM' }).first().click()
    await expect.poll(() => stats(sales), { timeout: 30_000 }).toEqual(['My open deals 2'])
    await sales.getByText('My deals, closing next').waitFor()
    await page.context().close()
  })

  it("logs an activity from a deal's page, and emails its quote to the contact (#542)", async () => {
    const page = await (
      await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage()
    await page.goto(`${base}/?template=crm`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    await page.locator('#console-clear').dispatchEvent('click')
    const frame = await adminFrame(page)
    const origin = new URL(frame.url()).origin
    await frame.goto(`${origin}/admin/collections/deals`)
    await frame.getByRole('link', { name: 'Online store rebuild' }).first().click()

    // The deal's activities (a join): the samples, newest first.
    const list = frame.getByRole('group', { name: 'Activities' })
    const items = list.getByRole('listitem')
    await expect
      .poll(() => items.allTextContents(), { timeout: 30_000 })
      .toEqual([expect.stringContaining('Scoping workshop'), expect.stringContaining('Intro call')])

    // "Create Activity": a panel with the deal filled in; saved, it heads the list.
    await list.getByRole('button', { name: 'Create Activity' }).click()
    const drawer = frame.getByRole('dialog', { name: 'Create Activity' })
    await drawer.getByLabel('Subject').fill('Follow-up call')
    await drawer.getByRole('button', { name: 'Save' }).click()
    await drawer.waitFor({ state: 'detached' })
    await expect
      .poll(() => items.first().textContent(), { timeout: 30_000 })
      .toContain('Follow-up call')
    expect(await items.count()).toBe(3)
    const made = await frame.evaluate(async () => {
      const response = await fetch('/api/cms/activities?where[subject][equals]=Follow-up%20call')
      return ((await response.json()) as { docs: { deal: unknown; contact: unknown }[] }).docs[0]
    })
    // On the deal, and on its contact through the deal.
    expect(made?.deal).toBeTruthy()
    expect(made?.contact).toBeTruthy()

    // "Send quote" (the deal is in proposal): a message, then the email and its activity.
    await frame.getByRole('button', { name: 'Send quote' }).first().click()
    const dialog = frame.getByRole('dialog', { name: 'Send quote' })
    await dialog.getByText("Emails the quote to the deal's contact").waitFor()
    await dialog.getByLabel('Message').fill('Our quote for the new store is attached.')
    await dialog.getByRole('button', { name: 'Send quote' }).click()
    await expect
      .poll(() => frame.getByRole('status').first().textContent(), { timeout: 30_000 })
      .toContain('Quote sent to Ann Lee')
    await expect
      .poll(() => items.first().textContent(), { timeout: 30_000 })
      .toContain('Quote sent: Online store rebuild')
    // consoleEmail(): printed in Studio's console, not sent.
    await expect
      .poll(() => page.locator('#console-lines').textContent(), { timeout: 30_000 })
      .toContain('Subject: Quote: Online store rebuild')
    await page.context().close()
  })

  it('opens the other templates on their own groups and numbers, and work roles on their page', async () => {
    const page = await (
      await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage()
    const expected: Record<
      string,
      { headings: string[]; stats: string[]; home?: [string, string] }
    > = {
      shop: {
        headings: ['Sales', 'Catalog'],
        stats: ['To ship 2', 'Awaiting payment 1'],
        home: ['staff', '/admin/collections/orders?view=config:to-ship'],
      },
      jobs: {
        headings: ['Hiring', 'Companies'],
        stats: ['New applications 2', 'In interview 1', 'Open positions 3'],
        home: ['recruiter', '/admin/collections/applications?board=1'],
      },
      'real-estate': { headings: ['Listings', 'Leads'], stats: ['For sale 1', 'For rent 2'] },
      courses: {
        headings: ['Teaching', 'Students'],
        stats: ['Students 2', 'Published courses 2', 'Lessons 4'],
      },
      saas: { headings: ['Work'], stats: ['Active projects 2', 'Open tasks 3'] },
    }
    for (const [id, want] of Object.entries(expected)) {
      await page.goto(`${base}/?template=${id}`)
      await expect
        .poll(() => status(page).textContent(), { timeout: 60_000, message: id })
        .toBe('Up to date')
      const frame = await adminFrame(page)
      await frame.goto(`${new URL(frame.url()).origin}/admin/`)
      await expect
        .poll(() => stats(frame), { timeout: 30_000, message: id })
        .toEqual(expect.arrayContaining(want.stats))
      expect(await headings(frame), id).toEqual(want.headings)
      if (want.home) {
        const [role, path] = want.home
        const opened = await openAs(page, role)
        // The page and its query; a view then adds its filters to the address.
        const target = new URL(path, 'http://x')
        const landed = () => {
          const url = new URL(opened.url())
          return (
            url.pathname === target.pathname &&
            [...target.searchParams].every(([k, v]) => url.searchParams.get(k) === v)
          )
        }
        await expect.poll(landed, { timeout: 30_000, message: `${id}: ${opened.url()}` }).toBe(true)
      }
    }
    await page.context().close()
  })

  it('opens Booking as a front desk: today first, and the day calendar for reception', async () => {
    const page = await (
      await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage()
    await page.goto(`${base}/?template=booking`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    const frame = await adminFrame(page)
    await frame.goto(`${new URL(frame.url()).origin}/admin/`)
    await expect
      .poll(() => stats(frame), { timeout: 30_000 })
      .toEqual(expect.arrayContaining(['To confirm 2', 'Coming up 4']))
    expect(await headings(frame)).toEqual(['Bookings', 'Services & staff'])
    await frame.getByText('Queue from today').waitFor()

    const reception = await openAs(page, 'reception')
    await expect
      .poll(() => new URL(reception.url()).searchParams.get('calendar'), { timeout: 30_000 })
      .toBe('day')
    expect(new URL(reception.url()).pathname).toBe('/admin/collections/bookings')
    await page.context().close()
  })

  it('lists and counts the tenant chosen in the switcher (SaaS)', async () => {
    const page = await (
      await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage()
    await page.goto(`${base}/?template=saas`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    // Full screen: the admin wide enough to show its menu, where the switcher is.
    await page.locator('#full-screen').click()
    const frame = await adminFrame(page)
    const origin = new URL(frame.url()).origin
    await frame.goto(`${origin}/admin/collections/projects`)
    // All tenants at first.
    await frame.getByText('Clinic website').first().waitFor({ timeout: 30_000 })
    await frame.getByText('Spring campaign').first().waitFor()

    // The switcher keeps its choice in a cookie; the admin reloads with it. Wait for the reload,
    // or the `goto` below can be cut short by it.
    const reloaded = page.waitForEvent('framenavigated', { predicate: (f) => f === frame })
    await frame.getByLabel('Tenant').selectOption({ label: 'Northwind' })
    await reloaded
    await frame.waitForLoadState()
    await frame.getByText('Spring campaign').first().waitFor({ timeout: 30_000 })
    await expect.poll(() => frame.getByText('Clinic website').count()).toBe(0)
    await frame.goto(`${origin}/admin/`)
    await expect
      .poll(() => stats(frame), { timeout: 30_000 })
      .toEqual(expect.arrayContaining(['Active projects 1', 'Open tasks 2']))

    await frame.getByLabel('Tenant').selectOption('*')
    await expect
      .poll(() => stats(frame), { timeout: 30_000 })
      .toEqual(expect.arrayContaining(['Active projects 2', 'Open tasks 3']))
    await page.context().close()
  })
})

describe('Deploys while Studio is open', () => {
  it("loads the admin's shell as deployed now, not as the worker first saw it", async () => {
    const page = await (await browser.newContext()).newPage()
    await page.goto(`${base}/`)
    await expect.poll(() => status(page).textContent(), { timeout: 60_000 }).toBe('Up to date')
    const frame = await adminFrame(page)
    const shellFile = join(outDir, 'admin/shell.html')
    const shell = readFileSync(shellFile, 'utf8')
    try {
      // A new deploy: the shell changes (its asset files would be new ones).
      writeFileSync(shellFile, shell.replace('<head>', '<head><meta name="deployed" content="2">'))
      await frame.goto(`${new URL(frame.url()).origin}/admin/`)
      await expect
        .poll(() => frame.locator('meta[name="deployed"]').getAttribute('content'), {
          timeout: 30_000,
        })
        .toBe('2')
    } finally {
      writeFileSync(shellFile, shell)
    }
    await page.context().close()
  })
})
