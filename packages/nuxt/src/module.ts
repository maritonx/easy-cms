import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  adminCssUrls,
  renderShell,
  SHELL_FILE,
  STRICT_TRANSPORT_SECURITY,
  securityHeaders,
} from '@easy-cms/admin'
import type { Config } from '@easy-cms/core'
import {
  applyPlugins,
  CONFIG_FILE_NAMES,
  DEFAULT_ADMIN_PATH,
  DEFAULT_API_PATH,
  importConfig,
  resolveAdminModule,
} from '@easy-cms/core/internal'
import {
  addImports,
  addServerHandler,
  addServerImports,
  addServerPlugin,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  useLogger,
} from '@nuxt/kit'
import type { NuxtModule } from '@nuxt/schema'
import { protectLockedFiles } from './locked-files.js'
import { missingConfigHint } from './setup-hint.js'

export interface ModuleOptions {
  /** Path to the Easy CMS config, relative to the project root. Default: `easy-cms.config.ts` (or .mts/.js/.mjs). */
  configPath?: string
  /** Use `X-Forwarded-For` for the client IP (login rate limiting). Only enable behind a proxy you control. */
  trustProxy?: boolean
  /**
   * Adds `<meta name="generator" content="Easy CMS">` to every page, so tools that detect a site's
   * software (Wappalyzer) recognize it. It never says the version. Default: `true`.
   */
  generator?: boolean
}

/** Nitro options this module touches. Nitro's own type augmentation is not loaded here. */
interface NitroOptions {
  virtual?: Record<string, string | (() => string)>
  externals?: { inline?: string[]; traceInclude?: string[] }
  publicAssets?: { dir: string; baseURL?: string; maxAge?: number; fallthrough?: boolean }[]
  exportConditions?: string[]
}

const SERVER = '#easy-cms-local-api'
const HANDLER = '#easy-cms-rest-handler'
const ADMIN_SHELL = '#easy-cms-admin-shell'

