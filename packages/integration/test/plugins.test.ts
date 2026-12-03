import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type AdminCollection,
  type AdminSchema,
  type Config,
  createRestHandler,
  defineConfig,
  ForbiddenError,
  type RestHandler,
} from '@easy-cms/core'
import { createRootEndpointHandler, provideAdminModules } from '@easy-cms/core/internal'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db, open, SECRET } from './helpers.js'

const PASSWORD = 'password123'
const BASE = 'http://cms.test/api/cms'

/** A plugin that adds a field, an endpoint and an admin module, like official plugins do. */
const statsPlugin = (config: Config): Config => ({
  ...config,
  admin: {
    ...config.admin,
    modules: [...(config.admin?.modules ?? []), './admin/stats.js'],
    css: [...(config.admin?.css ?? []), './admin/plugin.css'],
    // A page of its own, one for admins under Settings, one hidden by a failing check.
    pages: [
      { path: 'stats', label: { en: 'Stats', th: 'สถิติ' }, icon: 'bell', component: 'ecms-stats' },
      {
        path: 'stats-admin',
        label: 'Admin stats',
        group: 'settings',
        component: { tag: 'ecms-stats', props: { all: true } },
        access: ({ user }) => user.role === 'admin',
      },
      {
        path: 'broken',
        label: 'Broken',
        group: false,
        component: 'ecms-broken',
        access: () => {
          throw new Error('oops')
        },
      },
    ],
    dashboard: [
      { component: { tag: 'ecms-stats-widget', props: { days: 7 } } },
      { component: 'ecms-stats-big', width: 'full', access: ({ user }) => user.role === 'admin' },
    ],
  },
  endpoints: [
    ...(config.endpoints ?? []),
    {
      path: '/stats/:collection',
      method: 'get',
      handler: async ({ params, user, cms }) => {
        if (!user) throw new ForbiddenError('Log in first')
        const { totalDocs } = await cms.find(params.collection as string, {
          limit: 0,
          user,
          overrideAccess: false,
        })
        return { collection: params.collection, totalDocs }
      },
    },
    {
      path: '/stats/echo',
      method: 'post',
      handler: async ({ json, url }) => ({ got: await json(), q: url.searchParams.get('q') }),
    },
    {
      path: '/stats.txt',
      method: 'get',
      root: true,
      handler: ({ user }) =>
        new Response(user ? 'hello admin' : 'hello', { headers: { 'content-type': 'text/plain' } }),
    },
    {
      path: '/stats/raw',
      method: 'get',
      handler: () =>
        new Response('plain', { status: 202, headers: { 'content-type': 'text/plain' } }),
    },
  ],
})

const config = defineConfig({
  secret: SECRET,
  db: db(),
  admin: {
    modules: ['@easy-cms/missing-plugin/admin'],
    css: ['./admin/theme.css', './admin/missing.css'],
  },
  collections: [
    {
      slug: 'posts',
      admin: { sidebar: [{ tag: 'ecms-stats-panel', props: { compact: true } }] },
      fields: [
        {
          name: 'title',
          type: 'text',
          admin: { after: ['ecms-length-meter'] },
        },
        {
          name: 'meta',
          type: 'group',
          fields: [
            {
              name: 'color',
              type: 'text',
              admin: {
                component: { tag: 'ecms-color', props: { swatches: ['#fff'], fn: () => 1 } },
              },
            },
          ],
        },
      ],
    },
  ],
  plugins: [statsPlugin],
})

let cms: Awaited<ReturnType<typeof open<typeof config>>>
let handle: RestHandler
let errors: string[]
let cwd: string

