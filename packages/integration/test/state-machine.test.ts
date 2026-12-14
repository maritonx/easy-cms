import { ConfigError, createRestHandler, defineConfig, resolveConfig } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

const effects: string[] = []
let failEffects = 0

const config = defineConfig({
  secret: SECRET,
  db: db(),
  collections: [
    {
      slug: 'expenses',
      access: { read: () => true, create: () => true, update: () => true },
      fields: [
        { name: 'title', type: 'text' },
        { name: 'amount', type: 'number' },
        { name: 'note', type: 'text' },
        { name: 'approvedBy', type: 'text' },
        { name: 'reason', type: 'text' },
      ],
      stateMachine: {
        initial: 'draft',
        states: {
          draft: {},
          pending: { lock: ['amount'] },
          approved: { lock: true },
          paid: { lock: true },
          refunded: { lock: true, final: true },
        },
        transitions: {
          submit: { from: 'draft', to: 'pending', requires: ['amount', 'title'] },
          'send-back': { from: 'pending', to: 'draft' },
          approve: {
            from: 'pending',
            to: 'approved',
            access: ({ user }) => user?.role === 'admin',
            guard: ({ doc }) => (doc.amount as number) < 50000 || 'Over 50,000 needs the CFO',
            before: ({ user }) => ({ approvedBy: user?.email ?? 'system' }),
          },
          pay: {
            from: 'approved',
            to: 'paid',
            effect: async ({ doc, previousState, state }) => {
              if (failEffects > 0) {
                failEffects--
                throw new Error('mail server down')
              }
              effects.push(`${doc.id}:${previousState}->${state}`)
            },
          },
          refund: {
            from: ['paid'],
            to: 'refunded',
            fields: [{ name: 'why', type: 'text', required: true }],
            before: ({ input }) => ({ reason: input.why as string }),
          },
        },
      },
    },
  ],
})

async function setup() {
  const cms = await open(config)
  const admin = await cms.create('users', {
    email: 'boss@x.test',
    password: 'a-long-test-pass',
    role: 'admin',
  } as never)
  const editor = await cms.create('users', {
    email: 'ed@x.test',
    password: 'a-long-test-pass',
    role: 'editor',
  } as never)
  return { cms, admin: admin as never, editor: editor as never }
}

