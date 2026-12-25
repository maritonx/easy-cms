import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type AuthUser,
  type Config,
  createEasyCMS,
  defineConfig,
  type EasyCMS,
  type ID,
  silentLogger,
} from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { multiTenantPlugin } from '../src/index.js'

// `access.checkAfterUpdate` of a project never lets a document leave its tenant (ADR-0089).

const checks = { yes: true, no: false, own: () => true, mine: () => ({ title: { like: 'ok' } }) }

/** Added after the plugin, so it runs after the plugin's own check of the tenant. */
const mover = (config: Config): Config => ({
  ...config,
  collections: (config.collections ?? []).map((c) => ({
    ...c,
    hooks: {
      ...c.hooks,
      beforeChange: [
        ...(c.hooks?.beforeChange ?? []),
        ({ data }: { data: Record<string, unknown> }) =>
          data.title === 'ok, move' ? { ...data, tenant: b } : data,
      ],
    },
  })),
})

let dir: string
let cms: EasyCMS
let a: ID
let b: ID
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'easy-cms-tenants-after-'))
  cms = (await createEasyCMS(
    defineConfig({
      secret: 'x'.repeat(32),
      db: sqlite({ url: 'file:./cms.db' }),
      collections: Object.entries(checks).map(([slug, checkAfterUpdate]) => ({
        slug,
        access: { checkAfterUpdate },
        fields: [{ name: 'title', type: 'text' as const }],
      })),
      plugins: [multiTenantPlugin({ collections: Object.keys(checks) }), mover],
    }),
    { cwd: dir, schema: 'push', logger: silentLogger },
  )) as unknown as EasyCMS
  a = (await cms.create('tenants', { name: 'A', slug: 'a' })).id
  b = (await cms.create('tenants', { name: 'B', slug: 'b' })).id
})
afterAll(async () => {
  await cms.destroy()
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {
    // Windows may still hold the SQLite file; the OS cleans temp.
  }
})

const options = (user: Partial<AuthUser>) => ({
  overrideAccess: false,
  user: { id: 1, email: 'x@x.co', role: 'editor', ...user } as AuthUser,
  context: { tenant: a, allTenants: false },
})

describe.each(Object.keys(checks))('%s', (slug) => {
  const create = async () => (await cms.create(slug, { title: 'x', tenant: a })).id
  const tenantOf = async (id: ID) => (await cms.db.findById({ collection: slug, id }))?.tenant as ID

  it('keeps a document in its tenant, whatever a later hook does', async () => {
    const id = await create()
    const scoped = options({ scoped: true })
    await cms.update(slug, id, { title: 'ok' }, scoped)
    await expect(cms.update(slug, id, { title: 'ok, move' }, scoped)).rejects.toMatchObject({
      code: 'OUTSIDE_ACCESS',
    })
    expect(await tenantOf(id)).toBe(a)
  })

  it('lets who has all tenants move it', async () => {
    const id = await create()
    await cms.update(slug, id, { title: 'ok', tenant: b }, options({ role: 'admin' }))
    expect(await tenantOf(id)).toBe(b)
  })
})

it("keeps the project's own function", async () => {
  const { id } = await cms.create('mine', { title: 'x', tenant: a })
  for (const user of [{ scoped: true }, { role: 'admin' }])
    await expect(cms.update('mine', id, { title: 'other' }, options(user))).rejects.toMatchObject({
      code: 'OUTSIDE_ACCESS',
    })
})
