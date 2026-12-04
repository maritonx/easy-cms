import { type AdminSchema, createRestHandler, defineConfig } from '@easy-cms/core'
import { validateConfig } from '@easy-cms/core/internal'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

/** Layouts of a list (#387): components that show a collection's documents in place of its table. */
describe('list layouts (#387)', () => {
  it('gives the admin the layouts, and whether the table is left out', async () => {
    const cms = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [
          {
            slug: 'products',
            access: { read: () => true },
            fields: [{ name: 'title', type: 'text' }],
            admin: {
              list: {
                table: false,
                layouts: [
                  {
                    name: 'cards',
                    label: { en: 'Cards', th: 'การ์ด' },
                    icon: 'layout-grid',
                    component: { tag: 'ecms-product-cards', props: { columns: 3 } },
                    limit: 48,
                  },
                  { name: 'map', label: 'Map', component: 'ecms-product-map', default: true },
                ],
              },
            },
          },
          { slug: 'notes', fields: [{ name: 'title', type: 'text' }] },
        ],
      }),
    )
    await cms.create('users', { email: 'a@x.co', password: 'password123', role: 'admin' })
    const { token } = await cms.auth.login({ email: 'a@x.co', password: 'password123' })
    const response = await createRestHandler(cms)(
      new Request('http://cms.test/api/cms/admin/ui/schema', {
        headers: { authorization: `Bearer ${token}` },
      }),
    )
    const schema = (await response.json()) as AdminSchema
    const products = schema.collections.find((c) => c.slug === 'products')
    expect(products?.layouts).toEqual([
      {
        name: 'cards',
        label: { en: 'Cards', th: 'การ์ด' },
        icon: 'layout-grid',
        component: { tag: 'ecms-product-cards', props: { columns: 3 } },
        limit: 48,
      },
      { name: 'map', label: 'Map', component: { tag: 'ecms-product-map' }, default: true },
    ])
    expect(products?.noTable).toBe(true)
    const notes = schema.collections.find((c) => c.slug === 'notes')
    expect(notes?.layouts).toBeUndefined()
    expect(notes?.noTable).toBeUndefined()
  })
})

describe('list layouts in the config (#387)', () => {
  const issues = (admin: Record<string, unknown>) =>
    validateConfig({
      secret: SECRET,
      db: db(),
      collections: [
        { slug: 'products', fields: [{ name: 'title', type: 'text' }], admin: admin as never },
      ],
    }).map((i) => `${i.path}: ${i.message}`)
  const at = 'collections.products.admin'

  it('takes layouts with names of their own, one default and a limit up to 1000', () => {
    expect(
      issues({
        list: {
          layouts: [
            { name: 'cards', label: 'Cards', component: 'ecms-cards', default: true, limit: 1000 },
            { name: 'map', label: 'Map', component: { tag: 'ecms-map' }, icon: 'map-pin' },
          ],
        },
      }),
    ).toEqual([])
    expect(
      issues({
        list: {
          layouts: [
            { name: 'Cards', label: 'x', component: 'ecms-cards' },
            { name: 'board', label: 'x', component: 'ecms-cards' },
            { name: 'cards', label: 'x', component: 'ecms-cards', default: true },
            { name: 'cards', label: 'x', component: 'nodash', default: true, limit: 1001 },
            { name: 'grid', component: 'ecms-cards', icon: 'nope', extra: 1 },
          ],
        },
      }),
    ).toEqual([
      `${at}.list.layouts[4].extra: is not an option Easy CMS knows`,
      `${at}.list.layouts[0].name: must be lowercase letters, digits and "-", starting with a letter`,
      `${at}.list.layouts[1].name: "board" is the table's, Calendar's or Board's: choose another`,
      `${at}.list.layouts[3].name: duplicate layout "cards"`,
      `${at}.list.layouts[3].component: must be a custom element name: lowercase, with a "-" (got "nodash")`,
      `${at}.list.layouts[3].default: only one layout can be the default`,
      `${at}.list.layouts[3].limit: must be a whole number from 1 to 1000`,
      `${at}.list.layouts[4].label: must be a string or { en, th }`,
      `${at}.list.layouts[4].icon: unknown icon "nope"`,
    ])
  })

  it('leaves the table out only with a layout to show', () => {
    expect(issues({ list: { table: false } })).toEqual([
      `${at}.list.table: needs a layout to show instead`,
    ])
    expect(issues({ list: { table: true, layouts: [] } })).toEqual([
      `${at}.list.table: must be false, or left out`,
    ])
    expect(
      issues({
        list: { table: false, layouts: [{ name: 'cards', label: 'C', component: 'ecms-c' }] },
      }),
    ).toEqual([])
  })

  it('opens views in a layout by its name, or the table', () => {
    const list = { layouts: [{ name: 'cards', label: 'Cards', component: 'ecms-cards' }] }
    expect(
      issues({
        list,
        views: [
          { id: 'a', label: 'A', show: 'cards' },
          { id: 'b', label: 'B', show: 'list' },
          { id: 'c', label: 'C', show: 'gone' },
        ],
      }),
    ).toEqual([
      `${at}.views[2].show: must name a layout of admin.list.layouts, or be 'list' for the table`,
    ])
    expect(
      issues({ list: { ...list, table: false }, views: [{ id: 'b', label: 'B', show: 'list' }] }),
    ).toEqual([`${at}.views[0].show: must name a layout of admin.list.layouts`])
  })
})
