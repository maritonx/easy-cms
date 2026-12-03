// @vitest-environment node
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  adminHandlerFor,
  createAdminHandler,
  renderShell,
  securityHeaders,
} from '../server/index.js'

const appDir = fileURLToPath(new URL('./fixtures/app', import.meta.url))
const handler = createAdminHandler({
  appDir,
  basePath: '/cms',
  apiPath: '/api/content/',
  locale: 'th',
})
const get = (path: string, method = 'GET') =>
  handler(new Request(`http://x.test${path}`, { method }))

describe('createAdminHandler', () => {
  it('reads the app with readFile where there is no disk (Cloudflare Workers, ADR-0067)', async () => {
    const files: Record<string, string> = {
      'shell.html': '<html><head></head><body>app</body></html>',
      'assets/app-1.js': 'console.log(1)',
    }
    const asked: string[] = []
    const fromAssets = createAdminHandler({
      basePath: '/cms',
      readFile: async (path) => {
        asked.push(path)
        return files[path] === undefined ? undefined : new TextEncoder().encode(files[path])
      },
    })
    const at = (path: string) => fromAssets(new Request(`http://x.test${path}`))
    const shell = await at('/cms/collections/posts')
    expect(await shell.text()).toContain('<base href="/cms/">')
    const js = await at('/cms/assets/app-1.js')
    expect([js.status, js.headers.get('content-type'), await js.text()]).toEqual([
      200,
      'text/javascript; charset=utf-8',
      'console.log(1)',
    ])
    expect((await at('/cms/assets/missing.js')).status).toBe(404)
    // Nothing outside the app is asked for.
    // assets/../../secret.txt once decoded: the shell, not a file outside the app.
    const outside = await at('/cms/assets%2F..%2F..%2Fsecret.txt')
    expect(await outside.text()).toContain('<base href="/cms/">')
    expect(asked).not.toContainEqual(expect.stringContaining('..'))
  })

  it('serves the shell with settings for every app route', async () => {
    for (const path of ['/cms/', '/cms/collections/posts', '/cms/collections/posts/12']) {
      const res = await get(path)
      expect(res.status, path).toBe(200)
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
      expect(res.headers.get('cache-control')).toBe('no-store')
      const html = await res.text()
      expect(html).toContain('<base href="/cms/">')
      expect(html).toContain(
        'content="{&quot;adminPath&quot;:&quot;/cms&quot;,&quot;apiPath&quot;:&quot;/api/content&quot;,&quot;locale&quot;:&quot;th&quot;,&quot;brand&quot;:{},&quot;siteURL&quot;:&quot;&quot;}"',
      )
    }
  })

  it('sends HSTS in production only', async () => {
    expect((await get('/cms/')).headers.get('strict-transport-security')).toBeNull()
    const before = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      expect((await get('/cms/')).headers.get('strict-transport-security')).toBe('max-age=31536000')
    } finally {
      process.env.NODE_ENV = before
    }
  })

  it('redirects the bare base path to a trailing slash', async () => {
    const res = await get('/cms?x=1')
    expect(res.status).toBe(308)
    expect(res.headers.get('location')).toBe('/cms/?x=1')
  })

  it('serves hashed assets with long-lived caching', async () => {
    const res = await get('/cms/assets/app-abc123.js')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(await res.text()).toContain("console.log('app')")
    expect((await get('/cms/assets/missing.js')).status).toBe(404)
  })

  it('sends security headers (NFR-SEC-04)', async () => {
    const res = await get('/cms/')
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'")
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(res.headers.get('referrer-policy')).toBe('same-origin')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it("lets the admin send large files to the storage's upload origins", async () => {
    const csp = (h: Record<string, string>) => h['content-security-policy'] ?? ''
    expect(csp(securityHeaders())).toContain("connect-src 'self';")
    expect(csp(securityHeaders(['https://vercel.com', 'https://vercel.com']))).toContain(
      "connect-src 'self' https://vercel.com;",
    )
    // Nothing that could end the directive.
    expect(csp(securityHeaders(["https://x.test; script-src 'unsafe-inline'"]))).toContain(
      "connect-src 'self';",
    )
    const handler = adminHandlerFor(
      {
        admin: { path: '/cms', locale: 'en', brand: {}, siteURL: '' },
        routes: { api: '/api/cms' },
        upload: { storage: { uploadOrigins: ['https://bucket.s3.eu-central-1.amazonaws.com'] } },
      },
      { appDir },
    )
    const res = await handler(new Request('http://x.test/cms/'))
    expect(res.headers.get('content-security-policy')).toContain(
      "connect-src 'self' https://bucket.s3.eu-central-1.amazonaws.com;",
    )
  })

  it('never serves files outside the app directory', async () => {
    for (const path of [
      '/cms/../secret.txt',
      '/cms/%2e%2e/secret.txt',
      '/cms/assets/..%2f..%2fsecret.txt',
      '/cms/%2e%2e%2fsecret.txt',
    ]) {
      const res = await get(path)
      expect(await res.text(), path).not.toContain('secret')
    }
    expect((await get('/cms/%E0%A4%A')).status).toBe(400)
  })

  it('does not serve the raw shell file', async () => {
    expect(await (await get('/cms/shell.html')).text()).toContain('<base href="/cms/">')
  })

  it('rejects other methods and paths', async () => {
    expect((await get('/cms/', 'POST')).status).toBe(405)
    expect((await get('/other')).status).toBe(404)
    expect((await get('/cms/', 'HEAD')).status).toBe(200)
  })
})

describe('renderShell', () => {
  it('escapes injected values', () => {
    const html = renderShell('<head></head>', { basePath: '/a"b' })
    expect(html).toContain('<base href="/a&quot;b/">')
  })

  it('passes the brand to the app, escaped', () => {
    const html = renderShell('<head></head>', {
      brand: { name: 'Acme "Co" <x>', logo: '/logo.svg', color: '#0f766e' },
    })
    const content = /<meta name="easy-cms" content="([^"]*)">/.exec(html)?.[1] ?? ''
    expect(content).not.toContain('<')
    const settings = JSON.parse(
      content
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&amp;/g, '&'),
    )
    expect(settings.brand).toEqual({ name: 'Acme "Co" <x>', logo: '/logo.svg', color: '#0f766e' })
  })

  it("titles the page with the brand's name, and carries the config's texts (#525)", () => {
    const source = '<head><title>Easy CMS</title></head>'
    const html = renderShell(source, {
      brand: { name: 'Acme <Sales>' },
      messages: { th: { 'dashboard.subtitle': 'งานขาย' } },
    })
    expect(html).toContain('<title>Acme &lt;Sales&gt;</title>')
    expect(html).not.toContain('Easy CMS')
    expect(settingsOf(html).messages).toEqual({ th: { 'dashboard.subtitle': 'งานขาย' } })
    // Without a brand or texts: as before.
    const plain = renderShell(source, {})
    expect(plain).toContain('<title>Easy CMS</title>')
    expect(settingsOf(plain).messages).toBeUndefined()
  })

  const settingsOf = (html: string) =>
    JSON.parse(
      (/<meta name="easy-cms" content="([^"]*)">/.exec(html)?.[1] ?? '').replace(/&quot;/g, '"'),
    )

  it('trims slashes from paths in linear time', async () => {
    const { trimSlashes } = await import('../server/shell.js')
    expect(['admin', '/admin/', '//admin//', '/', ''].map(trimSlashes)).toEqual([
      '/admin',
      '/admin',
      '/admin',
      '/',
      '/',
    ])
    const started = performance.now()
    trimSlashes(`${'/'.repeat(100_000)}a`)
    expect(performance.now() - started).toBeLessThan(200)
  })

  it('turns on Studio mode only when asked, and the handler never does', async () => {
    expect(settingsOf(renderShell('<head></head>')).studio).toBeUndefined()
    const studio = renderShell('<head></head>', { studio: { origin: 'https://studio.test' } })
    expect(settingsOf(studio).studio).toEqual({ origin: 'https://studio.test' })
    // The same function, without Node's modules, for Studio's page.
    const shell = await import('../server/shell.js')
    expect(shell.renderShell).toBe(renderShell)
  })
})

