/**
 * The SPA's HTML shell and the settings injected into it, without Node's modules: the admin
 * handler uses it, and Studio (ADR-0074) renders the shell in a browser (`@easy-cms/admin/shell`).
 */

/** The SPA's HTML entry inside the app directory. */
export const SHELL_FILE = 'shell.html'

export interface ShellOptions {
  /** Where the admin UI is served. Default `/admin`. */
  readonly basePath?: string
  /** Where the REST API is served. Default `/api/cms`. */
  readonly apiPath?: string
  /** Default UI language before the user picks one. Default `en`. */
  readonly locale?: 'en' | 'th'
  /** Name, logo, main color, font and favicon of the admin (`admin.brand` in the config). */
  readonly brand?: ShellBrand
  /**
   * Stylesheets linked after the admin's own (`admin.css`), as URLs, e.g.
   * `/api/cms/admin/ui/css/0.css`. `adminHandlerFor` fills it in.
   */
  readonly css?: readonly string[]
  /** The config's own texts by language (`admin.messages`), e.g. for the login page. */
  readonly messages?: { readonly [locale: string]: Readonly<Record<string, string>> }
  /** The public site, for the "View site" link (`admin.siteURL`). Empty: no link. */
  readonly siteURL?: string
  /**
   * Studio mode (ADR-0074), outside semver: the admin runs in a frame of the page at `origin`,
   * which may tell it to load the schema again (`{ type: 'easy-cms:reload' }`). It has no Log out:
   * Studio's Service Worker signs every request in.
   */
  readonly studio?: { readonly origin: string }
}

/** `admin.brand`: what the shell and the app read of it. */
export interface ShellBrand {
  readonly name?: string
  readonly logo?: string
  readonly color?: string
  readonly font?: {
    readonly family: string
    readonly stylesheet?: string
    readonly origins?: readonly string[]
  }
  readonly favicon?: string
}

const escapeText = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
/** `/path` from `path`, `/path/` or `//path//`: one slash in front, none at the end. */
export function trimSlashes(path: string): string {
  // A loop, not /^\/+|\/+$/: that regex takes quadratic time on long runs of slashes.
  let start = 0
  let end = path.length
  while (start < end && path[start] === '/') start++
  while (end > start && path[end - 1] === '/') end--
  return `/${path.slice(start, end)}`
}

/** Injects `<base href>` and the settings the app reads at startup into the shell HTML. */
export function renderShell(source: string, options: ShellOptions = {}): string {
  const basePath = trimSlashes(options.basePath ?? '/admin')
  const settings = JSON.stringify({
    adminPath: basePath,
    apiPath: trimSlashes(options.apiPath ?? '/api/cms'),
    locale: options.locale ?? 'en',
    brand: options.brand ?? {},
    ...(options.messages && Object.keys(options.messages).length
      ? { messages: options.messages }
      : {}),
    siteURL: options.siteURL ?? '',
    ...(options.studio ? { studio: { origin: options.studio.origin } } : {}),
  })
  // The tab's title before the app runs: the brand's, not "Easy CMS" (ADR-0078).
  const name = options.brand?.name?.trim()
  let html = name
    ? source.replace(/<title>[^<]*<\/title>/, `<title>${escapeText(name)}</title>`)
    : source
  // The tab's icon: the brand's, or the admin's own in the brand's color.
  const icon = faviconLink(html, options.brand)
  if (icon) {
    const current = iconLink(html)
    html = current
      ? html.replace(current, () => icon)
      : html.replace('</head>', `  ${icon}\n  </head>`)
  }
  // The font's stylesheet and `admin.css`, after the app's own CSS so they win.
  const stylesheet = options.brand?.font?.stylesheet
  const links = [
    ...(stylesheet ? [`<link rel="stylesheet" href="${escapeAttr(stylesheet)}">`] : []),
    ...(options.css ?? []).map(
      (href) => `<link rel="stylesheet" href="${escapeAttr(href)}" data-ecms-css>`,
    ),
  ].map((link) => `  ${link}\n  `)
  if (links.length) html = html.replace('</head>', () => `${links.join('')}</head>`)
  return html.replace(
    '<head>',
    `<head>\n    <base href="${escapeAttr(`${basePath}/`)}">\n    <meta name="easy-cms" content="${escapeAttr(settings)}">`,
  )
}

const ICON_TYPES: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  ico: 'image/x-icon',
}

/** The shell's default icon is drawn in this color; `admin.brand.color` replaces it. */
const ICON_COLOR = '%232f6f5e'

/** The `<link rel="icon">` for the brand, `undefined` to keep the shell's. */
function faviconLink(html: string, brand: ShellBrand | undefined): string | undefined {
  const favicon = brand?.favicon
  if (favicon) {
    const path = favicon.split(/[?#]/, 1)[0] ?? ''
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
    const type = Object.hasOwn(ICON_TYPES, extension) ? ICON_TYPES[extension] : undefined
    return `<link rel="icon"${type ? ` type="${type}"` : ''} href="${escapeAttr(favicon)}">`
  }
  const color = brand?.color
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined
  const current = iconLink(html)
  return current?.includes(ICON_COLOR)
    ? current.replace(ICON_COLOR, `%23${color.slice(1)}`)
    : undefined
}

/** The shell's `<link rel="icon" …>`, found without a regular expression (the shell is input). */
function iconLink(html: string): string | undefined {
  const start = html.indexOf('<link rel="icon"')
  if (start === -1) return undefined
  const end = html.indexOf('>', start)
  return end === -1 ? undefined : html.slice(start, end + 1)
}
