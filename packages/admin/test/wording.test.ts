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
    expect(t('list.new', { label: 'ดีล' })).toBe('เพิ่มดีล')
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

  it('drops the space between a Thai label and the Thai text around it', () => {
    setLocale('th')
    // Thai puts no space between Thai words: before a label…
    expect(t('list.new', { label: 'ดีล' })).toBe('เพิ่มดีล')
    expect(t('list.search', { field: 'ชื่อเรื่อง' })).toBe('ค้นหาจากชื่อเรื่อง')
    expect(t('list.new', { label: 'Post' })).toBe('เพิ่ม Post')
    // …and after one.
    expect(t('bulk.deleteDone', { label: 'ดีล 3 รายการ' })).toBe('ลบดีล 3 รายการแล้ว')
    expect(t('bulk.deleteDone', { label: 'deal' })).toBe('ลบ deal แล้ว')
    // A label that starts in Thai and ends in English, or the other way round.
    expect(t('bulk.deleteDone', { label: 'ดีล CRM' })).toBe('ลบดีล CRM แล้ว')
    expect(t('bulk.deleteDone', { label: 'CRM ดีล' })).toBe('ลบ CRM ดีลแล้ว')
    expect(t('jobs.changedBy', { by: 'สมชาย', at: '9 ธ.ค. 2569' })).toBe(
      'สมชายเปลี่ยนเมื่อ 9 ธ.ค. 2569',
    )
    // Between two placeholders, both sides are values.
    setMessages({ th: { 'dashboard.editedAt': '{label} {date}' } })
    expect(t('dashboard.editedAt', { label: 'ดีล', date: 'ใหม่' })).toBe('ดีลใหม่')
    expect(t('dashboard.editedAt', { label: 'ดีล', date: 'Q4' })).toBe('ดีล Q4')
  })

  it('keeps the space next to numbers and code in Thai, and in other languages', () => {
    setLocale('th')
    expect(t('list.count', { count: 3 })).toBe('3 รายการ')
    expect(t('list.count', { count: '๓' })).toBe('๓ รายการ')
    expect(t('nav.attention', { n: 2 })).toBe('มี 2 รายการที่ต้องจัดการ')
    expect(t('ai.featuresOn', { on: 1, all: 4 })).toBe('เปิด 1/4 ฟีเจอร์')
    // A placeholder left unfilled stays as it is.
    expect(t('list.new')).toBe('เพิ่ม {label}')
    // The config's own Thai texts follow the same rule.
    setMessages({ th: { 'list.new': 'สร้าง {label} ใหม่' } })
    expect(t('list.new', { label: 'ดีล' })).toBe('สร้างดีลใหม่')
    setLocale('en')
    setMessages({ en: { 'list.new': 'สร้าง {label} ใหม่' } })
    expect(t('list.new', { label: 'ดีล' })).toBe('สร้าง ดีล ใหม่')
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
