// @vitest-environment happy-dom
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AdminBuildError, buildAdmin } from '../src/index.js'

const fixture = join(import.meta.dirname, 'fixture')
// Inside the package: Vitest imports the module, and won't from outside the project.
mkdirSync(join(import.meta.dirname, '.tmp'), { recursive: true })
const out = mkdtempSync(join(import.meta.dirname, '.tmp', 'build-'))
afterAll(() => rmSync(out, { recursive: true, force: true }))

let code = ''
/** The module's CSS, as the module puts it in shadow roots. */
let css = ''
beforeAll(async () => {
  // Another module registered --tw-shadow first: its rule stays.
  const first = document.createElement('style')
  first.dataset.ecmsProperties = '--tw-shadow'
  first.textContent = '@property --tw-shadow { syntax: "*"; inherits: false; initial-value: none; }'
  document.head.append(first)
  const [module] = JSON.parse(
    execFileSync(
      process.execPath,
      [join(import.meta.dirname, 'build-fixture.mjs'), fixture, join(out, 'components.js')],
      // Vite skips writing files when it sees it runs under Vitest.
      {
        encoding: 'utf8',
        env: Object.fromEntries(
          Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST') && k !== 'NODE_ENV'),
        ),
      },
    ),
  ) as { file: string; tags: string[] }[]
  expect(module?.tags).toEqual([
    'acme-react-count',
    'acme-svelte-count',
    'acme-tailwind-badge',
    'acme-vue-count',
  ])
  code = readFileSync(module?.file as string, 'utf8')
  // The string literal with the CSS in it (the minifier renames `CSS`).
  css = JSON.parse(/"(?:[^"\\]|\\.)*\.rounded-ecms\{(?:[^"\\]|\\.)*"/.exec(code)?.[0] ?? '""')
  await import(/* @vite-ignore */ module?.file as string)
})

/** An element as the admin makes one: properties set, then added to the page. */
async function element(tag: string, props: Record<string, unknown>) {
  const el = document.createElement(tag) as HTMLElement & Record<string, unknown>
  Object.assign(el, { apiVersion: 1, readOnly: false, options: {}, doc: {}, ...props })
  document.body.append(el)
  await new Promise((r) => setTimeout(r, 20))
  const events: { type: string; detail: unknown }[] = []
  for (const type of ['change', 'set-field', 'navigate'])
    el.addEventListener(type, (e) => events.push({ type, detail: (e as CustomEvent).detail }))
  return { el, root: el.shadowRoot as ShadowRoot, events }
}

const settle = () => new Promise((r) => setTimeout(r, 20))

function type(input: HTMLInputElement, text: string) {
  // As typing does: React tracks the value it set, and skips changes made through `input.value`.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('easy-cms build:admin (#443)', () => {
  it('makes one ES module without imports, with the CSS inside', () => {
    expect(code).not.toMatch(/^\s*import\s/m)
    expect(code).not.toContain('__EASY_CMS_ADMIN_CSS__')
    expect(code).toContain('--brand')
    expect(code).toContain('font-weight')
  })

  it('Vue: gets the properties as props, and change() sets the field', async () => {
    const { el, root, events } = await element('acme-vue-count', {
      value: 'Hi',
      options: { max: 10 },
    })
    expect(root.textContent).toContain('2/10')
    expect(root.adoptedStyleSheets).toHaveLength(1)
    type(root.querySelector('input') as HTMLInputElement, 'Hello')
    expect(events).toEqual([{ type: 'change', detail: 'Hello' }])
    el.value = 'Hello'
    await settle()
    expect(root.textContent).toContain('5/10')
    // Only declared props reach Vue: no attributes on its root element.
    expect(root.querySelector('label')?.getAttribute('doc')).toBeNull()
  })

  it('React: change() and setField()', async () => {
    const { el, root, events } = await element('acme-react-count', { value: 'abc' })
    expect(root.textContent).toContain('3')
    type(root.querySelector('input') as HTMLInputElement, 'abcd')
    ;(root.querySelector('button') as HTMLButtonElement).click()
    expect(events).toEqual([
      { type: 'change', detail: 'abcd' },
      { type: 'set-field', detail: { path: 'meta.title', value: 'abc' } },
    ])
    el.readOnly = true
    await settle()
    expect((root.querySelector('input') as HTMLInputElement).disabled).toBe(true)
  })

  it('Svelte: change() and navigate()', async () => {
    const { el, root, events } = await element('acme-svelte-count', { value: 'xy' })
    expect(root.textContent).toContain('2')
    type(root.querySelector('input') as HTMLInputElement, 'xyz')
    ;(root.querySelector('a') as HTMLAnchorElement).click()
    expect(events).toEqual([
      { type: 'change', detail: 'xyz' },
      { type: 'navigate', detail: '/collections/posts' },
    ])
    el.value = 'xyz!'
    await settle()
    expect(root.textContent).toContain('4')
  })

  it('shares one stylesheet among the elements of a module', async () => {
    const a = await element('acme-react-count', { value: 'a' })
    const b = await element('acme-svelte-count', { value: 'b' })
    expect(a.root.adoptedStyleSheets).toHaveLength(1)
    expect(a.root.adoptedStyleSheets[0]).toBe(b.root.adoptedStyleSheets[0])
    expect(a.root.querySelector('style')).toBeNull()
  })

  it('refuses file names that are no tag, and an empty folder', async () => {
    await expect(buildAdmin({ cwd: fixture, entries: ['package.json'] })).rejects.toThrow(
      AdminBuildError,
    )
    await expect(buildAdmin({ cwd: out })).rejects.toThrow(/No components in/)
  })
})

