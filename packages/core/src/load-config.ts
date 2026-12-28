import type { Config, ResolvedConfig } from './config.js'
import { resolveConfig } from './resolve-config.js'
import { fileExists, resolveModule, resolvePath } from './runtime/node/files.js'

export const CONFIG_FILE_NAMES = [
  'easy-cms.config.ts',
  'easy-cms.config.mts',
  'easy-cms.config.js',
  'easy-cms.config.mjs',
] as const

export interface LoadConfigOptions {
  /** Directory to search. Default `process.cwd()`. */
  readonly cwd?: string
  /** Explicit config file path, relative to `cwd`. */
  readonly configFile?: string
}

/** Finds the config file in `cwd`, returning its absolute path or `undefined`. */
export function findConfigFile(cwd: string = process.cwd()): string | undefined {
  for (const name of CONFIG_FILE_NAMES) {
    // turbopackIgnore: a runtime lookup; without it Next traces the whole project into the build.
    const path = resolvePath(/* turbopackIgnore: true */ cwd, name)
    if (fileExists(path)) return path
  }
  return undefined
}

/** Entries of `graphql`, which checks that its types come from one copy of itself. */
const GRAPHQL_ENTRIES = [
  'graphql',
  ...['error', 'execution', 'language', 'type', 'utilities', 'validation'].map(
    (entry) => `graphql/${entry}`,
  ),
]

/**
 * What imports the project's TypeScript files. jiti picks a package's `node` or `import` export
 * and Node its `module-sync` one, which in graphql 17 are different files: types made in the
 * config (`graphqlPlugin({ extend })`) would not be the ones the plugin knows. So jiti is told
 * which files Node picks.
 */
async function loaderFor(file: string) {
  // Loaded when used: jiti needs Node at import time, and runtimes without a disk never load a
  // config file (ADR-0067).
  const { createJiti } = await import('jiti')
  const alias: Record<string, string> = {}
  for (const entry of GRAPHQL_ENTRIES) {
    try {
      alias[entry] = resolveModule(entry, file)
    } catch {
      // The project has no graphql, or not this entry.
    }
  }
  return createJiti(import.meta.url, { moduleCache: false, interopDefault: false, alias })
}

/**
 * Imports a config file without resolving or validating it.
 * Build tools use this to read hints (e.g. `db.bundle`) when env vars may be missing.
 */
export async function importConfig(file: string): Promise<Config | undefined> {
  const jiti = await loaderFor(file)
  const mod = await jiti.import<{ default?: Config }>(file)
  return mod.default
}

/**
 * Imports a TypeScript or JavaScript module of the project (a data migration, `easy-cms/seed.ts`)
 * and returns its default export.
 */
export async function importDefault(file: string): Promise<unknown> {
  const jiti = await loaderFor(file)
  const mod = await jiti.import<{ default?: unknown }>(file)
  return mod.default
}

/** Loads `easy-cms.config.ts` (or `.mts`/`.js`/`.mjs`) and resolves it. */
export async function loadConfig(options: LoadConfigOptions = {}): Promise<ResolvedConfig> {
  const cwd = options.cwd ?? process.cwd()
  const file = options.configFile ? resolvePath(cwd, options.configFile) : findConfigFile(cwd)

  if (!file || !fileExists(file)) {
    const looked = options.configFile ?? CONFIG_FILE_NAMES.join(', ')
    throw new Error(
      `Easy CMS config not found in ${cwd} (looked for ${looked}).\n    → create one with create-easy-cms (\`npm create easy-cms\`, or pnpm, yarn or bun create easy-cms)`,
    )
  }

  const jiti = await loaderFor(file)
  const mod = await jiti.import<{ default?: Config }>(file)
  if (!mod.default) {
    throw new Error(`${file} has no default export.\n    → export default defineConfig({ ... })`)
  }
  return resolveConfig(mod.default)
}
