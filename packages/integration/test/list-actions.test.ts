import {
  ActionError,
  type AdminSchema,
  createRestHandler,
  defineConfig,
  type RestHandler,
} from '@easy-cms/core'
import { validateConfig } from '@easy-cms/core/internal'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

/** List actions (#508): buttons above a list that run code on the collection, with its filter. */
const ran: { where: unknown; input: unknown; user: string; seen: number }[] = []

const config = (rbac = false) =>
  defineConfig({
    secret: SECRET,
    db: db(),
    audit: true,
    ...(rbac ? { auth: { rbac: true, roles: ['admin', 'editor'] } } : {}),
    collections: [
      {
        slug: 'orders',
        access: {
          read: () => true,
          create: () => true,
          // Editors may change orders that aren't locked; admins any.
          update: ({ user }) =>
            user?.role === 'admin' ? true : user ? { locked: { equals: false } } : false,
        },
        fields: [
          { name: 'title', type: 'text' },
          { name: 'status', type: 'select', options: ['new', 'sent'] },
          { name: 'locked', type: 'boolean', defaultValue: false },
        ],
        admin: {
          list: { header: ['ecms-order-filter'] },
          edit: { header: [{ tag: 'ecms-order-tools', props: { compact: true } }] },
        },
        listActions: [
          {
            name: 'sync',
            label: { en: 'Sync now', th: 'ซิงก์ตอนนี้' },
            primary: true,
            default: 'editors',
            run: async ({ cms, user, where, input }) => {
              const seen = await cms.count('orders', { where, user, overrideAccess: false })
              ran.push({ where, input, user: user.email, seen })
              return { message: `Synced ${seen}` }
            },
          },
          {
            name: 'report',
            label: 'Email a report',
            confirm: { text: 'Send it now?' },
            fields: [{ name: 'to', type: 'email', required: true }],
            access: ({ user }) => user.role === 'admin',
            run: ({ input }) => ({ open: `https://reports.example/${String(input.to)}` }),
          },
          {
            name: 'rebuild',
            label: 'Rebuild',
            when: () => false,
            run: () => undefined,
          },
          {
            name: 'fail',
            label: 'Fail',
            run: ({ where }) => {
              if (Object.keys(where).length) throw new ActionError('Not with a filter')
              throw new Error('provider exploded')
            },
          },
        ],
      },
      {
        slug: 'logs',
        access: { read: () => true, update: () => false },
        fields: [{ name: 'line', type: 'text' }],
        listActions: [{ name: 'purge', label: 'Purge', run: () => ({ message: 'Purged' }) }],
      },
    ],
    globals: [
      {
        slug: 'settings',
        fields: [{ name: 'name', type: 'text' }],
        admin: { edit: { header: ['ecms-settings-tools'] } },
      },
    ],
  })

const BASE = 'http://cms.test/api/cms'
let cms: Awaited<ReturnType<typeof open>>
let handle: RestHandler
const token: Record<string, string> = {}

