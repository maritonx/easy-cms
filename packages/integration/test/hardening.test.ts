import {
  createRestHandler,
  defineConfig,
  defineEmailProvider,
  type IntegrationConfig,
  type Logger,
  type RestHandler,
} from '@easy-cms/core'
import { multiTenantPlugin } from '@easy-cms/plugin-multi-tenant'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

/** What the review against ASVS 5.0 (#170) found, kept fixed. */
const PASSWORD = 'a-long-test-pass'

let cms: Awaited<ReturnType<typeof open>>
let handle: RestHandler

async function call(path: string, init: RequestInit & { token?: string } = {}) {
  const { token, ...rest } = init
  const json = typeof rest.body === 'string'
  const response = await handle(
    new Request(`http://cms.test/api/cms${path}`, {
      ...rest,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(json ? { 'content-type': 'application/json' } : {}),
        ...(rest.headers as Record<string, string>),
      },
    }),
  )
  const text = await response.text()
  return {
    status: response.status,
    body: (text.startsWith('{') ? JSON.parse(text) : text) as Record<string, any>,
  }
}
const start = async (config: Parameters<typeof open>[0], logger?: Logger) => {
  cms = await open(config)
  if (logger) Object.assign(cms, { logger })
  handle = createRestHandler(cms, { getClientIp: (r) => r.headers.get('x-test-ip') ?? undefined })
}
const user = (email: string, role = 'admin', more = {}) =>
  cms.create('users', { email, password: PASSWORD, role, ...more } as never)
const login = async (email: string) => (await cms.auth.login({ email, password: PASSWORD })).token

/** A body that says whether anyone read it. */
function watched(type: string) {
  let read = false
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        read = true
        controller.enqueue(new Uint8Array(1024))
        controller.close()
      },
    },
    { highWaterMark: 0 },
  )
  return {
    init: {
      method: 'POST',
      body,
      duplex: 'half',
      headers: { 'content-type': type },
    } as RequestInit,
    read: () => read,
  }
}

describe('uploads', () => {
  const PNG = Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    ),
    (c) => c.charCodeAt(0),
  )
  const media = (create?: (args: { user: unknown; data?: Record<string, unknown> }) => boolean) =>
    defineConfig({
      secret: SECRET,
      db: db(),
      collections: [
        {
          slug: 'media',
          ...(create ? { access: { create } } : {}),
          fields: [
            { name: 'credit', type: 'text' },
            {
              name: 'license',
              type: 'text',
              access: { create: ({ user }) => user?.role === 'admin' },
            },
          ],
        },
      ],
    })

  it("doesn't read a visitor's file before refusing it", async () => {
    await start(media())
    const { init, read } = watched('multipart/form-data; boundary=x')
    expect((await call('/media', init)).status).toBe(401)
    expect(read()).toBe(false)
  })

  it('leaves access that looks at the data to the upload itself', async () => {
    await start(media(({ data }) => data?.credit === 'me'))
    const send = (credit: string) => {
      const form = new FormData()
      form.set('file', new File([PNG], 'a.png'))
      form.set('credit', credit)
      return call('/media', { method: 'POST', body: form })
    }
    expect((await send('me')).status).toBe(201)
    expect((await send('you')).status).toBe(401)
  })

  it('keeps out fields the uploader may not set', async () => {
    await start(media())
    const editor = await user('ed@x.test', 'editor')
    const file = { data: PNG, name: 'a.png' }
    const values = { credit: 'Ed', license: 'free' }
    const as = async (u: unknown) =>
      cms.upload(file, values, { user: u as never, overrideAccess: false })
    expect(await as(editor)).toMatchObject({ credit: 'Ed', license: null })
    expect(await as(await user('boss@x.test'))).toMatchObject({ license: 'free' })
    expect(await cms.upload(file, values)).toMatchObject({ license: 'free' })
  })
})

describe("an email provider's webhook", () => {
  it("doesn't read a body without a connection's token", async () => {
    const provider = defineEmailProvider({
      id: 'mailer',
      label: 'Mailer',
      fields: [{ name: 'key', secret: true, required: true }],
      create: () => ({ name: 'mailer', send: async () => ({}) }) as never,
      events: () => [],
    } as never)
    await start(
      defineConfig({ secret: SECRET, db: db(), integrations: [provider], collections: [] }),
    )
    const { init, read } = watched('application/json')
    expect((await call('/admin/integrations/mailer/webhook/wrong', init)).status).toBe(403)
    expect(read()).toBe(false)
  })
})