beforeAll(async () => {
  // Not tempProject(): that is removed after each test, and modules are read on each request.
  cwd = mkdtempSync(join(tmpdir(), 'easy-cms-plugins-'))
  mkdirSync(join(cwd, 'admin'))
  writeFileSync(
    join(cwd, 'admin/stats.js'),
    "customElements.define('ecms-stats-panel', class extends HTMLElement {})\n",
  )
  writeFileSync(join(cwd, 'admin/plugin.css'), ':root { --radius: 4px; }\n')
  writeFileSync(join(cwd, 'admin/theme.css'), ':root { --brand: #aa3300; }\n')
  cms = await open(config, cwd)
  errors = []
  Object.assign(cms, { logger: { ...cms.logger, error: (m: string) => errors.push(m) } })
  handle = createRestHandler(cms)
  await cms.create('users', { email: 'admin@x.co', password: PASSWORD, role: 'admin' })
  await cms.create('posts', { title: 'One' })
  await cms.create('posts', { title: 'Two' })
})
afterAll(async () => {
  await cms.destroy()
  // Windows may still hold the SQLite file for a moment after close; the OS cleans temp.
  try {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {}
})

async function call(path: string, init: RequestInit = {}) {
  return handle(new Request(`${BASE}${path}`, init))
}

async function login(email = 'admin@x.co') {
  const response = await call('/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  })
  const body = (await response.json()) as { csrfToken: string }
  const session = response.headers
    .getSetCookie()
    .find((c) => c.startsWith('ecms-session='))
    ?.split(';')[0] as string
  return { cookie: session, 'x-csrf-token': body.csrfToken, origin: 'http://cms.test' }
}

describe('custom endpoints', () => {
  it('runs handlers with path params, the user and the Local API', async () => {
    expect((await call('/stats/posts')).status).toBe(403)
    const headers = await login()
    const response = await call('/stats/posts', { headers })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ collection: 'posts', totalDocs: 2 })
  })

  it('prefers fixed segments over parameters, reads JSON bodies and passes Responses through', async () => {
    const headers = await login()
    const echo = await call('/stats/echo?q=1', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ a: 1 }),
    })
    expect(await echo.json()).toEqual({ got: { a: 1 }, q: '1' })
    const raw = await call('/stats/raw')
    expect(raw.status).toBe(202)
    expect(await raw.text()).toBe('plain')
  })

  it('applies the CSRF check to cookie writes and answers 405 for other methods', async () => {
    const { cookie } = await login()
    const noCsrf = await call('/stats/echo', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    })
    expect(noCsrf.status).toBe(403)
    const wrong = await call('/stats/echo', { method: 'DELETE', headers: await login() })
    expect(wrong.status).toBe(405)
    // GET /stats/echo would match /stats/:collection.
    expect(wrong.headers.get('allow')).toBe('GET, POST')
  })
})

describe('root endpoints', () => {
  it('serves them from the root only, with the same auth', async () => {
    const root = createRootEndpointHandler(cms)
    const anonymous = await root(new Request('http://cms.test/stats.txt'))
    expect(anonymous?.status).toBe(200)
    expect(await anonymous?.text()).toBe('hello')
    const { cookie } = await login()
    const admin = await root(new Request('http://cms.test/stats.txt', { headers: { cookie } }))
    expect(await admin?.text()).toBe('hello admin')
    // Other paths are left to the server; the API doesn't serve root endpoints.
    expect(await root(new Request('http://cms.test/stats/raw'))).toBeUndefined()
    expect(await root(new Request('http://cms.test/%E0%A4%A'))).toBeUndefined()
    expect((await call('/stats.txt')).status).toBe(404)
    const post = await root(new Request('http://cms.test/stats.txt', { method: 'POST' }))
    expect(post?.status).toBe(405)
  })
})

describe('admin components', () => {
  it('puts components, panels and module URLs in the admin schema', async () => {
    const response = await call('/admin/ui/schema', { headers: await login() })
    const schema = (await response.json()) as AdminSchema
    const posts = schema.collections.find((c) => c.slug === 'posts') as AdminCollection
    expect(posts.sidebar).toEqual([{ tag: 'ecms-stats-panel', props: { compact: true } }])
    expect(posts.fields[0]?.admin).toEqual({ after: [{ tag: 'ecms-length-meter' }] })
    // Props are sent as JSON: functions are dropped.
    expect(posts.fields[1]?.fields?.[0]?.admin).toEqual({
      component: { tag: 'ecms-color', props: { swatches: ['#fff'] } },
    })
    // The missing package is skipped (and logged); the plugin's module is the second entry.
    expect(schema.modules).toEqual(['/admin/ui/modules/1.js'])
    expect(errors.join('\n')).toContain('@easy-cms/missing-plugin/admin')
  })

  it('lists the pages and dashboard panels each user may see', async () => {
    const schemaFor = async (email?: string) =>
      (await (
        await call('/admin/ui/schema', { headers: await login(email) })
      ).json()) as AdminSchema
    const admin = await schemaFor()
    expect(admin.pages).toEqual([
      {
        path: 'stats',
        label: { en: 'Stats', th: 'สถิติ' },
        icon: 'bell',
        component: { tag: 'ecms-stats' },
      },
      {
        path: 'stats-admin',
        label: 'Admin stats',
        component: { tag: 'ecms-stats', props: { all: true } },
      },
    ])
    // In the menu: under Content, and under Settings › Site.
    const groupOf = (path: string) => {
      const walk = (nodes: AdminSchema['nav'], parent: string | null): string | null => {
        for (const n of nodes) {
          if (n.kind === 'group') {
            const found = walk(n.items, n.id)
            if (found) return found
          } else if (n.kind === 'page' && n.path === path) return parent
        }
        return null
      }
      return walk(admin.nav, null)
    }
    expect(groupOf('stats')).toBe('content')
    expect(groupOf('stats-admin')).toBe('settings.site')
    expect(admin.dashboard).toEqual({
      items: [
        {
          kind: 'component',
          component: { tag: 'ecms-stats-widget', props: { days: 7 } },
          width: 'half',
        },
        { kind: 'component', component: { tag: 'ecms-stats-big' }, width: 'full' },
      ],
      layout: false,
    })
    await cms.create('users', { email: 'editor@x.co', password: PASSWORD, role: 'editor' })
    const editor = await schemaFor('editor@x.co')
    expect(editor.pages.map((p) => p.path)).toEqual(['stats'])
    expect(
      editor.dashboard.items.map((w) => (w.kind === 'component' ? w.component.tag : w.kind)),
    ).toEqual(['ecms-stats-widget'])
  })

  it('serves module code to logged-in users, with an ETag', async () => {
    expect((await call('/admin/ui/modules/1.js')).status).toBe(401)
    const headers = await login()
    const response = await call('/admin/ui/modules/1.js', { headers })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/javascript')
    expect(await response.text()).toContain("customElements.define('ecms-stats-panel'")
    const etag = response.headers.get('etag') as string
    const cached = await call('/admin/ui/modules/1.js', {
      headers: { ...headers, 'if-none-match': etag },
    })
    expect(cached.status).toBe(304)
    expect((await call('/admin/ui/modules/0.js', { headers })).status).toBe(404)
    expect((await call('/admin/ui/modules/..%2Fx.js', { headers })).status).toBe(404)
  })
})

