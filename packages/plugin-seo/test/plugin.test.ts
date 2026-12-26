import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type Config,
  createEasyCMS,
  createRestHandler,
  defineConfig,
  resolveConfig,
  silentLogger,
} from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { seoPlugin } from '../src/index.js'

const SECRET = 'x'.repeat(32)
const PASSWORD = 'password123'
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTemp(dir)
})

/** Windows may still hold the SQLite file for a moment after close; retry, then leave it. */
function removeTemp(path: string) {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {
    // The OS cleans its temp directory.
  }
}

const base = (plugins: NonNullable<Config['plugins']>, extra: Partial<Config> = {}): Config =>
  defineConfig({
    secret: SECRET,
    db: sqlite({ url: 'file:./cms.db' }),
    admin: { siteURL: 'https://blog.test' },
    collections: [
      {
        slug: 'posts',
        useAsTitle: 'title',
        fields: [
          { name: 'title', type: 'text' },
          { name: 'slug', type: 'slug', from: 'title' },
          { name: 'excerpt', type: 'textarea' },
          { name: 'cover', type: 'upload' },
        ],
      },
    ],
    globals: [{ slug: 'site', fields: [{ name: 'name', type: 'text' }] }],
    plugins,
    ...extra,
  })

const generators = seoPlugin({
  collections: ['posts'],
  globals: ['site'],
  generateTitle: ({ doc }) => (doc.title ? `${doc.title} | Blog` : null),
  // Fields as read, without casts: values of the wrong kind suggest nothing.
  generateDescription: ({ doc }) => doc.excerpt,
  generateImage: ({ doc }) => doc.cover,
  generateURL: ({ doc, collection }) =>
    collection ? `https://blog.test/posts/${doc.slug}` : 'https://blog.test/',
})

async function open(config: Config, logger = silentLogger) {
  const cwd = mkdtempSync(join(tmpdir(), 'easy-cms-seo-'))
  dirs.push(cwd)
  return createEasyCMS(config, { cwd, schema: 'push', logger })
}

describe('seoPlugin config', () => {
  it('adds a meta group with components, the admin module and the endpoint', async () => {
    const config = await resolveConfig(
      base([generators], { localization: { locales: ['th', 'en'] } }),
    )
    const posts = config.collections.find((c) => c.slug === 'posts')
    const meta = posts?.fields.at(-1)
    expect(meta).toMatchObject({ name: 'meta', type: 'group', label: 'SEO' })
    expect(meta?.type === 'group' && meta.fields.map((f) => [f.name, f.type, f.localized])).toEqual(
      [
        ['title', 'text', true],
        ['description', 'textarea', true],
        ['image', 'upload', undefined],
        ['noindex', 'boolean', undefined],
      ],
    )
    expect(meta?.type === 'group' && meta.fields[0]?.admin?.after).toEqual([
      { tag: 'ecms-seo-meter', props: { kind: 'title', min: 50, max: 60, generate: true } },
    ])
    expect(meta?.admin?.after).toEqual([
      {
        tag: 'ecms-seo-preview',
        props: { titleField: 'title', url: true, siteURL: 'https://blog.test' },
      },
    ])
    expect(config.globals[0]?.fields.at(-1)?.name).toBe('meta')
    expect(config.admin.modules).toEqual(['@easy-cms/plugin-seo/admin'])
    expect(config.endpoints.map((e) => `${e.method} ${e.path}${e.root ? ' (root)' : ''}`)).toEqual([
      'post /seo/generate',
      'get /seo/sitemap.xml',
      'get /sitemap.xml (root)',
      'get /robots.txt (root)',
      'get /llms.txt (root)',
      'get /llms-full.txt (root)',
    ])
  })

  it('takes options for position, lengths, fields and localization', async () => {
    const config = await resolveConfig(
      base([
        seoPlugin({
          collections: ['posts'],
          position: 'sidebar',
          titleLength: { min: 30, max: 70 },
          localized: false,
          label: { en: 'Search', th: 'ค้นหา' },
          fields: (defaults) => [...defaults, { name: 'keywords', type: 'text' }],
          robots: false,
        }),
      ]),
    )
    const meta = config.collections.find((c) => c.slug === 'posts')?.fields.at(-1)
    expect(meta).toMatchObject({
      admin: { position: 'sidebar' },
      label: { en: 'Search', th: 'ค้นหา' },
    })
    if (meta?.type !== 'group') throw new Error('expected a group')
    expect(meta.fields.map((f) => f.name)).toEqual([
      'title',
      'description',
      'image',
      'noindex',
      'keywords',
    ])
    expect(config.endpoints.some((e) => e.path === '/robots.txt')).toBe(false)
    expect(meta.fields[0]?.localized).toBeUndefined()
    expect(meta.fields[0]?.admin?.after?.[0]).toMatchObject({
      props: { min: 30, max: 70, generate: false },
    })
    // No image generator: no image button.
    expect(meta.fields[2]?.admin).toBeUndefined()
  })

  it('rejects unknown slugs and an existing meta field', async () => {
    await expect(resolveConfig(base([seoPlugin({ collections: ['nope'] })]))).rejects.toThrow(
      'unknown collection "nope"',
    )
    const taken = base([seoPlugin({ globals: ['site'] })])
    const withMeta = {
      ...taken,
      globals: [{ slug: 'site', fields: [{ name: 'meta', type: 'text' as const }] }],
    }
    await expect(resolveConfig(withMeta)).rejects.toThrow('already has a field named "meta"')
  })
})

