import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type AuthUser,
  createEasyCMS,
  defineConfig,
  type EasyCMS,
  silentLogger,
} from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { buildGraphQLSchema, graphqlPlugin, runGraphQL } from '../src/index.js'

const config = defineConfig({
  secret: 'x'.repeat(32),
  db: sqlite({ url: 'file:./cms.db' }),
  collections: [
    {
      slug: 'posts',
      access: { read: () => true },
      fields: [{ name: 'title', type: 'text' }],
    },
    {
      slug: 'landing-pages',
      access: { read: () => true },
      fields: [{ name: 'path', type: 'text' }],
    },
    {
      slug: 'drafts',
      access: { read: ({ user }) => !!user },
      fields: [{ name: 'note', type: 'text' }],
    },
    {
      slug: 'sections',
      access: { read: () => true, update: () => true },
      fields: [
        { name: 'link', type: 'relationship', to: ['posts', 'landing-pages', 'drafts'] },
        { name: 'more', type: 'relationship', to: ['posts', 'landing-pages'], hasMany: true },
        {
          name: 'rows',
          type: 'array',
          fields: [{ name: 'to', type: 'relationship', to: ['posts', 'landing-pages'] }],
        },
      ],
    },
  ],
  plugins: [graphqlPlugin()],
})

let dir: string
let cms: EasyCMS
const user = { id: 1, email: 'a@x.co', role: 'admin' } as unknown as AuthUser
const run = async (
  query: string,
  { as = null, only }: { as?: AuthUser | null; only?: string[] } = {},
) => {
  const schema = buildGraphQLSchema(cms.config, only ? { collections: only } : {})
  const limits = { depth: 7, documents: 2000, introspection: true, graphiql: false }
  const { body } = await runGraphQL(cms, as, { query }, { schema, ...limits })
  // biome-ignore lint/suspicious/noExplicitAny: response data, checked by the assertions
  return body as { data?: any; errors?: { message: string }[] }
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'easy-cms-graphql-links-'))
  cms = (await createEasyCMS(config, {
    cwd: dir,
    schema: 'push',
    logger: silentLogger,
  })) as unknown as EasyCMS
  await cms.create('posts', { title: 'Hello' })
  await cms.create('landing-pages', { path: '/about' })
  await cms.create('drafts', { note: 'secret' })
  await cms.create('sections', { link: { relationTo: 'drafts', value: 1 } })
})

afterAll(async () => {
  await cms.destroy()
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {
    // Windows may still hold the SQLite file; the OS cleans temp.
  }
})

const LINKS = `{ section(id: 1) {
  link { relationTo id value { __typename ... on Post { title } ... on LandingPage { path } } }
  more { relationTo value { ... on Post { title } ... on LandingPage { path } } }
  rows { to { value { __typename } } }
} }`

it('writes and reads relationships to several collections, each with its own fields', async () => {
  const saved = await run(`mutation { updateSection(id: 1, data: {
    link: { relationTo: landing_pages, value: "1" }
    more: [{ relationTo: posts, value: "1" }, { relationTo: landing_pages, value: "1" }]
    rows: [{ to: { relationTo: posts, value: "1" } }]
  }) { id } }`)
  expect(saved.errors).toBeUndefined()
  expect((await run(LINKS)).data.section).toEqual({
    link: {
      relationTo: 'landing_pages',
      id: '1',
      value: { __typename: 'LandingPage', path: '/about' },
    },
    // Ids repeat across collections: each value is read from its own.
    more: [
      { relationTo: 'posts', value: { title: 'Hello' } },
      { relationTo: 'landing_pages', value: { path: '/about' } },
    ],
    rows: [{ to: { value: { __typename: 'Post' } } }],
  })
  const wrong = await run(
    'mutation { updateSection(id: 1, data: { more: [{ relationTo: drafts, value: "1" }] }) { id } }',
  )
  expect(wrong.errors?.[0]?.message).toMatch(/SectionMoreTo/)
})

it('keeps the access of each collection, and works with one the schema leaves out', async () => {
  await cms.update('sections', 1, { link: { relationTo: 'drafts', value: 1 } })
  const query = '{ section(id: 1) { link { relationTo id value { ... on Draft { note } } } } }'
  const link = { relationTo: 'drafts', id: '1' }
  expect((await run(query)).data.section.link).toEqual({ ...link, value: null })
  expect((await run(query, { as: user })).data.section.link).toEqual({
    ...link,
    value: { note: 'secret' },
  })
  const left = await run('{ section(id: 1) { link { relationTo id value { __typename } } } }', {
    as: user,
    only: ['sections', 'posts'],
  })
  expect(left.data.section.link).toEqual({ ...link, value: null })
})

it('answers the rest when one list may not be read', async () => {
  const result = await run('{ posts { totalDocs } drafts { totalDocs } }')
  expect(result.data).toEqual({ posts: { totalDocs: 1 }, drafts: null })
  expect(result.errors).toHaveLength(1)
})
