import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createEasyCMS,
  createRestHandler,
  defineConfig,
  type EasyCMS,
  silentLogger,
} from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { GraphQLString, graphql, printSchema } from 'graphql'
import { afterEach, expect, it } from 'vitest'
import {
  buildGraphQLSchema,
  createContext,
  type GraphQLPluginOptions,
  graphqlPlugin,
} from '../src/index.js'

const ORIGIN = 'http://localhost'
const cleanups: (() => Promise<void> | void)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** An app with these options, three posts in one category, and a way to ask its endpoint. */
async function app(options: GraphQLPluginOptions) {
  const dir = mkdtempSync(join(tmpdir(), 'easy-cms-graphql-options-'))
  cleanups.push(() => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch {
      // Windows may still hold the SQLite file; the OS cleans temp.
    }
  })
  const read = () => true
  const config = defineConfig({
    secret: 'x'.repeat(32),
    db: sqlite({ url: 'file:./cms.db' }),
    collections: [
      { slug: 'news', access: { read }, fields: [{ name: 'title', type: 'text' }] },
      {
        slug: 'posts',
        access: { read },
        fields: [
          { name: 'title', type: 'text' },
          { name: 'news', type: 'relationship', to: 'news' },
        ],
      },
    ],
    globals: [
      { slug: 'site', access: { read }, fields: [{ name: 'name', type: 'text' }] },
      { slug: 'footer', access: { read }, fields: [{ name: 'note', type: 'text' }] },
    ],
    plugins: [graphqlPlugin(options)],
  })
  const cms = (await createEasyCMS(config, {
    cwd: dir,
    schema: 'push',
    logger: silentLogger,
  })) as unknown as EasyCMS
  cleanups.push(() => cms.destroy())
  const item = await cms.create('news', { title: 'Launch' })
  for (const title of ['a', 'b', 'c']) await cms.create('posts', { title, news: item.id })
  const handle = createRestHandler(cms)
  const get = (path: string, accept = 'application/json') =>
    handle(new Request(`${ORIGIN}/api/cms${path}`, { headers: { accept } }))
  const ask = async (query: string, path = '/graphql') => {
    const response = await get(`${path}?query=${encodeURIComponent(query)}`)
    // biome-ignore lint/suspicious/noExplicitAny: response data, checked by the assertions
    return { status: response.status, ...((await response.json()) as any) }
  }
  return { cms, get, ask }
}

const inProduction = async (run: () => Promise<void>) => {
  const before = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  try {
    await run()
  } finally {
    process.env.NODE_ENV = before
  }
}

const COUNT = '{ posts { totalDocs } }'
const SCHEMA = '{ __schema { queryType { name } } }'

it('path: moves the endpoint', async () => {
  const { ask } = await app({ path: '/query' })
  expect((await ask(COUNT, '/query')).data.posts.totalDocs).toBe(3)
  expect((await ask(COUNT)).status).toBe(404)
})

it('names: renames the type, its queries and its mutations', async () => {
  const names = { news: { type: 'NewsItem', one: 'newsItem', many: 'allNews' } }
  const { ask, cms } = await app({ names })
  const { data } = await ask(
    '{ newsItem(id: 1) { __typename title } allNews { totalDocs } posts { docs { news { __typename } } } }',
  )
  expect(data.newsItem).toEqual({ __typename: 'NewsItem', title: 'Launch' })
  expect(data.allNews.totalDocs).toBe(1)
  expect(data.posts.docs[0].news).toEqual({ __typename: 'NewsItem' })
  expect(printSchema(buildGraphQLSchema(cms.config, { names }))).toContain('createNewsItem(')
})

it('collections and globals: leave the others out, relationships to them too', async () => {
  const { ask } = await app({ collections: ['posts'], globals: ['site'] })
  expect((await ask(`{ posts { totalDocs } site { name } }`)).status).toBe(200)
  for (const query of ['{ news(id: 1) { id } }', '{ footer { note } }', '{ users { totalDocs } }'])
    expect((await ask(query)).status, query).toBe(400)
  // The related collection has no type here, so its fields can't be selected.
  expect((await ask('{ posts { docs { news { title } } } }')).status).toBe(400)
})

it('limits.depth: refuses deeper queries', async () => {
  const { ask } = await app({ limits: { depth: 3 } })
  expect((await ask('{ posts { docs { title } } }')).status).toBe(200)
  const deep = await ask('{ posts { docs { news { title } } } }')
  expect(deep.errors[0].extensions.code).toBe('QUERY_TOO_DEEP')
})

it('limits.documents: stops a request that loads more', async () => {
  const { ask } = await app({ limits: { documents: 12 } })
  // A list counts for at least 10, its one related document for 1.
  expect((await ask('{ posts { docs { news { title } } } }')).errors).toBeUndefined()
  const large = await ask('{ a: posts { totalDocs } b: posts { totalDocs } }')
  expect(large.errors[0].extensions.code).toBe('QUERY_TOO_LARGE')
})

it('introspection and graphiql: off in production, unless they are on', async () => {
  const byDefault = await app({})
  const on = await app({ introspection: true, graphiql: true })
  const off = await app({ introspection: false, graphiql: false })
  const shows = async ({ ask, get }: Awaited<ReturnType<typeof app>>) => ({
    schema: (await ask(SCHEMA)).status === 200,
    graphiql: /html/.test((await get('/graphql', 'text/html')).headers.get('content-type') ?? ''),
  })
  const both = { schema: true, graphiql: true }
  const neither = { schema: false, graphiql: false }
  expect(await shows(byDefault)).toEqual(both)
  expect(await shows(off)).toEqual(neither)
  await inProduction(async () => {
    expect(await shows(byDefault)).toEqual(neither)
    expect(await shows(on)).toEqual(both)
  })
})

it('your own server: the same options give the same schema (guide)', async () => {
  const limits = { documents: 12 }
  const options: GraphQLPluginOptions = {
    collections: ['posts'],
    limits,
    extend: () => ({
      query: {
        tenant: {
          type: GraphQLString,
          resolve: (_root, _args, { context }) => (context as { tenant?: string }).tenant,
        },
      },
    }),
  }
  const { cms } = await app(options)
  const schema = buildGraphQLSchema(cms.config, options)
  const run = (source: string) =>
    graphql({
      schema,
      source,
      contextValue: createContext(cms, null, {
        documents: limits.documents,
        context: { tenant: 'acme' },
      }),
    })
  expect((await run('{ tenant posts { totalDocs } }')).data).toMatchObject({
    tenant: 'acme',
    posts: { totalDocs: 3 },
  })
  expect((await run('{ news(id: 1) { id } }')).errors).toHaveLength(1)
  const large = await run('{ a: posts { totalDocs } b: posts { totalDocs } }')
  expect(large.errors?.[0]?.extensions.code).toBe('QUERY_TOO_LARGE')
})