describe('generate endpoint', () => {
  it('runs generators with the unsaved form, for logged-in users only', async () => {
    const cms = await open(base([generators]))
    try {
      const handle = createRestHandler(cms)
      await cms.create('users', { email: 'a@x.co', password: PASSWORD, role: 'editor' })
      const login = await handle(
        new Request('http://cms.test/api/cms/users/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'a@x.co', password: PASSWORD }),
        }),
      )
      const session = login.headers.getSetCookie().find((c) => c.startsWith('ecms-session='))
      const token = decodeURIComponent(session?.split(';')[0]?.split('=')[1] ?? '')
      const generate = (body: unknown, auth = true) =>
        handle(
          new Request('http://cms.test/api/cms/seo/generate', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              ...(auth ? { authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(body),
          }),
        )

      const title = await generate({ kind: 'title', collection: 'posts', doc: { title: 'Hello' } })
      expect(await title.json()).toEqual({ value: 'Hello | Blog' })
      const url = await generate({ kind: 'url', global: 'site', doc: {} })
      expect(await url.json()).toEqual({ value: 'https://blog.test/' })
      const empty = await generate({ kind: 'title', collection: 'posts', doc: {} })
      expect(await empty.json()).toEqual({ value: null })
      // Values as read from the document: media ids or documents, text only for text.
      const suggest = async (kind: string, doc: unknown) =>
        (await (await generate({ kind, collection: 'posts', doc })).json()).value
      expect(await suggest('image', { cover: 5 })).toBe(5)
      expect(await suggest('image', { cover: { id: 7, url: '/m.png' } })).toBe(7)
      expect(await suggest('image', { cover: null })).toBeNull()
      expect(await suggest('description', { excerpt: 'About' })).toBe('About')
      expect(await suggest('description', { excerpt: 42 })).toBeNull()

      expect((await generate({ kind: 'title', collection: 'posts', doc: {} }, false)).status).toBe(
        401,
      )
      expect((await generate({ kind: 'nope', collection: 'posts' })).status).toBe(400)
      expect((await generate({ kind: 'title', collection: 'users' })).status).toBe(404)
    } finally {
      await cms.destroy()
    }
  })
})

describe('autoGenerate', () => {
  it('fills empty meta fields on save and keeps what editors wrote', async () => {
    const cms = await open(
      base([
        seoPlugin({
          collections: ['posts'],
          autoGenerate: true,
          generateTitle: ({ doc }) => `${doc.title} | Blog`,
          generateDescription: ({ doc }) => (doc.excerpt as string) ?? null,
        }),
      ]),
    )
    try {
      const created = await cms.create('posts', { title: 'Hello', excerpt: 'About hello' })
      expect(created.meta).toMatchObject({ title: 'Hello | Blog', description: 'About hello' })

      const custom = await cms.create('posts', { title: 'Two', meta: { title: 'Custom' } })
      expect(custom.meta).toMatchObject({ title: 'Custom', description: null })

      // Emptied fields are filled again; an update without meta leaves them alone.
      const cleared = await cms.update('posts', created.id, {
        meta: { title: '', description: 'Kept' },
      })
      expect(cleared.meta).toMatchObject({ title: 'Hello | Blog', description: 'Kept' })
      const renamed = await cms.update('posts', created.id, { title: 'Renamed' })
      expect(renamed.meta).toMatchObject({ title: 'Hello | Blog' })
    } finally {
      await cms.destroy()
    }
  })
})

