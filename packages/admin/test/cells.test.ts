import type { AdminCollection, AdminField } from '@easy-cms/core'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The server's answers by collection: what the signed-in user may read of it.
const readable: Record<string, { id: number; [key: string]: unknown }[]> = {}
const api = vi.fn(async (_method: string, path: string) => {
  const [slug, query = ''] = path.slice(1).split('?')
  const ids = (new URLSearchParams(query).get('where[id][in]') ?? '').split(',')
  return { docs: (readable[slug] ?? []).filter((d) => ids.includes(String(d.id))) }
})
vi.mock('../app/src/lib/api', async (importActual) => ({
  ...(await importActual<object>()),
  api: (...args: [string, string]) => api(...args),
}))
const { cellText, loadCellTitles } = await import('../app/src/lib/cells')
const { relationTitles } = await import('../app/src/lib/relation-titles')
const { session } = await import('../app/src/lib/session')
const { setLocale } = await import('../app/src/lib/i18n')
const BoardView = (await import('../app/src/components/BoardView.vue')).default

const field = (f: object) => f as AdminField
const companies = { slug: 'companies', useAsTitle: 'name', fields: [] }
const users = { slug: 'users', useAsTitle: 'email', fields: [] }
const deals = {
  slug: 'deals',
  useAsTitle: 'title',
  drafts: false,
  permissions: { read: true, create: true, update: true, delete: true, publish: false },
  board: { groupBy: 'stage', fields: ['company', 'value', 'owner'] },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'stage', type: 'select', options: [{ value: 'lead', label: 'Lead' }] },
    { name: 'company', label: 'Company', type: 'relationship', to: 'companies' },
    { name: 'value', label: 'Value', type: 'number' },
    { name: 'owner', label: 'Owner', type: 'relationship', to: 'users' },
  ],
} as unknown as AdminCollection
const [, , company, value, owner] = deals.fields

beforeEach(() => {
  api.mockClear()
  for (const key of Object.keys(relationTitles)) delete relationTitles[key]
  readable.companies = [{ id: 1, name: 'Acme' }]
  readable.users = [{ id: 3, email: 'sam@example.com' }]
  session.schema = { collections: [deals, companies, users], globals: [] } as never
  setLocale('en')
})

describe("a field's value as text (list columns, board cards)", () => {
  it('names related documents by title, fetched once per collection', async () => {
    const docs = [
      { id: 10, company: 1, owner: 3 },
      { id: 11, company: 1, owner: 3 },
    ]
    await loadCellTitles([company, owner], docs)
    expect(api).toHaveBeenCalledTimes(2)
    expect(cellText(company, 1)).toBe('Acme')
    expect(cellText(owner, 3)).toBe('sam@example.com')
  })

  it("shows a document the user can't read by id, not its title", async () => {
    readable.companies = []
    await loadCellTitles([company], [{ id: 10, company: 1 }])
    expect(cellText(company, 1)).toBe('#1')
  })

  it('forgets a title once the document is no longer readable', async () => {
    await loadCellTitles([company], [{ id: 10, company: 1 }])
    readable.companies = []
    await loadCellTitles([company], [{ id: 10, company: 1 }])
    expect(cellText(company, 1)).toBe('#1')
  })

  it('names several related documents, and those of several collections', async () => {
    await loadCellTitles(
      [field({ name: 'people', type: 'relationship', to: 'users', hasMany: true })],
      [{ id: 10, people: [3] }],
    )
    expect(cellText(field({ type: 'relationship', to: 'users', hasMany: true }), [3, 4])).toBe(
      'sam@example.com, #4',
    )
    const either = field({ name: 'about', type: 'relationship', to: ['companies', 'users'] })
    await loadCellTitles([either], [{ id: 10, about: { relationTo: 'companies', value: 1 } }])
    expect(cellText(either, { relationTo: 'companies', value: 1 })).toBe('Company · Acme')
  })

  it("writes numbers as the admin's language does", () => {
    expect(cellText(value, 90000)).toBe('90,000')
    expect(cellText(value, 0)).toBe('0')
    expect(cellText(value, 1234.5)).toBe('1,234.5')
  })

  it('leaves out what has no value', () => {
    expect(cellText(company, null)).toBe('')
    expect(cellText(value, undefined)).toBe('')
    expect(cellText(field({ type: 'select', hasMany: true }), [])).toBe('')
  })
})

describe("the board's cards (#512)", () => {
  it("show a card's fields as the list does: titles, not ids", async () => {
    const wrapper = mount(BoardView, {
      props: {
        collection: deals,
        load: async () => ({
          docs: [{ id: 7, title: 'Renewal', stage: 'lead', company: 1, value: 90000, owner: 3 }],
          tooMany: false,
        }),
        reloadKey: '',
        linkOf: (id: unknown) => `/deals/${String(id)}`,
      },
    })
    await flushPromises()
    const card = wrapper.get('.board-card .card-fields').text()
    expect(card).toContain('CompanyAcme')
    expect(card).toContain('Value90,000')
    expect(card).toContain('Ownersam@example.com')
    // One request per related collection.
    expect(api.mock.calls.map(([, path]) => path.split('?')[0]).sort()).toEqual([
      '/companies',
      '/users',
    ])
  })
})