describe('without the trailing slash redirect', () => {
  it('serves the shell at the bare base path', async () => {
    const bare = createAdminHandler({ appDir, basePath: '/cms', trailingSlashRedirect: false })
    const res = await bare(new Request('http://x.test/cms'))
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('<base href="/cms/">')
  })
})

describe('theme (#389)', () => {
  const ICON =
    '<link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3Crect fill=\'%232f6f5e\'/%3E%3C/svg%3E" />'
  const source = `<head><title>Easy CMS</title>${ICON}<link rel="stylesheet" href="./assets/app.css"></head>`

  it("adds the font's origins to the CSP, Google Fonts' file host by itself", () => {
    const csp = (h: Record<string, string>) => h['content-security-policy'] ?? ''
    const google = csp(
      securityHeaders([], {
        family: 'IBM Plex Sans Thai',
        stylesheet: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai',
      }),
    )
    expect(google).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;")
    expect(google).toContain("font-src 'self' data: https://fonts.gstatic.com;")
    const bunny = csp(
      securityHeaders(['https://upload.test'], {
        family: 'Inter',
        stylesheet: 'https://fonts.bunny.net/css?family=inter',
        origins: ['https://fonts.bunny.net'],
      }),
    )
    expect(bunny).toContain("style-src 'self' 'unsafe-inline' https://fonts.bunny.net;")
    expect(bunny).toContain("font-src 'self' data: https://fonts.bunny.net;")
    expect(bunny).toContain("connect-src 'self' https://upload.test;")
    // A stylesheet on the site itself, and nothing that could end a directive.
    const own = csp(
      securityHeaders([], {
        family: 'Brand',
        stylesheet: '/fonts.css',
        origins: ["https://x.test; script-src 'unsafe-inline'"],
      }),
    )
    expect(own).toContain("style-src 'self' 'unsafe-inline';")
    expect(own).toContain("font-src 'self' data:;")
    expect(own).not.toContain("script-src 'unsafe-inline'")
  })

  it("links the favicon, the font and admin.css after the app's own CSS", () => {
    const html = renderShell(source, {
      brand: {
        favicon: '/favicon.png',
        font: { family: 'Inter', stylesheet: 'https://fonts.bunny.net/css?family=inter&x="y"' },
      },
      css: ['/api/cms/admin/ui/css/0.css', '/api/cms/admin/ui/css/1.css'],
    })
    expect(html).toContain('<link rel="icon" type="image/png" href="/favicon.png">')
    expect(html).not.toContain('%232f6f5e')
    const app = html.indexOf('./assets/app.css')
    const font = html.indexOf('https://fonts.bunny.net/css?family=inter&amp;x=&quot;y&quot;')
    const first = html.indexOf(
      '<link rel="stylesheet" href="/api/cms/admin/ui/css/0.css" data-ecms-css>',
    )
    const second = html.indexOf('/api/cms/admin/ui/css/1.css')
    expect(app).toBeGreaterThan(-1)
    expect(font).toBeGreaterThan(app)
    expect(first).toBeGreaterThan(font)
    expect(second).toBeGreaterThan(first)
  })

  it("draws the admin's icon in the brand's color, and leaves it alone without one", () => {
    expect(renderShell(source, { brand: { color: '#aa3300' } })).toContain("fill='%23aa3300'")
    const plain = renderShell(source, {})
    expect(plain).toContain(ICON)
    expect(plain).not.toContain('data-ecms-css')
    // An icon of any other type: no `type` guessed.
    expect(renderShell(source, { brand: { favicon: 'https://cdn.test/icon' } })).toContain(
      '<link rel="icon" href="https://cdn.test/icon">',
    )
  })

  it('links admin.css from a resolved config, and sends its CSP', async () => {
    const handler = adminHandlerFor(
      {
        admin: {
          path: '/cms',
          locale: 'en',
          brand: { font: { family: 'Inter', origins: ['https://fonts.bunny.net'] } },
          siteURL: '',
          css: ['./a.css', '@acme/theme/admin.css'],
        },
        routes: { api: '/api/content/' },
      },
      { appDir },
    )
    const res = await handler(new Request('http://x.test/cms/'))
    const html = await res.text()
    expect(html).toContain('href="/api/content/admin/ui/css/0.css" data-ecms-css')
    expect(html).toContain('href="/api/content/admin/ui/css/1.css" data-ecms-css')
    expect(res.headers.get('content-security-policy')).toContain(
      "font-src 'self' data: https://fonts.bunny.net;",
    )
  })
})

describe('adminHandlerFor', () => {
  it('takes its paths, language and brand from a resolved config', async () => {
    const admin = adminHandlerFor(
      {
        admin: { path: '/backoffice', locale: 'th', brand: { name: 'Acme' }, siteURL: '' },
        routes: { api: '/api/cms' },
      },
      { siteURL: '/', appDir },
    )
    const redirect = await admin(new Request('http://cms.test/backoffice'))
    expect(redirect.status).toBe(308)
    expect(redirect.headers.get('location')).toBe('/backoffice/')
    const html = await (await admin(new Request('http://cms.test/backoffice/'))).text()
    expect(html).toContain('Acme')
    expect(html).toContain('&quot;locale&quot;:&quot;th&quot;')
    expect(html).toContain('&quot;siteURL&quot;:&quot;/&quot;')
  })
})
