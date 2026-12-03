import { beforeEach, describe, expect, it } from 'vitest'
import { settings } from '../app/src/lib/settings'
import { applyBrand, applyStylesheets } from '../app/src/lib/theme'

const ICON = 'data:image/svg+xml,shell-icon'

beforeEach(() => {
  document.head.innerHTML = `<link rel="icon" href="${ICON}"><link rel="stylesheet" href="./assets/app.css">`
  settings.apiPath = '/api/cms'
  settings.brand = {}
})

const brandCss = () => document.querySelector('style[data-ecms-brand]')?.textContent ?? ''
const icon = () => document.querySelector('link[rel="icon"]')?.getAttribute('href')

describe('applyBrand (#389)', () => {
  it("puts the brand's color and font in a stylesheet before admin.css, so admin.css wins", () => {
    document.head.insertAdjacentHTML(
      'beforeend',
      '<link rel="stylesheet" href="/api/cms/admin/ui/css/0.css" data-ecms-css>',
    )
    settings.brand = { color: '#aa3300', font: { family: 'IBM Plex Sans Thai' } }
    applyBrand()
    expect(brandCss()).toBe(
      ':root { --brand: #aa3300; --accent-text: #ffffff; --font: "IBM Plex Sans Thai", var(--font-base) }',
    )
    const order = [...document.head.querySelectorAll('link, style')].map((e) =>
      e.matches('[rel="icon"]') ? 'icon' : (e.getAttribute('href') ?? 'brand'),
    )
    expect(order).toEqual(['icon', './assets/app.css', 'brand', '/api/cms/admin/ui/css/0.css'])
    // Not inline on <html>, where admin.css couldn't change them.
    expect(document.documentElement.style.getPropertyValue('--brand')).toBe('')
  })

  it("keeps a family name from ending the rule, and empties the stylesheet when there's no brand", () => {
    settings.brand = { font: { family: 'X"; } body { display: none' } }
    applyBrand()
    expect(brandCss()).toBe(':root { --font: "X  body  display none", var(--font-base) }')
    settings.brand = {}
    applyBrand()
    expect(brandCss()).toBe('')
    expect(document.querySelectorAll('style[data-ecms-brand]')).toHaveLength(1)
  })

  it("uses the brand's favicon, else draws the admin's icon in its color", () => {
    settings.brand = { color: '#aa3300', favicon: '/favicon.png' }
    applyBrand()
    expect(icon()).toBe('/favicon.png')
    settings.brand = { color: '#aa3300' }
    applyBrand()
    expect(decodeURIComponent(icon() ?? '')).toContain('fill="#aa3300"')
    document.head.innerHTML = `<link rel="icon" href="${ICON}">`
    settings.brand = {}
    applyBrand()
    expect(icon()).toBe(ICON)
  })
})

describe('applyStylesheets', () => {
  it('links the ones the page lacks (Studio), once', () => {
    document.head.insertAdjacentHTML(
      'beforeend',
      '<link rel="stylesheet" href="/api/cms/admin/ui/css/0.css" data-ecms-css>',
    )
    applyStylesheets(['/admin/ui/css/0.css', '/admin/ui/css/1.css'])
    applyStylesheets(['/admin/ui/css/0.css', '/admin/ui/css/1.css'])
    expect(
      [...document.querySelectorAll('link[data-ecms-css]')].map((l) => l.getAttribute('href')),
    ).toEqual(['/api/cms/admin/ui/css/0.css', '/api/cms/admin/ui/css/1.css'])
  })
})