describe('sitemap', () => {
  const site = (extra: Partial<Config> = {}) =>
    base(
      [
        seoPlugin({
          collections: ['posts'],
          globals: ['site'],
          generateURL: ({ doc, collection, locale }) =>
            collection
              ? doc.slug
                ? `/${locale ?? 'th'}/posts/${doc.slug}`
                : null
              : `/${locale ?? 'th'}`,
        }),
      ],
      {
        collections: [
          {
            slug: 'posts',
            drafts: true,
            access: { read: ({ user }) => (user ? true : { status: { equals: 'published' } }) },
            fields: [
              { name: 'title', type: 'text' },
              { name: 'slug', type: 'slug', from: 'title' },
            ],
          },
          { slug: 'private', fields: [{ name: 'title', type: 'text' }] },
        ],
        globals: [
          { slug: 'site', access: { read: () => true }, fields: [{ name: 'name', type: 'text' }] },
        ],
        ...extra,
      },
    )

  it('reads the pages once for visitors who ask together, and again after a change', async () => {
    const { llmsTxt, sitemap } = await import('../src/index.js')
    const cms = await open(site())
    const find = vi.spyOn(cms, 'find')
    const reads = () => find.mock.calls.length
    try {
      const one = await cms.create('posts', { title: 'One', status: 'published' })
      const [first, second] = await Promise.all([sitemap(cms), sitemap(cms)])
      expect(second).toEqual(first)
      await sitemap(cms)
      expect(reads()).toBe(1)
      // Another list, and another address of the site.
      await llmsTxt(cms)
      await sitemap(cms, { siteURL: 'https://other.test' })
      expect(reads()).toBe(3)

      const two = await cms.create('posts', { title: 'Two', status: 'published' })
      expect((await sitemap(cms)).map((e) => e.url)).toContain('https://blog.test/th/posts/two')
      await cms.update('posts', two.id, { status: 'draft' })
      expect((await sitemap(cms)).map((e) => e.url)).not.toContain('https://blog.test/th/posts/two')
      await cms.delete('posts', one.id)
      expect((await sitemap(cms)).map((e) => e.url)).toEqual(['https://blog.test/th'])
    } finally {
      await cms.destroy()
    }
  })

  it('lists published pages visitors can see, with every locale', async () => {
    const { sitemap, sitemapXml } = await import('../src/index.js')
    const cms = await open(site({ localization: { locales: ['th', 'en'], defaultLocale: 'th' } }))
    try {
      await cms.create('posts', { title: 'Hello', status: 'published' })
      await cms.create('posts', { title: 'Draft', status: 'draft' })
      await cms.create('posts', { title: 'Hidden', status: 'published', meta: { noindex: true } })
      const entries = await sitemap(cms)
      expect(entries.map((e) => e.url)).toEqual([
        'https://blog.test/th/posts/hello',
        'https://blog.test/en/posts/hello',
        'https://blog.test/th',
        'https://blog.test/en',
      ])
      expect(entries[0]?.alternates?.languages).toEqual({
        th: 'https://blog.test/th/posts/hello',
        en: 'https://blog.test/en/posts/hello',
        'x-default': 'https://blog.test/th/posts/hello',
      })
      expect(entries[0]?.lastModified).toMatch(/^\d{4}-/)

      const xml = await sitemapXml(cms)
      expect(xml).toContain('<loc>https://blog.test/th/posts/hello</loc>')
      expect(xml).toContain(
        '<xhtml:link rel="alternate" hreflang="en" href="https://blog.test/en/posts/hello"/>',
      )
      expect(xml).not.toContain('draft')
      expect(xml).not.toContain('hidden')

      // The same through the API, and from the root for the standalone server.
      const { createRootEndpointHandler } = await import('@easy-cms/core/internal')
      const api = await createRestHandler(cms)(
        new Request('http://cms.test/api/cms/seo/sitemap.xml'),
      )
      expect(api.headers.get('content-type')).toContain('application/xml')
      expect(await api.text()).toBe(xml)
      const root = createRootEndpointHandler(cms)
      expect(await (await root(new Request('http://cms.test/sitemap.xml')))?.text()).toBe(xml)
      expect(await (await root(new Request('http://cms.test/robots.txt')))?.text()).toContain(
        'Sitemap: http://cms.test/sitemap.xml',
      )
    } finally {
      await cms.destroy()
    }
  })

  it('names its own addresses from serverURL, not from the request', async () => {
    const { createRootEndpointHandler } = await import('@easy-cms/core/internal')
    const cms = await open({ ...site(), serverURL: 'https://cms.example.com/' })
    try {
      // A client can send any Host; cached answers mustn't carry it.
      const root = createRootEndpointHandler(cms)
      const robots = await (await root(new Request('http://evil.test/robots.txt')))?.text()
      expect(robots).toContain('Sitemap: https://cms.example.com/sitemap.xml')
      expect(robots).not.toContain('evil.test')
    } finally {
      await cms.destroy()
    }
  })

  it('needs absolute URLs, and the plugin', async () => {
    const { sitemap } = await import('../src/index.js')
    const cms = await open(site({ admin: {} }))
    try {
      await cms.create('posts', { title: 'Hello', status: 'published' })
      await expect(sitemap(cms)).rejects.toThrow('not an absolute URL')
      expect((await sitemap(cms, { siteURL: 'https://x.test' })).map((e) => e.url)).toEqual([
        'https://x.test/th/posts/hello',
        'https://x.test/th',
      ])
    } finally {
      await cms.destroy()
    }
    const plain = await open(base([]))
    try {
      await expect(sitemap(plain)).rejects.toThrow('add seoPlugin()')
    } finally {
      await plain.destroy()
    }
  })

  it('splits more than 50,000 URLs into an index', async () => {
    const { sitemapXml } = await import('../src/index.js')
    const entries = Array.from({ length: 50_001 }, (_, i) => ({ id: i, updatedAt: '2026-01-01' }))
    const cms = {
      config: {
        admin: { siteURL: 'https://big.test' },
        localization: null,
        endpoints: (
          await resolveConfig(
            base([seoPlugin({ collections: ['posts'], generateURL: ({ id }) => `/p/${id}` })]),
          )
        ).endpoints,
      },
      find: async (_: string, options: Record<string, unknown>) => {
        const page = options.page as number
        const docs = entries.slice((page - 1) * 500, page * 500)
        return { docs, hasNextPage: page * 500 < entries.length }
      },
      findGlobal: async () => ({}),
    }
    const index = await sitemapXml(cms)
    expect(index).toContain('<sitemapindex')
    expect(index).toContain('<loc>https://big.test/sitemap.xml?page=2</loc>')
    const second = await sitemapXml(cms, { page: '2' })
    expect(second.match(/<url>/g)).toHaveLength(1)
    expect(second).toContain('https://big.test/p/50000')
  })
})

