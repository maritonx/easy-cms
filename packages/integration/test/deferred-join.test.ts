// The "ids first" recipe of the Escape hatches page (#509): `cms.sql` picks a deep page's ids from
// an index, `find` reads those documents. It has to give the same page as `find({ page })`.
import { defineConfig } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { db, open, SECRET, table, tableRef } from './helpers.js'

const config = defineConfig({
  secret: SECRET,
  db: db(),
  collections: [
    {
      slug: 'posts',
      drafts: true,
      access: { read: () => true },
      fields: [
        { name: 'title', type: 'text' },
        { name: 'publishedAt', type: 'date', index: true },
      ],
    },
  ],
})

/** `cms.sql` with table names, which can't be parameters, written into the SQL. */
const raw = (text: string) => [text] as unknown as TemplateStringsArray

describe('deep pages by ids first (#509)', () => {
  it('gives the same page as find({ page }), drafts left out, ties in id order', async () => {
    const cms = await open(config)
    // Six dates for 30 posts, so most sort values tie and the order between them comes from id.
    for (let n = 0; n < 30; n++) {
      await cms.create('posts', {
        title: `Post ${n}`,
        publishedAt: new Date(Date.UTC(2026, 0, 1 + (n % 6))).toISOString(),
        status: n % 4 === 0 ? 'draft' : 'published',
      })
    }
    const posts = tableRef(cms.cwd, 'posts')
    // The index the recipe adds in a migration: in the sort's order, with id, published only.
    await cms.sql(
      raw(
        `CREATE INDEX ${table(cms.cwd, 'posts')}_published_at_id_idx ON ${posts} (published_at DESC, id DESC) WHERE status = 'published'`,
      ),
    )

    const limit = 4
    const total = (await cms.find('posts', { limit: 0 })).totalDocs
    expect(total).toBe(22)
    for (let page = 1; page <= Math.ceil(total / limit) + 1; page++) {
      const rows = await cms.sql<{ id: number | string }>(
        [
          `SELECT id FROM ${posts} WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT `,
          ' OFFSET ',
          '',
        ] as unknown as TemplateStringsArray,
        limit,
        (page - 1) * limit,
      )
      const ids = rows.map((row) => row.id)
      const byIds = await cms.find('posts', {
        where: { id: { in: ids } },
        sort: '-publishedAt',
        limit,
      })
      const byPage = await cms.find('posts', { sort: '-publishedAt', limit, page })
      expect(byIds.docs).toEqual(byPage.docs)
    }
    await cms.destroy()
  })
})
