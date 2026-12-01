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
  /** Name, logo and main color shown in the admin (`admin.brand` in the config). */
  readonly brand?: { readonly name?: string; readonly logo?: string; readonly color?: string }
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
  const titled = name
    ? source.replace(/<title>[^<]*<\/title>/, `<title>${escapeText(name)}</title>`)
    : source
  return titled.replace(
    '<head>',
    `<head>\n    <base href="${escapeAttr(`${basePath}/`)}">\n    <meta name="easy-cms" content="${escapeAttr(settings)}">`,
  )
}