describe('robotsTxt', () => {
  it('keeps crawlers out of the admin and API, but not uploads', async () => {
    const { robotsTxt } = await import('../src/index.js')
    expect(robotsTxt({ config: { admin: { siteURL: 'https://blog.test/' } } })).toBe(
      `User-agent: *
Allow: /api/cms/media/file/
Disallow: /admin/
Disallow: /api/cms/
Sitemap: https://blog.test/sitemap.xml
`.replace('Disallow: /api/cms/\n', 'Disallow: /api/cms/\n\n'),
    )
    expect(
      robotsTxt({
        config: { admin: { path: 'cms' }, routes: { api: '/api/' } },
        disallow: ['/search'],
        sitemap: false,
      }),
    ).toBe(
      'User-agent: *\nAllow: /api/media/file/\nDisallow: /cms/\nDisallow: /api/\nDisallow: /search\n',
    )
    expect(robotsTxt({ disallowAll: true })).toBe('User-agent: *\nDisallow: /\n')
  })
})

describe('AI crawlers in robots.txt', () => {
  it('blocks groups of AI crawlers and adds custom rules', async () => {
    const { robotsTxt, AI_CRAWLERS } = await import('../src/index.js')
    const text = robotsTxt({
      ai: { training: false },
      rules: [{ userAgent: 'SomeBot', disallow: ['/private/'] }],
      sitemap: false,
    })
    expect(text).toContain(
      `${AI_CRAWLERS.training.map((a) => `User-agent: ${a}`).join('\n')}\nDisallow: /\n`,
    )
    expect(text).not.toContain('User-agent: OAI-SearchBot')
    // A crawler follows only its own group, so it gets the admin and API rules too.
    expect(text).toContain(
      'User-agent: SomeBot\nDisallow: /private/\nAllow: /api/cms/media/file/\nDisallow: /admin/\nDisallow: /api/cms/\n',
    )
    // Default: no AI groups at all.
    expect(robotsTxt({ sitemap: false })).not.toContain('GPTBot')
  })
})

