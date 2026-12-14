// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The admin's CSS contract (ADR-0065): only the CSS variables and the `data-ecms` hooks are
// promised to admin.css. The guide lists them; this test reads the guide and the admin's code, so
// neither can change without the other.
// Line endings as \n: a Windows checkout may have \r\n.
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const guide = read('../../../website/guide/admin-theme.md')
// A newline first, so the rule on the first line is found like the others.
const styles = `\n${read('../app/src/styles.css')}`
const router = read('../app/src/router.ts')
const vue = readdirSync(new URL('../app/src', import.meta.url), {
  recursive: true,
  encoding: 'utf8',
})
  .filter((file) => file.endsWith('.vue'))
  .map((file) => read(`../app/src/${file}`))
  .join('\n')

/** The guide's text from a `###` heading to the next heading. */
const section = (heading: string) => {
  const start = guide.indexOf(`\n### ${heading}\n`)
  expect(start, `the guide has "### ${heading}"`).toBeGreaterThan(-1)
  const rest = guide.slice(start + heading.length + 6)
  return rest.slice(0, rest.search(/\n#{2,3} /))
}
/** The first column of each row of a section's table. */
const firstColumn = (text: string) =>
  text
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) => line.split('|')[1] ?? '')

/** The variables a top-level rule of styles.css sets, with their values. */
const variables = (opening: string) => {
  const start = styles.indexOf(`\n${opening} {\n`)
  expect(start, `styles.css has "${opening} {"`).toBeGreaterThan(-1)
  const body = styles.slice(start, styles.indexOf('\n}', start))
  return new Map(
    [...body.matchAll(/^\s*(--[\w-]+):\s*([^;]*);/gms)].map(([, name, value]) => [
      name,
      value?.trim(),
    ]),
  )
}

const contract = firstColumn(section('CSS variables')).flatMap((cell) =>
  [...cell.matchAll(/`(--[\w-]+)`/g)].map((match) => match[1] as string),
)
const light = variables(':root')
const dark = variables(':root[data-theme="dark"]')
const system = variables('@media (prefers-color-scheme: dark)')
/** The contract's variables that are the same in light and dark: the rest have dark colors. */
const BOTH_THEMES = [
  '--brand',
  '--accent',
  '--radius',
  '--radius-sm',
  '--font',
  '--font-base',
  '--mono',
]

describe('the CSS variables in the guide (admin-theme.md)', () => {
  // A row taken out of the guide breaks the promise as much as a variable taken out of the CSS
  // (a note in the changelog); a row added changes this count on purpose.
  it('reads the 28 variables from the table', () => {
    expect(contract).toHaveLength(28)
    expect(new Set(contract).size).toBe(contract.length)
    expect(contract).toEqual(expect.arrayContaining(['--surface-2', '--font-base', '--mono']))
  })

  it.each(contract)('styles.css sets %s on :root', (name) => {
    expect(light.get(name), `${name} in :root`).toBeTruthy()
  })

  it.each(contract.filter((name) => !BOTH_THEMES.includes(name)))(
    'styles.css sets %s in both places for dark, the same way',
    (name) => {
      expect(dark.get(name), `${name} in :root[data-theme="dark"]`).toBeTruthy()
      expect(system.get(name), `${name} in @media (prefers-color-scheme: dark)`).toBe(
        dark.get(name),
      )
    },
  )

  it('lists only variables the admin sets the same in both themes as such', () => {
    for (const name of BOTH_THEMES) {
      expect(contract).toContain(name)
      expect(dark.has(name), `${name} has no dark value`).toBe(false)
      expect(system.has(name), `${name} has no dark value`).toBe(false)
    }
  })

  it('shows the selectors styles.css uses for dark', () => {
    const example = section('Dark mode')
    for (const selector of [
      ':root[data-theme="dark"] {',
      '@media (prefers-color-scheme: dark) {',
      ':root:not([data-theme="light"]) {',
    ]) {
      expect(example).toContain(selector)
      expect(styles).toContain(selector)
    }
  })
})