function call(path: string, who: string | null, method = 'GET', body?: unknown) {
  return handle(
    new Request(`${BASE}${path}`, {
      method,
      headers: {
        ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  )
}
const json = async (response: Response | Promise<Response>) =>
  (await (await response).json()) as Record<string, any>

async function setup(rbac = false) {
  ran.length = 0
  cms = await open(config(rbac))
  handle = createRestHandler(cms)
  for (const [email, role] of [
    ['admin@x.co', 'admin'],
    ['editor@x.co', 'editor'],
  ] as const) {
    await cms.create('users', { email, password: 'password123', role })
    token[role] = (await cms.auth.login({ email, password: 'password123' })).token
  }
  for (const [title, status] of [
    ['A', 'new'],
    ['B', 'new'],
    ['C', 'sent'],
  ])
    await cms.create('orders', { title, status })
}

describe('list actions (#508)', () => {
  beforeEach(() => setup())

  it('runs once with the list’s filter, says what it did, and is audited', async () => {
    const res = await call('/orders/list-actions/sync', 'editor', 'POST', {
      where: { status: { equals: 'new' } },
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: 'Synced 2' })
    expect(ran).toEqual([
      { where: { status: { equals: 'new' } }, input: {}, user: 'editor@x.co', seen: 2 },
    ])
    // No filter: `{}`.
    expect(await json(call('/orders/list-actions/sync', 'admin', 'POST'))).toEqual({
      message: 'Synced 3',
    })
    expect(ran[1]?.where).toEqual({})
    const { docs } = await cms.db.find({
      collection: 'audit-logs',
      where: { action: { equals: 'action.sync' } },
      sort: ['createdAt'],
      limit: 0,
      page: 1,
    })
    expect(docs).toHaveLength(2)
    expect(docs[0]?.target).toBe('orders')
    const detail = docs[0]?.detail
    expect(typeof detail === 'string' ? JSON.parse(detail) : detail).toEqual({
      where: { status: { equals: 'new' } },
      input: {},
      message: 'Synced 2',
    })
  })

  it('checks the form, who may, and when it applies', async () => {
    const report = '/orders/list-actions/report'
    // The form.
    const bad = await call(report, 'admin', 'POST', { input: { to: 'nope' } })
    expect(bad.status).toBe(400)
    expect(await json(call(report, 'admin', 'POST', { input: { to: 'a@x.co' } }))).toEqual({
      open: 'https://reports.example/a@x.co',
    })
    // `access`, the default (update access without a document), and no user.
    expect((await call(report, 'editor', 'POST', { input: { to: 'a@x.co' } })).status).toBe(403)
    expect((await call('/logs/list-actions/purge', 'admin', 'POST')).status).toBe(403)
    expect((await call('/orders/list-actions/sync', null, 'POST')).status).toBe(401)
    // `when`.
    const rebuild = await call('/orders/list-actions/rebuild', 'admin', 'POST')
    expect(rebuild.status).toBe(400)
    // Unknown, the wrong method, a `where` that isn't an object.
    expect((await call('/orders/list-actions/nope', 'admin', 'POST')).status).toBe(404)
    expect((await call('/orders/list-actions/sync', 'admin')).status).toBe(405)
    expect(
      (await call('/orders/list-actions/sync', 'admin', 'POST', { where: ['status'] })).status,
    ).toBe(400)
    expect(ran).toEqual([])
  })

  it('shows an action’s own refusal, and hides other errors behind a general one', async () => {
    const refused = await call('/orders/list-actions/fail', 'admin', 'POST', {
      where: { status: { equals: 'new' } },
    })
    expect(refused.status).toBe(400)
    expect((await json(refused)).errors[0].message).toBe('Not with a filter')
    const failed = await call('/orders/list-actions/fail', 'admin', 'POST')
    expect(failed.status).toBe(500)
    expect((await json(failed)).errors[0].message).toBe('The action failed: see the server log')
  })

  it('gives the admin the list actions each user may press, and the header components', async () => {
    const admin = (await json(call('/admin/ui/schema', 'admin'))) as unknown as AdminSchema
    const orders = admin.collections.find((c) => c.slug === 'orders')
    expect(orders?.listActions?.map((a) => a.name)).toEqual(['sync', 'report', 'fail'])
    expect(orders?.listActions?.[0]).toEqual({
      name: 'sync',
      label: { en: 'Sync now', th: 'ซิงก์ตอนนี้' },
      primary: true,
    })
    expect(orders?.listActions?.[1]).toMatchObject({
      confirm: { text: 'Send it now?' },
      fields: [{ name: 'to', type: 'email' }],
    })
    expect(orders?.listHeader).toEqual([{ tag: 'ecms-order-filter' }])
    expect(orders?.editHeader).toEqual([{ tag: 'ecms-order-tools', props: { compact: true } }])
    expect(admin.globals.find((g) => g.slug === 'settings')?.editHeader).toEqual([
      { tag: 'ecms-settings-tools' },
    ])
    // The editor may not press `report`; nobody may purge logs.
    const editor = (await json(call('/admin/ui/schema', 'editor'))) as unknown as AdminSchema
    expect(
      editor.collections.find((c) => c.slug === 'orders')?.listActions?.map((a) => a.name),
    ).toEqual(['sync', 'fail'])
    expect(editor.collections.find((c) => c.slug === 'logs')?.listActions).toBeUndefined()
  })

  it('runs from code with cms.runListAction', async () => {
    const [first] = (await cms.find('users', { where: { role: { equals: 'admin' } } })).docs
    const admin = { id: first?.id as number, email: 'admin@x.co', role: 'admin' }
    expect(
      await cms.runListAction('orders', 'sync', {
        user: admin,
        where: { status: { equals: 'sent' } },
      }),
    ).toEqual({ message: 'Synced 1' })
    await expect(
      cms.runListAction('orders', 'report', { user: admin, input: {} }),
    ).rejects.toThrow()
  })
})

describe('list actions with roles', () => {
  beforeEach(() => setup(true))

  it('makes admins list actions rights of their own, and lets editors ones follow update', async () => {
    const roles = await json(call('/admin/roles', 'admin'))
    const orders = roles.collections.find((c: { slug: string }) => c.slug === 'orders')
    // `sync` is for editors: not a right of its own.
    expect(orders.actions.map((a: { name: string }) => a.name)).toEqual([
      'report',
      'rebuild',
      'fail',
    ])
    const editor = roles.roles.find((r: { key: string }) => r.key === 'editor')
    await call(`/admin/roles/${editor.id}`, 'admin', 'PATCH', {
      permissions: { collections: { orders: ['read', 'update'] } },
    })
    expect((await call('/orders/list-actions/sync', 'editor', 'POST')).status).toBe(200)
    expect((await call('/orders/list-actions/fail', 'editor', 'POST')).status).toBe(403)
    await call(`/admin/roles/${editor.id}`, 'admin', 'PATCH', {
      permissions: {
        collections: { orders: ['read', 'update'] },
        actions: { orders: ['fail'] },
      },
    })
    expect((await call('/orders/list-actions/fail', 'editor', 'POST')).status).toBe(500)
  })
})

describe('list actions and header components in the config (#508)', () => {
  const base = {
    slug: 'orders',
    fields: [{ name: 'title', type: 'text' as const }],
  }
  const issues = (collection: Record<string, unknown>) =>
    validateConfig({ secret: SECRET, db: db(), collections: [collection as never] }).map(
      (i) => `${i.path}: ${i.message}`,
    )

  it('takes list actions with names of their own, without places', () => {
    expect(
      issues({
        ...base,
        actions: [{ name: 'sync', label: 'Sync', run: () => undefined }],
        listActions: [
          { name: 'sync', label: 'Sync all', run: () => undefined },
          { name: 'Bad Name', label: 'x', run: () => undefined },
          { name: 'placed', label: 'x', on: ['row'], run: () => undefined },
          { name: 'norun', label: 'x' },
        ],
      }),
    ).toEqual([
      `collections.orders.listActions.sync.name: "sync" is also an action's name`,
      'collections.orders.listActions.Bad Name.name: must be lowercase letters, digits and "-", starting with a letter',
      'collections.orders.listActions.placed.on: a list action has no places: it is drawn above the list',
      'collections.orders.listActions.norun.run: must be a function',
    ])
  })

  it('takes components from admin modules in the list’s and the edit page’s header', () => {
    expect(
      issues({
        ...base,
        admin: { list: { header: ['ecms-ok', 'Not A Tag'] }, edit: { header: 'ecms-x' } },
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('collections.orders.admin.list.header[1]'),
        expect.stringContaining('collections.orders.admin.edit.header: must be an array'),
      ]),
    )
    expect(
      issues({ ...base, admin: { list: { header: ['ecms-ok'] }, edit: { header: ['ecms-x'] } } }),
    ).toEqual([])
  })
})