describe('state machines (ADR-0076)', () => {
  it('starts new documents in the initial state and moves them through transitions', async () => {
    const { cms, admin } = await setup()
    const doc = await cms.create('expenses', { title: 'Taxi', amount: 300 })
    expect(doc.state).toBe('draft')
    expect((await cms.transition('expenses', doc.id, 'submit')).state).toBe('pending')
    const approved = await cms.transition('expenses', doc.id, 'approve', { user: admin })
    expect(approved).toMatchObject({ state: 'approved', approvedBy: 'boss@x.test' })
    const history = await cms.transitionHistory('expenses', doc.id)
    expect(history.map((h) => [h.transition, h.from, h.to, h.userName])).toEqual([
      ['approve', 'pending', 'approved', 'boss@x.test'],
      ['submit', 'draft', 'pending', null],
    ])
    await cms.destroy()
  })

  it('refuses transitions from another state, without access, or when not ready', async () => {
    const { cms, editor } = await setup()
    const doc = await cms.create('expenses', { title: 'Hotel' })
    await expect(cms.transition('expenses', doc.id, 'approve')).rejects.toMatchObject({
      status: 409,
    })
    await expect(cms.transition('expenses', doc.id, 'submit')).rejects.toThrow(
      'Fill in amount first',
    )
    await cms.update('expenses', doc.id, { amount: 90000 })
    await cms.transition('expenses', doc.id, 'submit')
    await expect(
      cms.transition('expenses', doc.id, 'approve', { user: editor }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(cms.transition('expenses', doc.id, 'approve')).rejects.toThrow(
      'Over 50,000 needs the CFO',
    )
    await expect(cms.transition('expenses', doc.id, 'nope' as never)).rejects.toMatchObject({
      status: 404,
    })
    expect((await cms.findById('expenses', doc.id))?.state).toBe('pending')
    await cms.destroy()
  })

  it('lets one of two concurrent transitions win', async () => {
    const { cms } = await setup()
    const doc = await cms.create('expenses', { title: 'Lunch', amount: 100 })
    const results = await Promise.allSettled([
      cms.transition('expenses', doc.id, 'submit'),
      cms.transition('expenses', doc.id, 'submit'),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(failed.reason).toMatchObject({ status: 409 })
    expect(await cms.transitionHistory('expenses', doc.id)).toHaveLength(1)
    await cms.destroy()
  })

  it('changes the state only through transitions, and keeps locked fields', async () => {
    const { cms, editor } = await setup()
    const as = { user: editor, overrideAccess: false }
    await expect(
      cms.create('expenses', { title: 'X', state: 'approved' } as never, as),
    ).rejects.toThrow(/starts as "draft"/)
    const doc = await cms.create('expenses', { title: 'Train', amount: 50 }, as)
    await expect(cms.update('expenses', doc.id, { state: 'paid' } as never, as)).rejects.toThrow(
      /changes only through a transition/,
    )
    // Sending the state it already has is fine (the admin sends the whole form).
    await cms.update('expenses', doc.id, { state: 'draft', note: 'ok' } as never, as)

    await cms.transition('expenses', doc.id, 'submit')
    await expect(cms.update('expenses', doc.id, { amount: 999 }, as)).rejects.toThrow(
      /can't change while "pending"/,
    )
    expect(await cms.update('expenses', doc.id, { note: 'still editable' }, as)).toMatchObject({
      note: 'still editable',
    })
    await cms.transition('expenses', doc.id, 'approve')
    await expect(cms.update('expenses', doc.id, { note: 'no' }, as)).rejects.toThrow(
      /can't change while "approved"/,
    )
    // Trusted code may.
    expect(await cms.update('expenses', doc.id, { note: 'fixed' })).toMatchObject({
      note: 'fixed',
    })
    expect(await cms.lockedFields('expenses', doc.id)).toBe(true)
    await cms.destroy()
  })

  it('runs effects after commit and retries them until they succeed', async () => {
    effects.length = 0
    failEffects = 1
    const { cms } = await setup()
    const doc = await cms.create('expenses', { title: 'Desk', amount: 1000 })
    await cms.transition('expenses', doc.id, 'submit')
    await cms.transition('expenses', doc.id, 'approve')
    await cms.transition('expenses', doc.id, 'pay')
    // The first attempt failed; the transition stands.
    expect((await cms.findById('expenses', doc.id))?.state).toBe('paid')
    expect(effects).toEqual([])
    expect((await cms.runJobs(new Date(Date.now() + 2 * 60_000))).effects).toEqual({
      ran: 1,
      failed: 0,
    })
    expect(effects).toEqual([`${doc.id}:approved->paid`])
    // Done: not run again.
    await cms.runJobs(new Date(Date.now() + 60 * 60_000))
    expect(effects).toHaveLength(1)

    await expect(cms.transition('expenses', doc.id, 'refund')).rejects.toThrow()
    const refunded = await cms.transition('expenses', doc.id, 'refund', {
      input: { why: 'Broken' },
    })
    expect(refunded).toMatchObject({ state: 'refunded', reason: 'Broken' })
    expect((await cms.transitionHistory('expenses', doc.id))[0]?.input).toEqual({ why: 'Broken' })
    await cms.destroy()
  })

  it('works over REST, as actions the admin shows, and in bulk', async () => {
    const { cms, admin, editor } = await setup()
    const handle = createRestHandler(cms)
    const session = async (user: { id: number }) => (await cms.auth.createSession(user.id)).token
    const call = async (token: string, method: string, path: string, body?: unknown) =>
      handle(
        new Request(`http://cms.test/api/cms${path}`, {
          method,
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
      )
    const editorToken = await session(editor as never)
    const adminToken = await session(admin as never)
    const doc = await cms.create('expenses', { title: 'Phone', amount: 70000 })

    const submitted = await call(editorToken, 'POST', `/expenses/${doc.id}/transitions/submit`)
    expect(submitted.status).toBe(200)
    expect(await submitted.json()).toMatchObject({ state: 'pending' })
    const denied = await call(editorToken, 'POST', `/expenses/${doc.id}/transitions/approve`)
    expect(denied.status).toBe(403)

    // The edit page's buttons: approve shows for the admin, greyed out with its reason.
    const access = await (
      await call(adminToken, 'GET', `/admin/ui/access/expenses/${doc.id}`)
    ).json()
    expect(access).toMatchObject({
      actions: ['send-back', 'approve'],
      disabled: { approve: 'Over 50,000 needs the CFO' },
      locked: ['amount'],
    })
    const editorAccess = (await (
      await call(editorToken, 'GET', `/admin/ui/access/expenses/${doc.id}`)
    ).json()) as { actions: string[] }
    expect(editorAccess.actions).toEqual(['send-back'])
    const pressed = await call(adminToken, 'POST', `/expenses/${doc.id}/actions/approve`, {})
    expect(pressed.status).toBe(400)
    expect(await pressed.json()).toMatchObject({
      errors: [{ message: 'Over 50,000 needs the CFO' }],
    })
    const back = await call(adminToken, 'POST', `/expenses/${doc.id}/actions/send-back`, {})
    expect(back.status).toBe(200)

    const history = (await (
      await call(editorToken, 'GET', `/expenses/${doc.id}/transitions`)
    ).json()) as { docs: { transition: string }[] }
    expect(history.docs.map((h) => h.transition)).toEqual(['send-back', 'submit'])

    // The edit page's diagram: the whole machine, for every role, with no code in it.
    type Schema = {
      collections: {
        slug: string
        stateGraph?: {
          initial: string
          states: { name: string }[]
          transitions: { name: string; access: boolean; guard: boolean }[]
        }
      }[]
    }
    const schema = (await (await call(editorToken, 'GET', '/admin/ui/schema')).json()) as Schema
    const graph = schema.collections.find((c) => c.slug === 'expenses')?.stateGraph
    expect(graph?.initial).toBe('draft')
    expect(graph?.states.map((s) => s.name)).toEqual([
      'draft',
      'pending',
      'approved',
      'paid',
      'refunded',
    ])
    expect(graph?.transitions.find((t) => t.name === 'approve')).toMatchObject({
      access: true,
      guard: true,
    })
    expect(schema.collections.find((c) => c.slug === 'users')?.stateGraph).toBeUndefined()
    await cms.destroy()
  })

  it('keeps the state on the live document when there are drafts', async () => {
    const cms = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [
          {
            slug: 'pages',
            drafts: true,
            versions: true,
            access: { read: () => true, create: () => true, update: () => true },
            fields: [{ name: 'title', type: 'text' }],
            stateMachine: {
              initial: 'writing',
              states: { writing: {}, review: {} },
              transitions: { review: { from: 'writing', to: 'review' } },
            },
          },
        ],
      }),
    )
    const page = await cms.create('pages', { title: 'Home', status: 'published' } as never)
    // A pending draft, then a transition on the live document.
    await cms.update('pages', page.id, { title: 'Home 2', status: 'draft' } as never)
    await cms.transition('pages', page.id, 'review')
    const draft = (await cms.findById('pages', page.id, { draft: true })) as Record<string, unknown>
    expect(draft).toMatchObject({ title: 'Home 2', state: 'review' })
    // Publishing the draft (with the state the edit page showed) keeps the state.
    const published = await cms.update(
      'pages',
      page.id,
      { ...draft, status: 'published' } as never,
      {
        overrideAccess: false,
        user: null,
      } as never,
    )
    expect(published).toMatchObject({ title: 'Home 2', state: 'review' })
    await cms.destroy()
  })

  it('counts documents saved before the state machine as in its initial state', async () => {
    const plain = defineConfig({
      secret: SECRET,
      db: db(),
      collections: [
        {
          slug: 'leads',
          access: { read: () => true, create: () => true, update: () => true },
          fields: [{ name: 'name', type: 'text' }],
        },
      ],
    })
    const first = await open(plain)
    const lead = await first.create('leads', { name: 'Ada' })
    await first.destroy()
    const second = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [
          {
            slug: 'leads',
            access: { read: () => true, create: () => true, update: () => true },
            fields: [{ name: 'name', type: 'text' }],
            stateMachine: {
              initial: 'new',
              states: { new: {}, won: {} },
              transitions: { win: { from: 'new', to: 'won' } },
            },
          },
        ],
      }),
      first.cwd,
    )
    expect(await second.findById('leads', lead.id)).toMatchObject({ state: 'new' })
    expect(await second.transition('leads', lead.id, 'win')).toMatchObject({ state: 'won' })
    await second.destroy()
  })

  it('moves a state field named status, without drafts', async () => {
    const cms = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [
          {
            slug: 'tickets',
            fields: [{ name: 'title', type: 'text' }],
            stateMachine: {
              field: 'status',
              initial: 'open',
              states: { open: {}, closed: {} },
              transitions: { close: { from: 'open', to: 'closed' } },
            },
          },
        ],
      }),
    )
    const ticket = await cms.create('tickets', { title: 'Printer' })
    expect(await cms.transition('tickets', ticket.id, 'close')).toMatchObject({ status: 'closed' })
    expect(await cms.findById('tickets', ticket.id)).toMatchObject({ status: 'closed' })
    await cms.destroy()
  })

  it('says what is wrong with a state machine when the config loads', async () => {
    const machine = (stateMachine: unknown, fields: unknown[] = []) =>
      resolveConfig(
        defineConfig({
          secret: SECRET,
          db: db(),
          collections: [
            {
              slug: 'docs',
              fields: [{ name: 'title', type: 'text' }, ...(fields as never[])],
              stateMachine: stateMachine as never,
            },
          ],
        }),
      )
    const states = { a: {}, b: { final: true } }
    const cases: [unknown, RegExp, unknown[]?][] = [
      [{ initial: 'x', states, transitions: {} }, /initial.*must be one of the states: a, b/],
      [{ initial: 'a', states, transitions: { go: { from: 'a', to: 'c' } } }, /go\.to/],
      [{ initial: 'a', states, transitions: { back: { from: 'b', to: 'a' } } }, /"b" is final/],
      [{ initial: 'a', states, transitions: { Go_On: { from: 'a', to: 'b' } } }, /transition name/],
      [
        { initial: 'a', states: { a: { lock: ['nope'] }, b: {} }, transitions: {} },
        /no field named "nope"/,
      ],
      [
        { initial: 'a', states, transitions: {} },
        /"state" is already a field/,
        [{ name: 'state', type: 'text' }],
      ],
    ]
    for (const [stateMachine, message, fields] of cases) {
      const attempt = machine(stateMachine, fields)
      await expect(attempt).rejects.toThrow(ConfigError)
      await expect(attempt).rejects.toThrow(message)
    }
  })
})