describe('llms.txt and Markdown', () => {
  const blog = (extra: Partial<Parameters<typeof seoPlugin>[0]> = {}) =>
    base(
      [
        seoPlugin({
          collections: ['posts'],
          globals: ['site'],
          generateURL: ({ doc, collection }) =>
            collection ? (doc.slug ? `/posts/${doc.slug}` : null) : '/',
          llms: {
            description: 'A blog about Easy CMS.',
            markdownURL: ({ doc, collection }) => (collection ? `/posts/${doc.slug}.md` : null),
          },
          ...extra,
        }),
      ],
      {
        collections: [
          {
            slug: 'posts',
            labels: { plural: { en: 'Posts', th: 'บทความ' } },
            useAsTitle: 'title',
            drafts: true,
            access: { read: ({ user }) => (user ? true : { status: { equals: 'published' } }) },
            fields: [
              { name: 'title', type: 'text' },
              { name: 'slug', type: 'slug', from: 'title' },
              { name: 'excerpt', type: 'textarea' },
              { name: 'body', type: 'richText' },
              {
                name: 'sections',
                type: 'blocks',
                blocks: [{ slug: 'quote', fields: [{ name: 'text', type: 'text' }] }],
              },
            ],
          },
        ],
        globals: [
          {
            slug: 'site',
            access: { read: () => true },
            fields: [{ name: 'siteName', type: 'text' }],
          },
        ],
      },
    )
  const body = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Why' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Because *it* works.' }] },
    ],
  }

  it('indexes visible pages and renders them as Markdown', async () => {
    const { llmsTxt, llmsFullTxt, docMarkdown } = await import('../src/index.js')
    const cms = await open(blog())
    try {
      await cms.updateGlobal('site', { siteName: 'Easy Blog' })
      await cms.create('posts', {
        title: 'Hello',
        excerpt: 'First post.',
        body,
        sections: [{ blockType: 'quote', text: 'A quote' }],
        status: 'published',
        meta: { description: 'All about hello.' },
      })
      await cms.create('posts', { title: 'Draft', status: 'draft' })
      await cms.create('posts', { title: 'Hidden', status: 'published', meta: { noindex: true } })

      expect(await llmsTxt(cms)).toBe(`# Easy Blog

> A blog about Easy CMS.

## Posts

- [Hello](https://blog.test/posts/hello.md): All about hello.

## Pages

- [Easy Blog](https://blog.test/)
`)
      const post = (await cms.find('posts', { where: { slug: { equals: 'hello' } } })).docs[0]
      const markdown = docMarkdown(cms, {
        collection: 'posts',
        doc: post as never,
        url: 'https://blog.test/posts/hello',
      })
      expect(markdown).toContain(
        '# Hello\n\n> All about hello.\n\nURL: https://blog.test/posts/hello  \nPublished: ',
      )
      expect(markdown).toContain('## Why\n\nBecause \\*it\\* works.\n\nA quote\n')

      const full = await llmsFullTxt(cms)
      expect(full.startsWith('# Easy Blog\n\n> A blog about Easy CMS.\n\n---\n\n# Hello')).toBe(
        true,
      )
      expect(full).not.toContain('Draft')
      expect(full).not.toContain('Hidden')
      const cut = await llmsFullTxt(cms, { maxBytes: 80 })
      expect(cut).toContain('More pages are listed in /llms.txt')

      // The standalone server serves them from the root.
      const { createRootEndpointHandler } = await import('@easy-cms/core/internal')
      const root = createRootEndpointHandler(cms)
      const served = await root(new Request('http://cms.test/llms.txt'))
      expect(served?.headers.get('content-type')).toContain('text/markdown')
      expect(await served?.text()).toContain('# Easy Blog')
    } finally {
      await cms.destroy()
    }
  })

  it('takes a Markdown function per collection', async () => {
    const { docMarkdown } = await import('../src/index.js')
    const cms = await open(blog({ markdown: { posts: (doc) => `# ${doc.title}!` } }))
    try {
      expect(docMarkdown(cms, { collection: 'posts', doc: { title: 'Custom' } })).toBe(
        '# Custom!\n',
      )
    } finally {
      await cms.destroy()
    }
  })
  it('serves the Markdown with the HTML page as its canonical', async () => {
    const { docMarkdownResponse } = await import('../src/index.js')
    const cms = await open(blog())
    try {
      const post = await cms.create('posts', { title: 'สวัสดี', status: 'published' })
      // The address from generateURL, made absolute with admin.siteURL.
      const response = await docMarkdownResponse(cms, { collection: 'posts', doc: post as never })
      expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
      expect(response.headers.get('cache-control')).toBe('public, max-age=600')
      const link = response.headers.get('link')
      expect(link).toMatch(/^<https:\/\/blog\.test\/posts\/[^>]+>; rel="canonical"$/)
      // Header values are ASCII: a Thai slug is percent-encoded.
      expect(link).toContain('%E0%B8')
      expect(await response.text()).toContain('URL: https://blog.test/posts/')

      const given = await docMarkdownResponse(cms, {
        collection: 'posts',
        doc: post as never,
        url: 'https://other.test/p',
      })
      expect(given.headers.get('link')).toBe('<https://other.test/p>; rel="canonical"')
    } finally {
      await cms.destroy()
    }
  })

  it('takes the origin from the request, and leaves the header out without an address', async () => {
    const { docMarkdownResponse } = await import('../src/index.js')
    const { siteURL: _, ...admin } = blog().admin ?? {}
    const cms = await open({ ...blog(), admin })
    try {
      const doc = { title: 'Page' }
      const relative = await docMarkdownResponse(cms, {
        collection: 'posts',
        doc,
        url: '/posts/page',
        request: new Request('https://from-request.test/posts/page.md'),
      })
      expect(relative.headers.get('link')).toBe(
        '<https://from-request.test/posts/page>; rel="canonical"',
      )
      const unknown = await docMarkdownResponse(cms, {
        collection: 'posts',
        doc,
        url: '/posts/page',
      })
      expect(unknown.headers.get('link')).toBeNull()
    } finally {
      await cms.destroy()
    }
  })
})