describe('Tailwind CSS v4 in components (#549)', () => {
  it("builds the classes the components use, with the admin's variables", () => {
    expect(css).toContain('@layer theme')
    expect(css).toMatch(/\.rounded-ecms\{border-radius:var\(--radius\)\}/)
    expect(css).toMatch(/\.bg-accent-soft\{background-color:var\(--accent-soft\)\}/)
    expect(css).toMatch(/\.text-accent-ink\{color:var\(--accent-ink\)\}/)
    expect(css).toMatch(/\.shadow-ecms-sm\{--tw-shadow:var\(--shadow-sm\)/)
    expect(css).toContain('.ring-border{')
    expect(css).toContain('.px-2{')
    // Only those: not every utility Tailwind has.
    expect(css).not.toContain('.p-96')
    expect(css).not.toContain('.bg-brand')
    // The theme sets none of the admin's variables on the element.
    // `rounded-sm` is Tailwind's: it doesn't set --radius-sm, the admin's.
    expect(css).toContain('.rounded-sm{border-radius:.25rem}')
    expect(css).not.toMatch(/(:root|:host)[^{]*\{[^}]*--(radius|shadow)(-sm)?:/)
    expect(css).not.toMatch(/(:root|:host)[^{]*\{[^}]*--(font|font-base|mono|text|text-muted):/)
  })

  it("turns off dark: (the variables follow the admin's theme)", async () => {
    expect(css).not.toContain('prefers-color-scheme')
    const rules = [...css.matchAll(/([^{}]*\.dark\\:bg-danger[^{}]*)\{/g)].map((m) => m[1])
    expect(rules).toEqual(['.dark\\:bg-danger:not(*)'])
    const { root } = await element('acme-tailwind-badge', { value: 'New' })
    const badge = root.querySelector('span') as HTMLElement
    expect(badge.className).toContain('dark:bg-danger')
    expect(badge.matches(rules[0] as string)).toBe(false)
  })

  it('puts the @property rules in the page once, and the first one stays', async () => {
    expect(css).not.toContain('@property')
    expect(code).toContain('@property --tw-ring-shadow')
    const styles = [...document.head.querySelectorAll('style[data-ecms-properties]')]
    expect(styles).toHaveLength(2)
    const [first, ours] = styles as HTMLStyleElement[]
    expect(first?.textContent).toContain('initial-value: none')
    expect(ours?.dataset.ecmsProperties?.split(' ')).toContain('--tw-ring-shadow')
    expect(ours?.dataset.ecmsProperties?.split(' ')).not.toContain('--tw-shadow')
    expect(ours?.textContent).not.toContain('@property --tw-shadow{')
    expect(ours?.textContent).toMatch(/^@property --tw-/)
    await element('acme-tailwind-badge', { value: 'Again' })
    expect(document.head.querySelectorAll('style[data-ecms-properties]')).toHaveLength(2)
  })

  it('puts nothing else outside the shadow roots', async () => {
    const { root } = await element('acme-tailwind-badge', { value: 'Mine' })
    expect(root.textContent).toBe('Mine')
    expect(root.adoptedStyleSheets).toHaveLength(1)
    expect(document.adoptedStyleSheets).toHaveLength(0)
    expect(document.querySelectorAll('link, style:not([data-ecms-properties])')).toHaveLength(0)
    // The theme's `:root` rules match nothing in a shadow root; `:host` is the element.
    expect(css).not.toMatch(/(^|[},])\s*:root\s*\{/)
  })
})