describe('sign-in limits', () => {
  beforeEach(() =>
    start(
      defineConfig({
        secret: SECRET,
        db: db(),
        auth: { maxLoginAttempts: 2 },
        collections: [],
      }),
    ),
  )
  const attempt = (email: string, ip: string, password = 'wrong-password') =>
    cms.auth.login({ email, password, ip }).then(
      () => 'in',
      (error: Error) => error.name,
    )

  it('counts attempts made at the same time', async () => {
    await user('ann@x.test')
    const results = await Promise.all(
      Array.from({ length: 8 }, () => attempt('ann@x.test', '203.0.113.1')),
    )
    expect(results.filter((r) => r === 'UnauthorizedError').length).toBeLessThanOrEqual(2)
  })

  it('counts only the attempts whose password was checked', async () => {
    await user('ann@x.test')
    const burst = (password?: string) =>
      Promise.all(Array.from({ length: 8 }, () => attempt('ann@x.test', '203.0.113.1', password)))
    const counted = () =>
      cms.db.count({
        collection: 'login-attempts',
        where: { key: { equals: 'ann@x.test|203.0.113.1' } },
      })
    // More at once than the limit: refused, but the next one with the right password gets in.
    expect(await burst(PASSWORD)).toContain('TooManyRequestsError')
    expect(await counted()).toBe(0)
    expect(await attempt('ann@x.test', '203.0.113.1', PASSWORD)).toBe('in')
    // Wrong passwords that were checked stay counted.
    const wrong = (await burst()).filter((r) => r === 'UnauthorizedError').length
    expect(await counted()).toBe(wrong)
    for (let i = wrong; i < 2; i++) await attempt('ann@x.test', '203.0.113.1')
    expect(await attempt('ann@x.test', '203.0.113.1', PASSWORD)).toBe('TooManyRequestsError')
  })

  it('counts an IPv6 network as one client', async () => {
    await user('ann@x.test')
    await attempt('ann@x.test', '2001:db8:1:2::1')
    await attempt('ann@x.test', '2001:db8:1:2::2')
    expect(await attempt('ann@x.test', '2001:db8:1:2::3')).toBe('TooManyRequestsError')
    expect(await attempt('ann@x.test', '2001:db8:1:3::3')).toBe('UnauthorizedError')
  })

  /** Failed attempts already counted, as if made one by one. */
  const failed = async (key: string, times: number) => {
    const now = new Date().toISOString()
    for (let i = 0; i < times; i++)
      await cms.db.create({
        collection: 'login-attempts',
        data: { key, createdAt: now, updatedAt: now },
      })
  }

  it('stops one address trying many emails', async () => {
    await attempt('a@x.test', '203.0.113.1')
    const { docs } = await cms.db.find({
      collection: 'login-attempts',
      sort: [],
      limit: 0,
      page: 1,
    })
    const key = docs.map((d) => String(d.key)).find((k) => k.startsWith('login-from'))
    await failed(key as string, 40)
    expect(await attempt('b@x.test', '203.0.113.1')).toBe('TooManyRequestsError')
    expect(await attempt('b@x.test', '203.0.113.2')).toBe('UnauthorizedError')
  })

  it('gives an email tried from everywhere one attempt per address, and lets its owner in', async () => {
    await user('ann@x.test')
    await failed('login-to:ann@x.test', 40)
    expect(await attempt('ann@x.test', '203.0.113.1')).toBe('UnauthorizedError')
    expect(await attempt('ann@x.test', '203.0.113.1', PASSWORD)).toBe('TooManyRequestsError')
    expect(await attempt('ann@x.test', '203.0.113.2', PASSWORD)).toBe('in')
    // The right password is no failure: again, as often as they like.
    expect(await attempt('ann@x.test', '203.0.113.2', PASSWORD)).toBe('in')
  })
})