describe('IndexNow', () => {
  it('sends published, unpublished and deleted pages in batches, only for public sites', async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = []
    const fake = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(null, { status: 202 })
    }) as typeof fetch
    const key = 'a1b2c3d4-key'
    const config = base(
      [
        seoPlugin({
          collections: ['posts'],
          generateURL: ({ doc }) => (doc.slug ? `/posts/${doc.slug}` : null),
          indexNow: { key, delay: 10, fetch: fake },
        }),
      ],
      {
        admin: { siteURL: 'https://blog.example.org' },
        collections: [
          {
            slug: 'posts',
            drafts: true,
            versions: true,
            fields: [
              { name: 'title', type: 'text' },
              { name: 'slug', type: 'slug', from: 'title' },
            ],
          },
        ],
      },
    )
    const cms = await open(config)
    const wait = () => new Promise((r) => setTimeout(r, 60))
    try {
      const draft = await cms.create('posts', { title: 'Hello', status: 'draft' })
      await wait()
      expect(sent).toEqual([])

      await cms.update('posts', draft.id, { status: 'published' })
      const second = await cms.create('posts', { title: 'Second', status: 'published' })
      await wait()
      expect(sent).toEqual([
        {
          url: 'https://api.indexnow.org/indexnow',
          body: {
            host: 'blog.example.org',
            key,
            keyLocation: `https://blog.example.org/${key}.txt`,
            urlList: [
              'https://blog.example.org/posts/hello',
              'https://blog.example.org/posts/second',
            ],
          },
        },
      ])

      // A draft over the published post leaves the page as it is.
      sent.length = 0
      await cms.update('posts', draft.id, { title: 'Hello again', status: 'draft' })
      await wait()
      expect(sent).toEqual([])
      await cms.unpublish('posts', draft.id)
      await wait()
      expect(sent.map((s) => s.body.urlList)).toEqual([['https://blog.example.org/posts/hello']])
      sent.length = 0
      await cms.delete('posts', second.id)
      await wait()
      expect(sent.map((s) => s.body.urlList)).toEqual([['https://blog.example.org/posts/second']])

      // The key file, for the standalone server and for apps.
      const { indexNowKeyFile } = await import('../src/index.js')
      expect(indexNowKeyFile(cms, `/${key}.txt`)).toBe(key)
      expect(indexNowKeyFile(cms, '/other.txt')).toBeUndefined()
    } finally {
      await cms.destroy()
    }

    // Local sites send nothing.
    sent.length = 0
    const local = await open({ ...config, admin: { siteURL: 'http://localhost:3000' } })
    try {
      await local.create('posts', { title: 'Local', status: 'published' })
      await wait()
      expect(sent).toEqual([])
    } finally {
      await local.destroy()
    }
    await expect(
      resolveConfig(base([seoPlugin({ collections: ['posts'], indexNow: { key: 'short' } })])),
    ).rejects.toThrow('indexNow.key')
  })

  describe('when IndexNow does not take them', () => {
    const later = (minutes: number) => new Date(Date.now() + minutes * 60_000)
    /** A site whose IndexNow answers with `answers` in turn, then 202. */
    async function site(
      answers: (number | 'down')[],
      retry?: boolean,
      extra: Partial<Config> = {},
    ) {
      const sent: string[][] = []
      const warnings: string[] = []
      const fake = (async (_url: string, init: RequestInit) => {
        sent.push(JSON.parse(String(init.body)).urlList)
        const answer = answers.shift() ?? 202
        if (answer === 'down') throw new Error('connect ECONNREFUSED')
        return new Response(null, { status: answer })
      }) as typeof fetch
      const cms = await open(
        base(
          [
            seoPlugin({
              collections: ['posts'],
              generateURL: ({ doc }) => `/posts/${doc.slug}`,
              indexNow: {
                key: 'a1b2c3d4-key',
                delay: 10,
                fetch: fake,
                ...(retry === undefined ? {} : { retry }),
              },
            }),
          ],
          {
            admin: { siteURL: 'https://blog.example.org' },
            ...extra,
          },
        ),
        { ...silentLogger, warn: (message: string) => void warnings.push(message) },
      )
      return { cms, sent, warnings }
    }

    it.each([
      ['a server error', 503 as const],
      ['too many requests', 429 as const],
      ['no connection', 'down' as const],
    ])('keeps them as a task with `retry`, after %s', async (_, answer) => {
      const { cms, sent, warnings } = await site([answer, answer], true, { outbox: true })
      try {
        await cms.create('posts', { title: 'Hello' })
        await vi.waitFor(async () => expect(await cms.jobs.list()).toHaveLength(1))
        expect(warnings.join()).toContain('will retry')
        const url = 'https://blog.example.org/posts/hello'
        expect((await cms.jobs.list())[0]).toMatchObject({
          name: 'seo:indexnow',
          payload: { urls: [url] },
          status: 'pending',
        })
        await cms.runJobs()
        expect(sent).toHaveLength(1)

        // Still down after a minute, then it answers.
        await cms.runJobs(later(2))
        expect(sent).toHaveLength(2)
        expect((await cms.jobs.list())[0]).toMatchObject({ status: 'pending', attempts: 1 })
        await cms.runJobs(later(10))
        expect(sent).toEqual([[url], [url], [url]])
        expect((await cms.jobs.list())[0]?.status).toBe('done')
      } finally {
        await cms.destroy()
      }
    })

    it('does not send again what IndexNow refuses', async () => {
      const { cms, sent, warnings } = await site([403], true)
      try {
        await cms.create('posts', { title: 'Hello' })
        await vi.waitFor(() => expect(warnings.join()).toContain('answered 403'))
        expect(await cms.jobs.list()).toEqual([])
        expect(sent).toHaveLength(1)
      } finally {
        await cms.destroy()
      }
    })

    it('splits many addresses over tasks', async () => {
      const { cms, sent } = await site([503], true)
      try {
        const long = 'x'.repeat(900)
        await cms.transaction(async (tx) => {
          for (let i = 0; i < 100; i++) await tx.create('posts', { title: `${long} ${i}` })
        })
        await vi.waitFor(async () => {
          const tasks = await cms.jobs.list()
          const urls = tasks.flatMap((t) => (t.payload as { urls: string[] }).urls)
          expect(new Set(urls)).toEqual(new Set(sent.flat()))
          expect(tasks.length).toBeGreaterThan(1)
        })
      } finally {
        await cms.destroy()
      }
    })

    it('only logs it, without a table for tasks, by default', async () => {
      const { cms, warnings } = await site([503])
      try {
        expect(cms.config.tasks).toEqual([])
        expect(cms.config.collections.some((c) => c.slug === 'task-queue')).toBe(false)
        await cms.create('posts', { title: 'Hello' })
        await vi.waitFor(() =>
          expect(warnings).toContain('IndexNow: blog.example.org answered 503'),
        )
      } finally {
        await cms.destroy()
      }
    })
  })
})

