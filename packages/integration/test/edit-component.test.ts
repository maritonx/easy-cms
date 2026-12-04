import { type AdminSchema, createRestHandler, defineConfig } from '@easy-cms/core'
import { validateConfig } from '@easy-cms/core/internal'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

/** A component in place of the edit page's form (#390), for collections and globals. */
describe('admin.edit.component (#390)', () => {
  it('gives the admin the component of collections and globals', async () => {
    const cms = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [
          {
            slug: 'bookings',
            fields: [
              { name: 'guest', type: 'text' },
              { name: 'notes', type: 'textarea', admin: { position: 'sidebar' } },
            ],
            admin: {
              edit: { component: { tag: 'ecms-booking-form', props: { steps: 3 } } },
            },
          },
          { slug: 'notes', fields: [{ name: 'title', type: 'text' }] },
        ],
        globals: [
          {
            slug: 'site',
            fields: [{ name: 'name', type: 'text' }],
            admin: { edit: { component: 'ecms-site-form' } },
          },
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
    expect(schema.collections.find((c) => c.slug === 'bookings')?.editComponent).toEqual({
      tag: 'ecms-booking-form',
      props: { steps: 3 },
    })
    expect(schema.collections.find((c) => c.slug === 'notes')?.editComponent).toBeUndefined()
    expect(schema.globals.find((g) => g.slug === 'site')?.editComponent).toEqual({
      tag: 'ecms-site-form',
    })
  })
})

describe('admin.edit.component in the config (#390)', () => {
  const issues = (admin: Record<string, unknown>) =>
    validateConfig({
      secret: SECRET,
      db: db(),
      collections: [
        { slug: 'bookings', fields: [{ name: 'guest', type: 'text' }], admin: admin as never },
      ],
      globals: [{ slug: 'site', fields: [{ name: 'guest', type: 'text' }], admin: admin as never }],
    }).map((i) => `${i.path}: ${i.message}`)

  it('takes a component from an admin module', () => {
    expect(issues({ edit: { component: 'ecms-booking-form' } })).toEqual([])
    expect(issues({ edit: { component: 'BookingForm' } })).toEqual([
      'collections.bookings.admin.edit.component: must be a custom element name: lowercase, with a "-" (got "BookingForm")',
      'globals.site.admin.edit.component: must be a custom element name: lowercase, with a "-" (got "BookingForm")',
    ])
  })

  it('is not set together with admin.layout, which it would hide', () => {
    expect(issues({ edit: { component: 'ecms-booking-form' }, layout: ['guest'] })).toEqual([
      'collections.bookings.admin.edit.component: replaces the form, so admin.layout would not show: set one of them',
      'globals.site.admin.edit.component: replaces the form, so admin.layout would not show: set one of them',
    ])
  })
})