describe('password links', () => {
  it('stop working when the email of the account changes', async () => {
    const sent: { text: string }[] = []
    await start(
      defineConfig({
        secret: SECRET,
        db: db(),
        serverURL: 'http://cms.test',
        email: {
          name: 'test',
          from: 'cms@x.test',
          send: async (m: { text: string }) => {
            sent.push(m)
          },
        } as never,
        collections: [],
      }),
    )
    const ann = await user('ann@old.test')
    await cms.auth.sendPasswordLink(ann.id)
    const token = /token=([^\s&"]+)/.exec(sent.at(-1)?.text ?? '')?.[1] as string
    expect(await cms.auth.checkPasswordToken(token)).not.toBeNull()
    await cms.update('users', ann.id, { email: 'ann@new.test' } as never)
    expect(await cms.auth.checkPasswordToken(token)).toBeNull()
    await expect(cms.auth.resetPassword({ token, password: 'another-long-pass' })).rejects.toThrow()
  })
})

describe('state machines', () => {
  const orders = {
    slug: 'orders',
    fields: [
      { name: 'title', type: 'text' },
      {
        name: 'cost',
        type: 'number',
        access: { read: ({ user }: any) => user?.role === 'admin' },
      },
    ],
    stateMachine: {
      initial: 'open',
      states: { open: {}, closed: {} },
      transitions: {
        close: {
          from: 'open',
          to: 'closed',
          access: ({ user }: any) => user !== null,
          fields: [{ name: 'why', type: 'text' }],
        },
      },
    },
  }

  it("answers with the caller's view, and tells visitors no names", async () => {
    await start(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [{ ...orders, access: { read: () => true } }] as never,
      }),
    )
    await user('boss@x.test')
    await user('ed@x.test', 'editor')
    const doc = await cms.create('orders' as never, { title: 'A', cost: 7 } as never)
    const token = await login('ed@x.test')
    const id = (doc as { id: number }).id
    const closed = await call(`/orders/${id}/transitions/close`, {
      method: 'POST',
      token,
      body: JSON.stringify({ input: { why: 'late' } }),
    })
    expect(closed.status).toBe(200)
    expect(closed.body).toMatchObject({ title: 'A', state: 'closed' })
    expect(closed.body).not.toHaveProperty('cost')

    const visitor = await call(`/orders/${id}/transitions`)
    expect(visitor.body.docs[0]).toMatchObject({
      transition: 'close',
      to: 'closed',
      user: null,
      userName: null,
      input: null,
    })
    const staff = await call(`/orders/${id}/transitions`, { token })
    expect(staff.body.docs[0]).toMatchObject({ userName: 'ed@x.test', input: { why: 'late' } })
  })

  it('needs a key that may update, for transitions and actions with their own access', async () => {
    await start(
      defineConfig({
        secret: SECRET,
        db: db(),
        apiKeys: true,
        collections: [
          {
            ...orders,
            actions: [{ name: 'touch', label: 'Touch', access: () => true, run: async () => {} }],
          },
        ] as never,
      }),
    )
    const boss = await user('boss@x.test')
    const key = async (operations: string[]) =>
      (
        await cms.createApiKey(
          {
            name: operations.join(),
            permissions: { collections: { orders: operations } },
            user: boss.id,
          } as never,
          { user: boss as never },
        )
      ).key
    const doc = (await cms.create('orders' as never, { title: 'A' } as never)) as { id: number }
    const post = (path: string, token: string) =>
      call(`/orders/${doc.id}/${path}`, { method: 'POST', token, body: '{}' })
    const reader = await key(['read'])
    expect((await post('transitions/close', reader)).status).toBe(403)
    expect((await post('actions/touch', reader)).status).toBe(403)
    const writer = await key(['read', 'update'])
    expect((await post('actions/touch', writer)).status).toBe(200)
    expect((await post('transitions/close', writer)).status).toBe(200)
  })

  it("doesn't reach another tenant's document", async () => {
    await start(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [orders] as never,
        plugins: [multiTenantPlugin({ collections: ['orders'] } as never)],
      }),
    )
    const [a, b] = (await Promise.all(
      ['a', 'b'].map((slug) => cms.create('tenants' as never, { name: slug, slug } as never)),
    )) as unknown as { id: number }[]
    await user('ed@x.test', 'editor', { tenants: [{ tenant: a?.id, role: 'editor' }] })
    const doc = (await cms.create('orders' as never, { title: 'B', tenant: b?.id } as never)) as {
      id: number
    }
    const answer = await call(`/orders/${doc.id}/transitions/close`, {
      method: 'POST',
      token: await login('ed@x.test'),
      body: '{}',
      headers: { 'x-tenant': 'a' },
    })
    expect([403, 404]).toContain(answer.status)
    expect(await cms.db.findById({ collection: 'orders', id: doc.id })).toMatchObject({
      state: 'open',
    })
  })
})