describe('admin stylesheets (#389)', () => {
  it("puts the config's own after the plugins', and lists the ones that exist", async () => {
    expect(cms.config.admin.css).toEqual([
      './admin/plugin.css',
      './admin/theme.css',
      './admin/missing.css',
    ])
    const response = await call('/admin/ui/schema', { headers: await login() })
    const schema = (await response.json()) as AdminSchema
    expect(schema.css).toEqual(['/admin/ui/css/0.css', '/admin/ui/css/1.css'])
    expect(errors.join('\n')).toContain('Admin stylesheet "./admin/missing.css" not found')
  })

  it('serves them before login too (the login page is themed), with an ETag', async () => {
    const response = await call('/admin/ui/css/1.css')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/css; charset=utf-8')
    expect(await response.text()).toBe(':root { --brand: #aa3300; }\n')
    const etag = response.headers.get('etag') as string
    const cached = await call('/admin/ui/css/1.css', { headers: { 'if-none-match': etag } })
    expect(cached.status).toBe(304)
    expect((await call('/admin/ui/css/2.css')).status).toBe(404)
    expect((await call('/admin/ui/css/9.css')).status).toBe(404)
    expect((await call('/admin/ui/css/0.js')).status).toBe(404)
    expect((await call('/admin/ui/css/..%2Fx.css')).status).toBe(404)
    // Only under admin/ui, like the admin's other routes.
    expect((await call('/admin/css/0.css')).status).toBe(404)
    expect((await call('/admin/ui/css/0.css', { method: 'POST' })).status).toBe(405)
  })
})

// Studio (ADR-0074) runs the CMS in a browser, with no files: it gives the plugins' admin
// modules as code, and they're listed and served like files.
describe('admin modules given as code', () => {
  it('lists and serves them, with no "not found" logged', async () => {
    provideAdminModules({
      '@easy-cms/given-plugin/admin':
        "customElements.define('ecms-given', class extends HTMLElement {})\n",
    })
    const given = await open(
      defineConfig({
        secret: SECRET,
        db: db(),
        admin: { modules: ['@easy-cms/given-plugin/admin'] },
        collections: [{ slug: 'notes', fields: [{ name: 'title', type: 'text' }] }],
      }),
    )
    const logged: string[] = []
    Object.assign(given, { logger: { ...given.logger, error: (m: string) => logged.push(m) } })
    try {
      const serve = createRestHandler(given)
      await given.create('users', { email: 'admin@x.co', password: PASSWORD, role: 'admin' })
      const response = await serve(
        new Request(`${BASE}/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'admin@x.co', password: PASSWORD }),
        }),
      )
      const cookie = response.headers
        .getSetCookie()
        .find((c) => c.startsWith('ecms-session='))
        ?.split(';')[0] as string
      const schema = (await (
        await serve(new Request(`${BASE}/admin/ui/schema`, { headers: { cookie } }))
      ).json()) as AdminSchema
      expect(schema.modules).toEqual(['/admin/ui/modules/0.js'])
      const code = await serve(
        new Request(`${BASE}/admin/ui/modules/0.js`, { headers: { cookie } }),
      )
      expect(code.status).toBe(200)
      expect(await code.text()).toContain("customElements.define('ecms-given'")
      expect(logged).toEqual([])
    } finally {
      await given.destroy()
    }
  })
})