describe('the data-ecms hooks in the guide (admin-theme.md)', () => {
  const hooksSection = section('`data-ecms` hooks')
  const hooks = firstColumn(hooksSection).map((cell) => cell.match(/data-ecms="([\w-]+)"/)?.[1])
  const inVue = new Set([...vue.matchAll(/\sdata-ecms="([\w-]+)"/g)].map((match) => match[1]))

  it('reads the 12 hooks from the table', () => {
    expect(hooks).toHaveLength(12)
    expect(hooks).not.toContain(undefined)
  })

  it.each(hooks)('the admin has data-ecms="%s"', (hook) => {
    expect(inVue).toContain(hook)
  })

  it('has every data-ecms hook of the admin in the guide', () => {
    expect([...inVue].sort()).toEqual([...hooks].sort())
  })

  it("names data-ecms-view values that are the routes' names", () => {
    // main and auth set data-ecms-view to the route's name.
    expect(vue).toMatch(/data-ecms="main" :data-ecms-view="String\(\$route\.name \?\? ''\)"/)
    expect(vue).toMatch(/data-ecms="auth" :data-ecms-view="String\(\$route\.name \?\? ''\)"/)
    const routes = new Set([...router.matchAll(/name: '([\w-]+)'/g)].map((match) => match[1]))
    const views = hooksSection
      .split('\n')
      .filter((line) => line.includes('`data-ecms-view`'))
      .flatMap((line) => {
        const after = line.slice(line.indexOf('`data-ecms-view`') + 16)
        return [...after.matchAll(/`([\w-]+)`/g)].map((match) => match[1])
      })
    expect(views).toEqual([
      'dashboard',
      'list',
      'create',
      'edit',
      'global',
      'page',
      'login',
      'setup',
      'forgot-password',
      'reset-password',
      'verify-email',
    ])
    for (const view of views) expect(routes, `a route named ${view}`).toContain(view)
  })
})

describe('the Tailwind theme (@easy-cms/admin/tailwind.css)', () => {
  const tailwind = read('../tailwind.css')
  /** A `@theme` block's declarations, theme key to the admin variable it reads. */
  const theme = (opening: string) => {
    const start = tailwind.indexOf(`\n${opening} {\n`)
    expect(start, `tailwind.css has "${opening} {"`).toBeGreaterThan(-1)
    const body = tailwind.slice(start, tailwind.indexOf('\n}', start))
    return new Map(
      [...body.matchAll(/^\s*(--[\w-]+):\s*([^;]*);/gm)].map(([, key, value]) => [
        key as string,
        value?.trim(),
      ]),
    )
  }
  const mapped = theme('@theme inline')

  it('maps the 28 variables of the contract, and no others', () => {
    const read = [...mapped.values()].map((value) => /^var\((--[\w-]+)\)$/.exec(value ?? '')?.[1])
    expect(read).not.toContain(undefined)
    expect([...read].sort()).toEqual([...contract].sort())
    expect([...tailwind.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]).sort()).toEqual(
      [...contract].sort(),
    )
  })

  it('names them as the guide does', () => {
    expect(Object.fromEntries(mapped)).toMatchObject({
      '--color-brand': 'var(--brand)',
      '--color-muted': 'var(--text-muted)',
      '--radius-ecms': 'var(--radius)',
      '--radius-ecms-sm': 'var(--radius-sm)',
      '--shadow-ecms': 'var(--shadow)',
      '--shadow-ecms-sm': 'var(--shadow-sm)',
      '--font-sans': 'var(--font)',
      '--font-mono': 'var(--mono)',
    })
    // The guide's Tailwind section lists them: colors by name, the others as utilities.
    const utility = (key: string) =>
      key.startsWith('--color-')
        ? key.slice(8)
        : key.replace(/^--radius-/, 'rounded-').replace(/^--(shadow|font)-/, '$1-')
    const tailwindSection = guide.slice(guide.indexOf('\n## Tailwind CSS'))
    for (const key of mapped.keys())
      expect(tailwindSection, `the guide names ${utility(key)}`).toContain(`\`${utility(key)}\``)
  })

  it("sets no variable of the admin's on the element", () => {
    // Tailwind sets the theme's variables on the component's element (`:host`): one named like
    // the admin's would hide it. `reference` keys are not set.
    for (const key of mapped.keys()) expect(light.has(key), key).toBe(false)
    expect([...theme('@theme inline reference').keys()].sort()).toEqual(
      [...light.keys()].filter((name) => /^--(radius|shadow)-/.test(name)).sort(),
    )
  })

  it("turns off dark: (the variables follow the admin's theme)", () => {
    expect(tailwind).toContain('\n@custom-variant dark (&:not(*));\n')
  })
})
