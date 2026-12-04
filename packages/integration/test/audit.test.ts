import { createHmac } from 'node:crypto'
import {
  type AdminRoles,
  type AdminStatus,
  type AuditPage,
  type AuditVerification,
  createRestHandler,
  defineConfig,
  type RestHandler,
} from '@easy-cms/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db, open, rawQuery, SECRET, SQLITE, table, tempProject } from './helpers.js'

/** The audit log (`audit`): who changed what and when, sign-ins, admin actions. */
let cms: Awaited<ReturnType<typeof open>>
let cwd: string
let handle: RestHandler
const tokens: Record<string, Record<string, string>> = {}

const config = () =>
  defineConfig({
    secret: SECRET,
    db: db(),
    audit: { failedLogins: 3 },
    auth: { rbac: true },
    collections: [
      {
        slug: 'posts',
        drafts: true,
        schedule: true,
        useAsTitle: 'title',
        access: { read: () => true },
        fields: [
          { name: 'title', type: 'text' },
          { name: 'views', type: 'number' },
          { name: 'body', type: 'json' },
        ],
      },
    ],
    globals: [{ slug: 'site', fields: [{ name: 'name', type: 'text' }] }],
  })

const call = (path: string, method = 'GET', as?: string, body?: unknown) =>
  handle(
    new Request(`http://cms.test/api/cms${path}`, {
      method,
      headers: {
        'user-agent': 'AuditTest/1.0',
        ...(as ? tokens[as] : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
  )
const json = async <T>(response: Response | Promise<Response>) =>
  (await (await response).json()) as T
const log = (query = '') => json<AuditPage>(call(`/admin/audit${query}`, 'GET', 'admin'))
const login = (email: string, password: string) =>
  call('/auth/login', 'POST', undefined, { email, password })

beforeAll(async () => {
  cwd = tempProject()
  cms = await open(config(), cwd)
  handle = createRestHandler(cms, { getClientIp: () => '203.0.113.7' })
  for (const [email, role] of [
    ['admin@x.co', 'admin'],
    ['ed@x.co', 'editor'],
  ] as const) {
    await cms.create('users', { email, password: 'password123', role })
    const { token } = await cms.auth.login({ email, password: 'password123' })
    tokens[email.split('@')[0] as string] = { authorization: `Bearer ${token}` }
  }
})
afterAll(() => cms.destroy())

describe('changes to content', () => {
  it('records who created, changed, published and deleted what, field by field', async () => {
    const post = await json<{ id: number }>(
      call('/posts', 'POST', 'ed', { title: 'First', views: 1 }),
    )
    await call(`/posts/${post.id}`, 'PATCH', 'ed', {
      title: 'First, edited',
      views: 2,
      body: { a: 1 },
    })
    await call(`/posts/${post.id}`, 'PATCH', 'ed', { status: 'published' })
    await call(`/posts/${post.id}`, 'DELETE', 'admin')

    const { docs } = await log(`?target=posts&doc=${post.id}`)
    expect(docs.map((e) => [e.action, e.actor.email])).toEqual([
      ['delete', 'admin@x.co'],
      ['publish', 'ed@x.co'],
      ['update', 'ed@x.co'],
      ['create', 'ed@x.co'],
    ])
    const [deleted, , update, create] = docs
    // The title stays readable after the document is gone.
    expect(deleted?.title).toBe('First, edited')
    expect(update?.changes).toEqual([
      { field: 'title', before: 'First', after: 'First, edited' },
      { field: 'views', before: 1, after: 2 },
      // JSON, rich text, blocks and arrays: only that they changed.
      { field: 'body' },
    ])
    expect(create?.changes).toContainEqual({ field: 'title', before: null, after: 'First' })
    expect(update?.actor).toMatchObject({
      via: 'user',
      ip: '203.0.113.7',
      userAgent: 'AuditTest/1.0',
    })
  })

  it('records globals, scheduled publishing and code (system) too', async () => {
    await call('/globals/site', 'PATCH', 'admin', { name: 'My site' })
    const draft = await cms.create('posts', { title: 'Later' })
    expect((await log(`?target=posts&doc=${draft.id}`)).docs[0]?.actor.via).toBe('system')

    const at = new Date(Date.now() - 1000).toISOString()
    await call(`/posts/${draft.id}/schedule`, 'POST', 'admin', { action: 'publish', at })
    await cms.runJobs()
    const entries = (await log(`?target=posts&doc=${draft.id}`)).docs
    expect(entries.map((e) => [e.action, e.actor.via])).toEqual([
      ['publish', 'scheduler'],
      ['schedule', 'user'],
      ['create', 'system'],
    ])
    expect((await log('?target=global:site')).docs[0]).toMatchObject({
      action: 'update',
      changes: [{ field: 'name', before: null, after: 'My site' }],
    })
  })

  it('never keeps passwords or their hashes', async () => {
    const ed = (await cms.find('users', { where: { email: { equals: 'ed@x.co' } } })).docs[0]
    await call(`/users/${ed?.id}`, 'PATCH', 'admin', { name: 'Ed', password: 'another-password-1' })
    const entry = (await log(`?target=users&doc=${ed?.id}`)).docs[0]
    expect(entry?.changes).toEqual([
      { field: 'name', before: null, after: 'Ed' },
      { field: 'password' },
    ])
    const everything = JSON.stringify((await log()).docs)
    expect(everything).not.toMatch(/scrypt|passwordHash|another-password/)
  })
})

describe('signing in', () => {
  it('records logins, failures and logouts, and warns about many failures', async () => {
    expect((await login('ed@x.co', 'another-password-1')).status).toBe(200)
    for (const password of ['nope-1', 'nope-2', 'nope-3']) await login('ed@x.co', password)
    await login('ghost@x.co', 'whatever')
    const failed = await log('?action=login')
    expect(failed.docs.map((e) => e.action)).toContain('login.failed')
    expect(failed.docs.find((e) => e.actor.email === 'ghost@x.co')?.detail).toEqual({
      reason: 'unknown email',
    })

    const status = await json<AdminStatus>(call('/admin/status', 'GET', 'admin'))
    expect(status.attention).toContainEqual({ id: 'failed-logins', count: 4 })
  })
})

describe('admin actions and access', () => {
  it('records role changes, and is for admins and roles given it', async () => {
    // Changing Ed's password above signed him out everywhere.
    const { token } = await cms.auth.login({ email: 'ed@x.co', password: 'another-password-1' })
    tokens.ed = { authorization: `Bearer ${token}` }
    expect((await call('/admin/audit', 'GET', 'ed')).status).toBe(403)
    const { roles } = await json<AdminRoles>(call('/admin/roles', 'GET', 'admin'))
    const editor = roles.find((r) => r.key === 'editor')
    await call(`/admin/roles/${editor?.id}`, 'PATCH', 'admin', {
      permissions: {
        ...editor?.permissions,
        admin: [...(editor?.permissions.admin ?? []), 'audit'],
      },
    })
    expect((await log('?action=role')).docs[0]).toMatchObject({
      action: 'role.update',
      title: 'editor',
      changes: [{ field: 'permissions' }],
    })
    expect((await call('/admin/audit', 'GET', 'ed')).status).toBe(200)
  })

  it('exports CSV, safe to open in a spreadsheet', async () => {
    await cms.create('posts', { title: '=HYPERLINK("http://evil.test")' })
    const response = await call('/admin/audit.csv?target=posts', 'GET', 'admin')
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    const csv = await response.text()
    expect(csv.split('\r\n')[0]).toBe('at,action,target,doc,title,actor,via,ip,changes,detail')
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.test"")"`)
  })
})

describe('tamper evidence', () => {
  it('finds entries changed or removed in the database, and says so on the dashboard', async () => {
    const clean = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    expect(clean.invalid).toEqual([])
    expect(clean.gaps).toBe(0)

    const { docs } = await log('?target=posts')
    const [first, second] = docs
    const row = await cms.db.findById({ collection: 'audit-logs', id: first?.id as number })
    const { id, ...rest } = row as Record<string, unknown>
    await cms.db.update({
      collection: 'audit-logs',
      id: id as number,
      data: { ...rest, actorEmail: 'someone@else.co' },
    })
    await cms.db.delete({ collection: 'audit-logs', id: second?.id as number })

    const found = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    expect(found.invalid).toEqual([first?.id])
    expect(found.gaps).toBe(1)
    const status = await json<AdminStatus>(call('/admin/status', 'GET', 'admin'))
    expect(status.attention).toContainEqual(
      expect.objectContaining({ id: 'audit-tampered', invalid: 1 }),
    )
    // Entries can't be changed or deleted through the API.
    expect((await call(`/audit-logs/${first?.id}`, 'DELETE', 'admin')).status).toBe(404)
  })

  it('notices the newest entries deleted at once, and on every check after', async () => {
    const start = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    await cms.create('posts', { title: 'Will vanish' })
    await cms.create('posts', { title: 'Will vanish too' })
    const { docs } = await cms.db.find({
      collection: 'audit-logs',
      sort: ['-id'],
      limit: 2,
      page: 1,
    })
    for (const row of docs) await cms.db.delete({ collection: 'audit-logs', id: row.id })
    // This server wrote them, so it misses them right away; then they are a hole before its entry.
    const now = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    const next = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    expect(now.gaps - start.gaps).toBe(2)
    expect(next.gaps - start.gaps).toBe(2)
  })

  it('finds an entry copied over another (the id is signed too)', async () => {
    const start = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    await cms.create('posts', { title: 'Kept' })
    await cms.create('posts', { title: 'Erased' })
    const { docs } = await log('?target=posts&limit=2')
    const [erased, kept] = docs
    // UPDATE … SET (every column but id) = (SELECT … WHERE id = kept) WHERE id = erased
    const { id: _, ...copy } = (await cms.db.findById({
      collection: 'audit-logs',
      id: kept?.id as number,
    })) as Record<string, unknown>
    await cms.db.update({ collection: 'audit-logs', id: erased?.id as number, data: copy })

    const found = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    expect(found.invalid).toEqual([...start.invalid, erased?.id])
    expect(found.gaps).toBe(start.gaps)
  })

  it('notices the id counter set back after the newest entries were deleted', async () => {
    const start = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    for (const title of ['One', 'Two', 'Three']) await cms.create('posts', { title })
    const { docs } = await cms.db.find({
      collection: 'audit-logs',
      sort: ['-id'],
      limit: 4,
      page: 1,
    })
    const kept = Number(docs[3]?.id)
    for (const row of docs.slice(0, 3))
      await cms.db.delete({ collection: 'audit-logs', id: row.id })
    const audit = table(cwd, 'audit_logs')
    await rawQuery(
      cwd,
      SQLITE
        ? `update sqlite_sequence set seq = ${kept} where name = '${audit}'`
        : `select setval(pg_get_serial_sequence('${audit}', 'id'), ${kept})`,
    )
    // New entries take the deleted ones' ids: the first one gives it away.
    for (const title of ['Four', 'Five', 'Six']) await cms.create('posts', { title })
    const { docs: rewound } = await log('?action=audit.rewound')
    expect(rewound[0]?.detail).toEqual({ id: kept + 1, missing: 3 })

    // Every check counts them, though no id is missing any more.
    const first = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    const second = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    expect(first.gaps - start.gaps).toBe(3)
    expect(second.gaps - start.gaps).toBe(3)
    expect(second.invalid).toEqual(start.invalid)
  })

  it("doesn't take a rolled-back save for a rewind (SQLite uses its id again)", async () => {
    const start = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    await expect(
      cms.transaction(async (tx) => {
        await tx.create('posts', { title: 'Rolled back' })
        throw new Error('no')
      }),
    ).rejects.toThrow('no')
    await cms.create('posts', { title: 'Saved' })
    const end = await json<AuditVerification>(call('/admin/audit/verify', 'POST', 'admin'))
    expect(end.gaps).toBe(start.gaps + (SQLITE ? 0 : 1))
    expect(end.invalid).toEqual(start.invalid)
  })

  it('deletes entries older than `keep` days, once a day', async () => {
    const old = new Date(Date.now() - 400 * 86_400_000).toISOString()
    const row = await cms.db.create({
      collection: 'audit-logs',
      data: { action: 'update', via: 'system', createdAt: old, updatedAt: old },
    })
    // The last check is recent: nothing happens until a day has passed. (`upkeep` is internal.)
    const audit = cms.audit as unknown as { upkeep(now?: Date): Promise<void> }
    await audit.upkeep()
    expect(await cms.db.findById({ collection: 'audit-logs', id: row.id })).not.toBeNull()
    await audit.upkeep(new Date(Date.now() + 2 * 86_400_000))
    expect(await cms.db.findById({ collection: 'audit-logs', id: row.id })).toBeNull()
  })
})

describe('entries signed without their id, by older versions', () => {
  /** An entry as 1.61 signed it: every signed field, not the id. */
  const legacy = (action: string, createdAt: string) => {
    const row = { action, target: 'posts', via: 'system', createdAt, updatedAt: createdAt }
    const values = [action, 'posts', null, null, null, null, 'system', null, null, null, null]
    const payload = JSON.stringify([...values, createdAt])
    const signature = createHmac('sha256', SECRET).update(`audit:${payload}`).digest('base64url')
    return { ...row, signature }
  }

  it('still verify, are signed with their ids by a check, and copies of them are found', async () => {
    const old = await open(config(), tempProject())
    try {
      const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
      const rows = []
      for (const [action, at] of [
        ['create', day(3)],
        ['update', day(2)],
        ['delete', day(1)],
      ] as const)
        rows.push(await old.db.create({ collection: 'audit-logs', data: legacy(action, at) }))
      const [first, second, third] = rows
      // Copied over the next one: the same signature twice.
      const { id: _, ...copy } = first as Record<string, unknown>
      await old.db.update({ collection: 'audit-logs', id: second?.id as number, data: copy })
      await old.create('posts', { title: 'After the upgrade' })

      const checked = await old.audit.verify()
      expect(checked.invalid).toEqual([second?.id])
      expect(checked.gaps).toBe(0)
      const now = await old.db.findById({ collection: 'audit-logs', id: third?.id as number })
      expect(now?.signature).not.toBe(third?.signature)

      // Put back from an old copy of the database, over a newer entry: older than the check.
      await old.create('posts', { title: 'Erased' })
      const { docs } = await old.db.find({
        collection: 'audit-logs',
        sort: ['-id'],
        limit: 1,
        page: 1,
      })
      const { id: __, ...replay } = third as Record<string, unknown>
      await old.db.update({ collection: 'audit-logs', id: docs[0]?.id as number, data: replay })
      expect((await old.audit.verify()).invalid).toEqual([second?.id, docs[0]?.id])
    } finally {
      await old.destroy()
    }
  })
})
