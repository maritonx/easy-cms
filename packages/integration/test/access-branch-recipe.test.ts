// The recipe of the Access control page (#509): branch staff see, change and delete only their
// branch's orders under 50,000. Rows are filtered in SQL, so totals and pages count only those,
// and a beforeValidate hook keeps staff from saving an order outside what they may see.
import {
  type AccessArgs,
  type AuthUser,
  defineConfig,
  ForbiddenError,
  ValidationError,
} from '@easy-cms/core'
import { beforeAll, describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

const LIMIT = 50_000

// As on the docs page.
const ownBranch = ({ user }: AccessArgs) => {
  if (user?.role === 'admin') return true
  if (!user?.branch) return false
  return { and: [{ branch: { equals: user.branch } }, { amount: { lt: LIMIT } }] }
}

const config = defineConfig({
  secret: SECRET,
  db: db(),
  collections: [
    { slug: 'branches', fields: [{ name: 'name', type: 'text' }] },
    { slug: 'users', fields: [{ name: 'branch', type: 'relationship', to: 'branches' }] },
    {
      slug: 'orders',
      access: {
        read: ownBranch,
        update: ownBranch,
        delete: ownBranch,
        checkAfterUpdate: true,
        create: ({ user }) => user?.role === 'admin' || Boolean(user?.branch),
      },
      hooks: {
        beforeValidate: [
          ({ data, user, slug }) => {
            // Admins, and your own code without a user, save as they like.
            if (!user || user.role === 'admin') return data
            if (typeof data.amount === 'number' && data.amount >= LIMIT)
              throw new ValidationError(slug, [
                { field: 'amount', message: 'Orders of 50,000 or more go to head office' },
              ])
            return { ...data, branch: user.branch }
          },
        ],
      },
      fields: [
        { name: 'number', type: 'text', required: true },
        { name: 'branch', type: 'relationship', to: 'branches', required: true },
        { name: 'amount', type: 'number', required: true, index: true },
      ],
    },
  ],
})

type CMS = Awaited<ReturnType<typeof open<typeof config>>>
let cms: CMS
const branch: Record<string, number> = {}
const order: Record<string, number> = {}
let staffA: AuthUser
let noBranch: AuthUser

const as = (user: AuthUser) => ({ overrideAccess: false, user }) as const

/** A user as Easy CMS signs them in: the stored row, relationships as ids. */
async function user(email: string, branchId?: number): Promise<AuthUser> {
  const created = await cms.create('users', {
    email,
    password: 'password123',
    role: 'editor',
    ...(branchId === undefined ? {} : { branch: branchId }),
  })
  return { ...created, branch: branchId ?? null } as unknown as AuthUser
}

beforeAll(async () => {
  cms = await open(config)
  for (const name of ['A', 'B', 'C'])
    branch[name] = (await cms.create('branches', { name })).id as number
  // Each branch: amounts around 50,000; branch A has more, for a second page.
  const amounts: Record<string, number[]> = {
    A: [1_000, 2_000, 3_000, 4_000, 49_999, 50_000, 60_000],
    B: [10_000, 49_999, 50_000],
    C: [20_000, 50_001],
  }
  for (const [name, list] of Object.entries(amounts)) {
    for (const amount of list) {
      const number = `${name}-${amount}`
      order[number] = (
        await cms.create('orders', { number, branch: branch[name] as number, amount })
      ).id as number
    }
  }
  staffA = await user('a@x.co', branch.A)
  noBranch = await user('nobody@x.co')
  return () => cms.destroy()
})

describe('branch staff see only their branch under 50,000 (#509)', () => {
  it('finds only matching rows, with totals and pages of those only', async () => {
    const first = await cms.find('orders', { ...as(staffA), limit: 3, sort: 'amount' })
    expect(first.docs.map((d) => d.number)).toEqual(['A-1000', 'A-2000', 'A-3000'])
    expect(first).toMatchObject({ totalDocs: 5, totalPages: 2, hasNextPage: true })
    const second = await cms.find('orders', { ...as(staffA), limit: 3, page: 2, sort: 'amount' })
    expect(second.docs.map((d) => d.number)).toEqual(['A-4000', 'A-49999'])
    expect(second).toMatchObject({ totalDocs: 5, totalPages: 2, hasNextPage: false })
    expect(await cms.count('orders', as(staffA))).toBe(5)
    // Without a user (your own code), everything.
    expect((await cms.find('orders', { limit: 0 })).totalDocs).toBe(12)
  })

  it("answers 404 for another branch's order and for one of 50,000 or more", async () => {
    for (const number of ['B-10000', 'A-50000', 'A-60000']) {
      const id = order[number] as number
      expect(await cms.findById('orders', id, as(staffA))).toBeNull()
      await expect(
        cms.update('orders', id, { number: 'changed' }, as(staffA)),
      ).rejects.toMatchObject({ status: 404 })
      await expect(cms.delete('orders', id, as(staffA))).rejects.toMatchObject({ status: 404 })
    }
    await expect(
      cms.update('orders', order['A-1000'] as number, { number: 'A-1000b' }, as(staffA)),
    ).resolves.toMatchObject({ number: 'A-1000b' })
  })

  it('keeps staff from saving an order outside what they may see', async () => {
    const own = order['A-2000'] as number
    // Moving it to another branch: the hook puts it back in theirs.
    const moved = await cms.update('orders', own, { branch: branch.B as number }, as(staffA))
    expect(moved.branch).toMatchObject({ id: branch.A })
    // Raising it to 50,000 or more is refused.
    await expect(cms.update('orders', own, { amount: 60_000 }, as(staffA))).rejects.toBeInstanceOf(
      ValidationError,
    )
    expect((await cms.findById('orders', own))?.amount).toBe(2_000)
    // Creating: always in their branch, never 50,000 or more.
    const created = await cms.create(
      'orders',
      { number: 'A-new', branch: branch.C as number, amount: 5_000 },
      as(staffA),
    )
    expect(created.branch).toMatchObject({ id: branch.A })
    const without = await cms.create(
      'orders',
      { number: 'A-none', amount: 6_000 } as never,
      as(staffA),
    )
    expect(without.branch).toMatchObject({ id: branch.A })
    await expect(
      cms.create(
        'orders',
        { number: 'A-big', branch: branch.A as number, amount: 50_000 },
        as(staffA),
      ),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('refuses staff without a branch instead of failing the query', async () => {
    await expect(cms.find('orders', as(noBranch))).rejects.toBeInstanceOf(ForbiddenError)
    await expect(
      cms.create('orders', { number: 'X', branch: branch.A as number, amount: 1 }, as(noBranch)),
    ).rejects.toBeInstanceOf(ForbiddenError)
  })
})