const module: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
  meta: {
    name: '@easy-cms/nuxt',
    configKey: 'easyCms',
    compatibility: { nuxt: '>=4.0.0' },
  },
  defaults: {
    trustProxy: false,
    generator: true,
  },
  async setup(options, nuxt) {
    const logger = useLogger('easy-cms')
    const { resolve: resolveRuntime } = createResolver(import.meta.url)
    const rootDir = nuxt.options.rootDir

    const configPath = options.configPath
      ? isAbsolute(options.configPath)
        ? options.configPath
        : resolve(rootDir, options.configPath)
      : CONFIG_FILE_NAMES.map((name) => join(rootDir, name)).find((path) => existsSync(path))
    if (!configPath || !existsSync(configPath)) {
      logger.warn(missingConfigHint(rootDir))
      return
    }

    // The raw config (not validated: env vars may be missing at build time) provides
    // admin settings and bundling hints.
    let rawConfig: Config | undefined
    try {
      rawConfig = await importConfig(configPath)
    } catch (error) {
      logger.warn(`Could not read ${configPath} at build time: ${(error as Error).message}`)
    }

    // Paths come from the Easy CMS config (routes.api, admin.path), the single source of truth
    // that media URLs are built from too.
    const apiPath = `/${(rawConfig?.routes?.api ?? DEFAULT_API_PATH).replace(/^\/+|\/+$/g, '')}`
    const adminPath = `/${(rawConfig?.admin?.path ?? DEFAULT_ADMIN_PATH).replace(/^\/+|\/+$/g, '')}`
    // Forward slashes: Rollup accepts them on Windows too, and backslashes would need escaping.
    const slash = (path: string) => path.replace(/\\/g, '/')
    const runtime = (file: string) => JSON.stringify(slash(resolveRuntime(`./runtime/${file}`)))
    const config = JSON.stringify(slash(configPath))
    const nitro = (nuxt.options as unknown as { nitro: NitroOptions }).nitro

    // Virtual modules are always bundled by Nitro, so the user's TypeScript config is compiled
    // with the server in both dev and production.
    nitro.virtual ??= {}
    Object.assign(nitro.virtual, {
      [SERVER]: `import config from ${config}
import { getEasyCMS, getEasyCMSUser } from ${runtime('cms.js')}
export function useEasyCMS() { return getEasyCMS(config) }
export function useEasyCMSUser(event) { return getEasyCMSUser(config, event) }
`,
      [HANDLER]: `import config from ${config}
import { createHandler } from ${runtime('handler.js')}
export default createHandler(config, ${JSON.stringify({ basePath: apiPath, trustProxy: options.trustProxy ?? false })})
`,
    })

    // Types for the virtual module; the config is imported as a type so its literal
    // collection types flow into useEasyCMS(). In the app's types too: typed `$fetch` and
    // `useFetch` routes import the server handlers, which then type-check with the app.
    addTypeTemplate(
      {
        filename: 'types/easy-cms.d.ts',
        getContents: ({ nuxt: n }) => {
          const from = relative(join(n.options.buildDir, 'types'), configPath)
            .replace(/\\/g, '/')
            .replace(/\.(m?ts|m?js)$/, '')
          // No top-level import/export: this must stay a script so the block declares the module.
          return `// Generated by @easy-cms/nuxt
declare module '${SERVER}' {
  import type { AuthUser, EasyCMS } from '@easy-cms/core'
  import type { H3Event } from 'h3'
  type Config = typeof import('${from.startsWith('.') ? from : `./${from}`}').default

  /** The Easy CMS Local API for this server. */
  export function useEasyCMS(): Promise<EasyCMS<Config>>
  /** The logged-in Easy CMS user for this request (session cookie or Bearer token), or null. */
  export function useEasyCMSUser(event: H3Event): Promise<AuthUser | null>
}
`
        },
      },
      { nitro: true, nuxt: true },
    )

    addServerImports([
      { name: 'useEasyCMS', from: SERVER },
      { name: 'useEasyCMSUser', from: SERVER },
    ])
    // Client side: live preview for pages shown in the admin's preview frame.
    addImports({ name: 'useLivePreview', from: resolveRuntime('./runtime/live-preview.js') })
    // Lists and documents kept up to date from realtime (ADR-0070).
    addImports({ name: 'useLive', from: resolveRuntime('./runtime/live.js') })
    addServerHandler({ route: apiPath, handler: HANDLER })
    addServerHandler({ route: `${apiPath}/**`, handler: HANDLER })
    addServerPlugin(resolveRuntime('./runtime/plugin.js'))

    // Which software the site runs, for tools that detect it. A generator of the app's own wins.
    const { head: appHead } = nuxt.options.app
    if (options.generator !== false && !appHead.meta?.some((tag) => tag.name === 'generator'))
      appHead.meta = [...(appHead.meta ?? []), { name: 'generator', content: 'Easy CMS' }]

    // Analytics and consent (ADR-0073): its script on every page when the plugin is installed.
    // The admin is its own app, so it never loads it.
    const analytics = (rawConfig?.plugins ?? []).some(
      (plugin) =>
        (plugin as { info?: { name?: string } }).info?.name === '@easy-cms/plugin-analytics',
    )
    if (analytics) {
      const head = nuxt.options.app.head
      head.script = [...(head.script ?? []), { src: `${apiPath}/analytics.js`, async: true }]
    }

    // The runtime imports the virtual modules, so Nitro must bundle it rather than load it from node_modules.
    const runtimeDir = resolveRuntime('./runtime')
    nitro.externals = {
      ...nitro.externals,
      inline: [...(nitro.externals?.inline ?? []), runtimeDir],
    }

    // What plugins add to the config (admin modules and stylesheets), read from disk at runtime.
    const withPlugins = rawConfig ? await applyPlugins(rawConfig).catch(() => rawConfig) : undefined

    // Admin UI, unless the config turns it off (`admin.enabled: false`, read at build time; the
    // handler checks it again when the server starts).
    const adminEnabled = rawConfig?.admin?.enabled !== false
    if (adminEnabled) {
      // Admin UI: assets as Nitro public assets (CDN-friendly), the HTML shell from a handler
      // that adds security headers and the settings the app reads at startup.
      const adminPackage = createRequire(import.meta.url).resolve('@easy-cms/admin/package.json')
      const adminAppDir = join(dirname(adminPackage), 'dist/app')
      const shellFile = join(adminAppDir, SHELL_FILE)
      const shellOptions = {
        basePath: adminPath,
        apiPath,
        locale: rawConfig?.admin?.locale ?? 'en',
        brand: rawConfig?.admin?.brand ?? {},
        // The site is this Nuxt app.
        siteURL: rawConfig?.admin?.siteURL ?? '/',
        css: adminCssUrls(apiPath, withPlugins?.admin?.css?.length ?? 0),
      }
      const shell = renderShell(readFileSync(shellFile, 'utf8'), shellOptions)
      // In development the shell is read on each request, so a rebuilt admin is picked up.
      nitro.virtual[ADMIN_SHELL] = `import config from ${config}
export { config }
export const basePath = ${JSON.stringify(adminPath)}
export const html = ${JSON.stringify(shell)}
export const headers = ${JSON.stringify(securityHeaders([], rawConfig?.admin?.brand?.font))}
export const hsts = ${JSON.stringify(STRICT_TRANSPORT_SECURITY)}
export const reload = ${nuxt.options.dev ? JSON.stringify({ file: shellFile, options: shellOptions }) : 'null'}
`
      nitro.publicAssets = [
        ...(nitro.publicAssets ?? []),
        // fallthrough: app routes (not files) continue to the shell handler below.
        { dir: adminAppDir, baseURL: adminPath, maxAge: 60 * 60 * 24 * 365, fallthrough: true },
      ]
      const adminHandler = resolveRuntime('./runtime/admin.js')
      addServerHandler({ route: adminPath, handler: adminHandler })
      addServerHandler({ route: `${adminPath}/**`, handler: adminHandler })
    }

    // Node 22.12 and later (what Easy CMS needs) loads a package's `module-sync` export, so the
    // traced output must have that file. Without the condition, Nitro 2.14's tracing ships only
    // the `node` one (graphql 17's index.js) and the server can't find index.mjs at startup.
    nitro.exportConditions = [...(nitro.exportConditions ?? []), 'module-sync']

    // Ship files the database adapter loads dynamically (e.g. libsql's native binary),
    // which Nitro's output tracing cannot find on its own.
    const traceInclude = [...(rawConfig?.db?.bundle?.traceInclude ?? [])]
    // Admin modules and stylesheets (`admin.modules`, `admin.css`, often added by plugins) are
    // read from disk at runtime.
    for (const specifier of [
      ...(withPlugins?.admin?.modules ?? []),
      ...(withPlugins?.admin?.css ?? []),
    ]) {
      const file = resolveAdminModule(specifier, rootDir)
      if (file) traceInclude.push(file)
      else logger.warn(`Admin module "${specifier}" not found from ${rootDir}.`)
    }
    if (traceInclude.length > 0) {
      const externals = nitro.externals ?? {}
      nitro.externals = {
        ...externals,
        traceInclude: [...(externals.traceInclude ?? []), ...traceInclude],
      }
    }

    // The database file changes at runtime; don't restart the dev server for it.
    nuxt.options.ignore.push('**/*.db', '**/*.db-*', 'easy-cms/migrations/**')
    // `nuxi dev` doesn't read that list: it hashes every changed file of the project root,
    // opening and closing it in this process, which drops SQLite's locks on a `file:./cms.db`
    // (see protectLockedFiles). The server resolves the URL from the working directory; the
    // root is the same one when `nuxi dev` runs there. Kept until the process exits: the server
    // keeps its connection across Nuxt restarts.
    if (nuxt.options.dev && rawConfig?.db?.lockedFiles) {
      protectLockedFiles([
        ...new Set([
          ...rawConfig.db.lockedFiles(process.cwd()),
          ...rawConfig.db.lockedFiles(rootDir),
        ]),
      ])
    }
    nuxt.options.watch.push(configPath)

    logger.info(
      adminEnabled
        ? `Easy CMS admin at ${adminPath}, API at ${apiPath}`
        : `Easy CMS API at ${apiPath} (admin.enabled is false: no admin UI)`,
    )
  },
})

export default module
