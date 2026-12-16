import { defineConfig } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

const config = defineConfig({
  secret: SECRET,
  db: db(),
  collections: [
    { slug: 'authors', fields: [{ name: 'name', type: 'text' }] },
    {
      slug: 'posts',
      drafts: true,
      fields: [
        { name: 'n', type: 'number' },
        { name: 'group', type: 'text' },
        { name: 'author', type: 'relationship', to: 'authors' },
        {
          name: 'layout',
          type: 'blocks',
          blocks: [{ slug: 'hero', fields: [{ name: 'heading', type: 'text' }] }],
        },
      ],
    },
  ],
})

async function seeded() {
  const cms = await open(config)
  const author = await cms.create('authors', { name: 'Ann' })
  for (let n = 0; n < 23; n++)
    await cms.create('posts', {
      n,
      // Few values, so most documents tie and `id` decides their order.
      group: `g${n % 3}`,
      author: author.id,
      layout: [{ blockType: 'hero', heading: `h${n % 4}` }],
      status: n % 5 === 0 ? 'draft' : 'published',
    } as never)
  return cms
}

/** Every page of the list, `limit` at a time, joined: what someone paging through it sees. */
async function paged(
  cms: Awaited<ReturnType<typeof seeded>>,
  options: { sort?: string; where?: object; draft?: boolean },
  limit: number,
) {
  const ids: unknown[] = []
  for (let page = 1; ; page++) {
    const result = await cms.find('posts', { ...options, limit, page } as never)
    ids.push(...result.docs.map((d) => d.id))
    if (!result.hasNextPage) return ids
  }
}

describe('pages after the first, skipped by id first (deferred join)', () => {
  it('lists the same documents in the same order as one page of everything', async () => {
    const cms = await seeded()
    for (const options of [
      {},
      { sort: 'group' },
      { sort: '-group' },
      { sort: '-n' },
      { sort: 'layout.heading' },
      { sort: 'group', where: { n: { gt: 6 } } },
      { draft: true },
      { sort: 'group', draft: true },
    ]) {
      const all = (await cms.find('posts', { ...options, limit: 0 } as never)).docs.map((d) => d.id)
      expect(all.length).toBeGreaterThan(10)
      expect(await paged(cms, options, 4), JSON.stringify(options)).toEqual(all)
    }
    await cms.destroy()
  })

  it('reads a deep page whole: fields, blocks and relationships', async () => {
    const cms = await seeded()
    const { docs, page, totalDocs } = await cms.find('posts', {
      sort: 'n',
      limit: 5,
      page: 3,
      depth: 1,
    } as never)
    expect(page).toBe(3)
    expect(totalDocs).toBe(18)
    // Published, in order: 1 2 3 4 6 | 7 8 9 11 12 | 13 14 16 17 18
    expect(docs.map((d) => d.n)).toEqual([13, 14, 16, 17, 18])
    expect(docs[0]).toMatchObject({
      group: 'g1',
      author: { name: 'Ann' },
      layout: [{ blockType: 'hero', heading: 'h1' }],
      status: 'published',
    })
    await cms.destroy()
  })
})