describe('the log', () => {
  it("leaves out a failed query's values", async () => {
    const lines: string[] = []
    const write = (message: string, details?: { error?: unknown }) =>
      void lines.push(`${message} ${String((details?.error as Error | undefined)?.name ?? '')}`)
    await start(
      defineConfig({
        secret: SECRET,
        db: db(),
        collections: [
          {
            slug: 'posts',
            access: { read: () => true },
            fields: [{ name: 'title', type: 'text' }],
          },
        ],
      }),
      { info: write, warn: write, error: write },
    )
    const find = cms.db.find
    cms.db.find = async () => {
      throw new Error('Failed query: select * from posts where title = ?\nparams: hunter2')
    }
    expect((await call('/posts')).status).toBe(500)
    cms.db.find = find
    expect(lines.join('\n')).toContain('Failed query: select')
    expect(lines.join('\n')).not.toContain('hunter2')
  })
})

describe('connections', () => {
  const asked: Record<string, string>[] = []
  const server: IntegrationConfig = {
    id: 'server',
    label: 'Server',
    category: 'automation',
    kind: 'fields',
    fields: [
      { name: 'url', type: 'url', required: true },
      { name: 'token', secret: true, required: true },
      {
        name: 'model',
        lookup: (values) => {
          asked.push({ ...values })
          return []
        },
      },
    ],
  }

  it('sends a stored secret only where it went before', async () => {
    await start(defineConfig({ secret: SECRET, db: db(), integrations: [server], collections: [] }))
    const boss = (await user('boss@x.test')) as never
    const { id } = await cms.integrations.connect(
      'server',
      { name: 'Main', values: { url: 'https://good.test', token: 'secret-1' } },
      boss,
    )
    const moved = { url: 'https://evil.test' }
    await expect(
      cms.integrations.lookup('server', 'model', { connection: id, values: moved }, boss),
    ).rejects.toMatchObject({ errors: [{ field: 'token' }] })
    await expect(
      cms.integrations.update('server', id, { values: moved }, boss),
    ).rejects.toMatchObject({ errors: [{ field: 'token' }] })
    expect(asked).toEqual([])

    // The same address, another field, or the secret typed again: fine.
    await cms.integrations.update(
      'server',
      id,
      { values: { url: 'https://good.test', model: 'm' } },
      boss,
    )
    await cms.integrations.update('server', id, { values: { ...moved, token: 'secret-2' } }, boss)
    await cms.integrations.lookup('server', 'model', { connection: id, values: {} }, boss)
    expect(asked).toEqual([{ url: 'https://evil.test', token: 'secret-2', model: 'm' }])
  })
})

describe('a preview link made with an API key', () => {
  it('shows only what the key may read, and stops with the key', async () => {
    await start(
      defineConfig({
        secret: SECRET,
        db: db(),
        apiKeys: true,
        collections: [
          { slug: 'notes', fields: [{ name: 'title', type: 'text' }] },
          {
            slug: 'posts',
            drafts: true,
            fields: [{ name: 'note', type: 'relationship', to: 'notes' }],
          },
        ],
      }),
    )
    const boss = await user('boss@x.test')
    const { key, doc } = await cms.createApiKey(
      {
        name: 'k',
        permissions: { collections: { posts: ['read'] } },
        user: boss.id,
      } as never,
      { user: boss as never },
    )
    const note = await cms.create('notes' as never, { title: 'internal' } as never)
    const post = (await cms.create(
      'posts' as never,
      { note: (note as { id: number }).id } as never,
    )) as { id: number }
    const open = (as: never) => {
      const token = cms.createPreviewToken({ collection: 'posts', id: post.id }, { user: as })
      return call(`/posts/${post.id}?draft=true&preview=${encodeURIComponent(token)}`)
    }
    expect((await open(boss as never)).body.note).toMatchObject({ title: 'internal' })
    const withKey = (await cms.auth.verify(key)) as never
    expect((await open(withKey)).body.note).not.toMatchObject({ title: 'internal' })
    await cms.delete('api-keys' as never, (doc as { id: number }).id)
    expect((await open(withKey)).status).toBe(401)
  })
})
