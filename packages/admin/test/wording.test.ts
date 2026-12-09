import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AdminNavNode } from '@easy-cms/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLocale, setMessages, t } from '../app/src/lib/i18n'
import { tileSections } from '../app/src/lib/menu'

// An admin that reads as the system it runs (ADR-0078, #525).

describe('admin.messages', () => {
  afterEach(() => {
    setMessages({})
    setLocale('en')
  })

  it("uses the config's text in its language, and the built-in one elsewhere", () => {
    setMessages({ th: { 'dashboard.subtitle': 'งานของทีมขายวันนี้' } })
    setLocale('th')
    expect(t('dashboard.subtitle')).toBe('งานของทีมขายวันนี้')
    setLocale('en')
    expect(t('dashboard.subtitle')).toBe('Here is what is happening.')
  })

  it('fills in parameters of a text the config sets', () => {
    setMessages({ en: { 'list.new': 'Add a {label}' } })
    expect(t('list.new', { label: 'deal' })).toBe('Add a deal')
  })

  it('warns about keys the admin has not', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setMessages({ en: { 'dashboard.nope': 'x', 'list.new': 'y' }, th: { 'dashboard.nope': 'z' } })
    expect(warn).toHaveBeenCalledWith('admin.messages: the admin has no message dashboard.nope')
    warn.mockRestore()
  })

  it('has no "content" in the default texts of the dashboard and lists', () => {
    expect(t('dashboard.subtitle')).not.toMatch(/content/i)
    expect(t('list.new', { label: 'Deal' })).toBe('New Deal')
    setLocale('th')
    expect(t('dashboard.subtitle')).not.toContain('เนื้อหา')
    expect(t('list.new', { label: 'ดีล' })).toBe('เพิ่ม ดีล')
  })

  it('spaces a label from the Thai text around it', () => {
    setLocale('th')
    expect(t('list.new', { label: 'Post' })).toBe('เพิ่ม Post')
    expect(t('list.search', { field: 'Title' })).toBe('ค้นหาจาก Title')
    // No Thai text runs into a placeholder: labels are often English ("เพิ่มPost").
    // A path, not a URL: this file runs in happy-dom, whose URL readFileSync refuses.
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '../app/src/lib/i18n.ts'),
      'utf8',
    )
    const th = source.slice(source.indexOf('const th'))
    expect(th.match(/^.*([\u0E00-\u0E7F]\{\w+\}|\{\w+\}[\u0E00-\u0E7F]).*$/gm)).toBeNull()
  })
})

describe("the dashboard's tiles under the menu's groups", () => {
  const nav: AdminNavNode[] = [
    { kind: 'group', id: 'sales', label: 'Sales', items: [{ kind: 'collection', slug: 'deals' }] },
    {
      kind: 'group',
      id: 'customers',
      label: { en: 'Customers', th: 'ลูกค้า' },
      items: [
        { kind: 'collection', slug: 'companies' },
        {
          kind: 'group',
          id: 'customers.people',
          label: 'People',
          items: [{ kind: 'collection', slug: 'contacts' }],
        },
      ],
    },
    { kind: 'collection', slug: 'media' },
  ]
  const tiles = ['deals', 'companies', 'contacts', 'media'].map((slug) => ({ slug }))

  it('heads them by top-level group; one in no group goes with the tiles before it', () => {
    const sections = tileSections(tiles, nav)
    expect(sections.map((s) => [s.id, s.tiles.map((x) => x.slug)])).toEqual([
      ['sales', ['deals']],
      ['customers', ['companies', 'contacts', 'media']],
    ])
    expect(sections[1]?.label).toEqual({ en: 'Customers', th: 'ลูกค้า' })
  })

  it('has one section without a heading when nothing is grouped', () => {
    expect(tileSections(tiles, [])).toEqual([{ id: '', label: null, tiles }])
  })
})
