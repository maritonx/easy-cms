import {
  type AdminSchema,
  ConfigError,
  createRestHandler,
  defineConfig,
  resolveConfig,
} from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

describe('the board (#512)', () => {
  it('tells the admin its column field, and the transitions behind each action', async () => {
    const cms = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [
          {
            slug: 'expenses',
            admin: {
              board: { groupBy: 'state', fields: ['amount'] },
              views: [{ id: 'board', label: 'Board', board: true }],
            },
            fields: [{ name: 'amount', type: 'number' }],
            stateMachine: {
              initial: 'draft',
              states: { draft: {}, pending: {}, approved: {} },
              transitions: {
                submit: { from: 'draft', to: 'pending' },
                'send-back': { from: ['pending', 'approved'], to: 'draft' },
              },
            },
            actions: [{ name: 'export', label: 'Export', run: () => {} }],
          },
        ],
      }),
    )
    await cms.create('users', {
      email: 'admin@x.test',
      password: 'a-long-test-pass',
      role: 'admin',
    } as never)
    const { token } = await cms.auth.login({ email: 'admin@x.test', password: 'a-long-test-pass' })
    const schema = (await (
      await createRestHandler(cms)(
        new Request('http://cms.test/api/cms/admin/ui/schema', {
          headers: { authorization: `Bearer ${token}` },
        }),
      )
    ).json()) as AdminSchema
    const expenses = schema.collections.find((c) => c.slug === 'expenses')
    expect(expenses?.board).toEqual({ groupBy: 'state', fields: ['amount'] })
    expect(expenses?.views?.[0]).toMatchObject({ id: 'board', board: true })
    expect(
      Object.fromEntries((expenses?.actions ?? []).map((a) => [a.name, a.transition ?? null])),
    ).toEqual({
      export: null,
      submit: { from: ['draft'], to: 'pending' },
      'send-back': { from: ['pending', 'approved'], to: 'draft' },
    })
    await cms.destroy()
  })

  it('says what is wrong with a board when the config loads', async () => {
    const withBoard = (admin: unknown, fields: unknown[] = [], extra: object = {}) =>
      resolveConfig(
        defineConfig({
          secret: SECRET,
          db: db(),
          collections: [
            {
              slug: 'tasks',
              admin: admin as never,
              fields: [
                { name: 'title', type: 'text' },
                { name: 'tags', type: 'select', options: ['a', 'b'], hasMany: true },
                ...(fields as never[]),
              ],
              ...extra,
            },
          ],
        }),
      )
    const cases: [unknown, RegExp][] = [
      [{ board: { groupBy: 'title' } }, /groupBy.*top-level select field/],
      [{ board: { groupBy: 'tags' } }, /groupBy.*one value/],
      [{ board: { groupBy: 'state' } }, /groupBy/],
      [{ board: { groupBy: 'title', fields: ['nope'] } }, /no top-level field named "nope"/],
      [{ views: [{ id: 'b', label: 'B', board: true }] }, /needs admin\.board/],
    ]
    for (const [admin, message] of cases) {
      const attempt = withBoard(admin)
      await expect(attempt).rejects.toThrow(ConfigError)
      await expect(attempt).rejects.toThrow(message)
    }
    // The state machine's field, which Easy CMS adds, is fine.
    await expect(
      withBoard({ board: { groupBy: 'state' } }, [], {
        stateMachine: {
          initial: 'a',
          states: { a: {}, b: {} },
          transitions: { go: { from: 'a', to: 'b' } },
        },
      }),
    ).resolves.toBeDefined()
  })
})