describe('Write with AI (#358)', () => {
  // A provider of the test's own: an integration whose key comes from the environment.
  const asked: { system?: string; prompt: string; json?: unknown }[] = []
  let answer = '{"title":"Hello world, a short guide","description":"How to say hello."}'
  const withAi = (extra: Partial<Config> = {}) =>
    base(
      [
        seoPlugin({ collections: ['posts'], globals: ['site'] }),
        (config: Config): Config => ({
          ...config,
          integrations: [
            ...(config.integrations ?? []),
            {
              id: 'fake-ai',
              label: 'Fake AI',
              category: 'ai',
              kind: 'fields',
              fields: [{ name: 'key', required: true, secret: true }],
              env: { key: 'FAKE_AI_KEY' },
            },
          ],
          ai: {
            providers: [
              {
                integration: 'fake-ai',
                generate: async (_values, request) => {
                  asked.push(request)
                  return { text: answer, usage: { input: 10, output: 5 } }
                },
              },
            ],
          },
        }),
      ],
      {
        collections: [
          {
            slug: 'posts',
            useAsTitle: 'title',
            fields: [
              { name: 'title', type: 'text' },
              { name: 'body', type: 'richText' },
            ],
          },
        ],
        auth: { rbac: true },
        ...extra,
      },
    )

  it('writes the title and description from the content, for users who may change it', async () => {
    process.env.FAKE_AI_KEY = 'k'
    const cwd = mkdtempSync(join(tmpdir(), 'easy-cms-seo-ai-'))
    dirs.push(cwd)
    const cms = await createEasyCMS(withAi(), {
      cwd,
      schema: 'push',
      logger: silentLogger,
      scheduler: false,
    })
    try {
      expect(cms.config.aiFeatures.map((f) => f.id)).toEqual(['alt-text', 'translate', 'seo'])
      const handle = createRestHandler(cms)
      const tokenOf = async (email: string, role: string) => {
        await cms.create('users', { email, password: PASSWORD, role })
        return (await cms.auth.login({ email, password: PASSWORD })).token
      }
      const editor = await tokenOf('ed@x.co', 'editor')
      const write = (body: unknown, token = editor) =>
        handle(
          new Request('http://cms.test/api/cms/seo/generate', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
            body: JSON.stringify({ kind: 'ai', ...(body as object) }),
          }),
        )
      const post = await cms.create('posts', { title: 'Hello' })
      const doc = {
        title: 'Hello world',
        body: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Say ' },
                { type: 'text', text: 'hello', marks: [{ type: 'bold' }] },
              ],
            },
          ],
        },
      }
      const res = await write({ collection: 'posts', id: post.id, doc, locale: null })
      expect(await res.json()).toEqual({
        value: { title: 'Hello world, a short guide', description: 'How to say hello.' },
      })
      const sent = asked.at(-1)
      expect(sent?.prompt).toContain('Hello world\n\nSay hello')
      expect(sent?.system).toContain('50 to 60 characters')
      expect(sent?.system).toContain('100 to 150 characters')
      expect(sent?.json).toMatchObject({ required: ['title', 'description'] })
      // A new document, and a global.
      expect((await write({ collection: 'posts', id: null, doc })).status).toBe(200)
      expect((await write({ global: 'site', doc: { name: 'Blog' } })).status).toBe(200)

      expect((await write({ collection: 'posts', id: post.id, doc: {} })).status).toBe(400)
      expect((await write({ collection: 'nope', doc })).status).toBe(404)
      answer = 'not json'
      expect((await write({ collection: 'posts', id: post.id, doc })).status).toBe(400)
      answer = '{"title":"T","description":"D"}'

      // A role that may only read posts may not.
      await cms.roles.create(
        { key: 'reader', name: 'Reader', permissions: { collections: { posts: ['read'] } } },
        { id: 1, role: 'admin', collection: 'users' } as never,
      )
      const reader = await tokenOf('read@x.co', 'reader')
      expect((await write({ collection: 'posts', id: post.id, doc }, reader)).status).toBe(403)
      // Turned off by an admin.
      await cms.ai?.update({ features: { seo: { enabled: false } } }, {
        id: 1,
        role: 'admin',
        email: 'a@x.co',
        collection: 'users',
      } as never)
      expect((await write({ collection: 'posts', id: post.id, doc })).status).toBe(400)
    } finally {
      delete process.env.FAKE_AI_KEY
      await cms.destroy()
    }
  })

  it('takes its text from aiSource', async () => {
    process.env.FAKE_AI_KEY = 'k'
    const cwd = mkdtempSync(join(tmpdir(), 'easy-cms-seo-ai-'))
    dirs.push(cwd)
    const config = withAi()
    const plugins = [
      seoPlugin({ collections: ['posts'], aiSource: ({ doc }) => `Custom: ${String(doc.title)}` }),
      ...(config.plugins ?? []).slice(1),
    ]
    const cms = await createEasyCMS(
      { ...config, plugins },
      { cwd, schema: 'push', logger: silentLogger, scheduler: false },
    )
    try {
      await cms.create('users', { email: 'a@x.co', password: PASSWORD, role: 'admin' })
      const { token } = await cms.auth.login({ email: 'a@x.co', password: PASSWORD })
      await createRestHandler(cms)(
        new Request('http://cms.test/api/cms/seo/generate', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ kind: 'ai', collection: 'posts', id: null, doc: { title: 'X' } }),
        }),
      )
      expect(asked.at(-1)?.prompt).toBe('The page:\n\nCustom: X')
    } finally {
      delete process.env.FAKE_AI_KEY
      await cms.destroy()
    }
  })
})
