import { type Config, resolveConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { GraphQLString, printSchema } from 'graphql'
import { describe, expect, it } from 'vitest'
import { buildGraphQLSchema, type GraphQLPluginOptions, graphqlPlugin } from '../src/index.js'

const text = { name: 'name', type: 'text' } as const
const base = {
  secret: 'x'.repeat(32),
  db: sqlite({ url: 'file:./unused.db' }),
  collections: [{ slug: 'posts', fields: [text, { name: 'seo', type: 'group', fields: [text] }] }],
  globals: [{ slug: 'site', fields: [text] }],
} satisfies Config

const resolve = (options: object, extra: Partial<Config> = {}) =>
  resolveConfig({
    ...base,
    ...extra,
    plugins: [graphqlPlugin(options as GraphQLPluginOptions)],
  } as Config)
const withCollections = (...more: object[]) =>
  ({ collections: [...base.collections, ...more] }) as Partial<Config>

describe('options that are wrong stop the app', () => {
  it('names a collection or global that does not exist', async () => {
    await expect(resolve({ collections: ['post'] })).rejects.toThrow('no collection "post"')
    await expect(resolve({ globals: ['sites'] })).rejects.toThrow('no global "sites"')
    await expect(resolve({ names: { post: { one: 'a' } } })).rejects.toThrow(
      'no collection or global "post"',
    )
    await expect(resolve({ collections: ['api-keys'] })).rejects.toThrow('never in the schema')
    await expect(resolve({ collections: [], globals: [] })).rejects.toThrow('nothing to read')
    await resolve({ collections: ['posts', 'users', 'media'], globals: ['site'] })
    await resolve({ collections: ['media-folders'] }, { upload: { folders: true } })
  })

  it('names an option that does not exist, and a limit that is no limit', () => {
    const plugin = (options: object) => () => graphqlPlugin(options as GraphQLPluginOptions)
    expect(plugin({ maxDepth: 3 })).toThrow('no option "maxDepth"')
    expect(plugin({ limits: { deep: 3 } })).toThrow('no option "limits.deep"')
    expect(plugin({ names: { posts: { single: 'a' } } })).toThrow('no option "names.posts.single"')
    expect(plugin({ limits: { depth: 0 } })).toThrow('limits.depth must be a whole number')
    expect(plugin({ limits: { depth: 3 } })).not.toThrow()
  })

  it('finds mistakes in `extend` as the app starts', async () => {
    const field = { type: GraphQLString }
    const extend = (make: (args: { type(name: string): unknown }) => object) =>
      resolve({ extend: make })
    await expect(extend(({ type }) => ({ query: { a: { type: type('Nope') } } }))).rejects.toThrow(
      'asks for the type "Nope"',
    )
    await expect(extend(() => ({ query: { posts: field } }))).rejects.toThrow('query "posts"')
    // A field the type has keeps its meaning; a new one is fine.
    await expect(extend(() => ({ fields: { Post: { name: field } } }))).rejects.toThrow(
      'adds "name" to "Post", which has it',
    )
    await expect(extend(() => ({ fields: { Site: { updatedAt: field } } }))).rejects.toThrow(
      'adds "updatedAt" to "Site"',
    )
    await extend(() => ({ fields: { Post: { shout: field }, Site: { shout: field } } }))
  })

  it('leaves a config that is not complete yet to be checked later', async () => {
    // A plugin after this one adds the collection a relationship points to.
    const config = await resolveConfig({
      ...base,
      collections: [{ slug: 'pages', fields: [{ name: 'tag', type: 'relationship', to: 'tags' }] }],
      plugins: [
        graphqlPlugin(),
        (c: Config) => ({
          ...c,
          collections: [...(c.collections ?? []), { slug: 'tags', fields: [text] }],
        }),
      ],
    } as Config)
    expect(config.collections.map((c) => c.slug)).toContain('tags')
  })
})

describe('type names stay as they are when a collection is added', () => {
  it('stops the app when it would take a name in use', async () => {
    // `PostList`, `PostWhere`… are made for posts.
    for (const slug of ['post-lists', 'post-wheres'])
      await expect(resolve({}, withCollections({ slug, fields: [text] })), slug).rejects.toThrow(
        /type name "Post(List|Where)" is also used by collection "posts"/,
      )
    // `PostSeo` is the group in posts.
    await expect(
      resolve({}, withCollections({ slug: 'post-seos', fields: [text] })),
    ).rejects.toThrow(/type name "PostSeo".* also used by collection "post-seos"/)
    // Another name for the new one settles it.
    await resolve(
      { names: { 'post-seos': { type: 'SeoOfPost' } } },
      withCollections({ slug: 'post-seos', fields: [text] }),
    )
    // Without a state machine there is no `PostTransition`.
    await resolve({}, withCollections({ slug: 'post-transitions', fields: [text] }))
  })

  it('numbers the type of a field, not the one of the list', async () => {
    const list = { name: 'list', type: 'group', fields: [text] }
    const config = await resolve({}, withCollections({ slug: 'events', fields: [list] }))
    const sdl = printSchema(buildGraphQLSchema(config))
    expect(sdl).toMatch(/type EventList \{\n {2}docs:/)
    expect(sdl).toMatch(/list: EventList2/)
  })
})

it('says which collection a link is to with its slug when two enum names would be the same', async () => {
  const link = { name: 'link', type: 'relationship', to: ['side-bars', 'side_bars'] }
  const config = await resolve(
    { names: { side_bars: { type: 'OldBar', one: 'oldBar', many: 'oldBars' } } },
    withCollections(
      { slug: 'side-bars', fields: [text] },
      { slug: 'side_bars', fields: [text] },
      { slug: 'pages', fields: [link] },
    ),
  )
  const sdl = printSchema(
    buildGraphQLSchema(config, {
      names: { side_bars: { type: 'OldBar', one: 'oldBar', many: 'oldBars' } },
    }),
  )
  expect(sdl).toMatch(/type PageLink \{\n {2}relationTo: String!/)
  expect(sdl).toMatch(/input PageLinkInput \{\n {2}relationTo: String!/)
})

it('takes any transition name as a string when one is not a GraphQL name', async () => {
  const transitions = { 'close-it': { from: 'open', to: 'closed' } }
  const stateMachine = { initial: 'open', states: { open: {}, closed: {} }, transitions }
  const config = await resolve(
    {},
    withCollections({ slug: 'tickets', fields: [text], stateMachine }),
  )
  expect(printSchema(buildGraphQLSchema(config))).toMatch(/transitionTicket\([^)]*name: String!/)
})
