import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  createCommand,
  dlx,
  execBin,
  installArgs,
  isPackageManager,
  PACKAGE_MANAGERS,
  type PackageManager,
  runScript,
} from './commands.js'
import { decodeStudioLink, packagesIn, type StudioConfig, StudioLinkError } from './studio-link.js'
import { findTemplate, seedFile, type Template, templateList } from './studio-templates.js'
import { configTemplate, type DatabaseChoice, nextAdminRoute, nextApiRoute } from './templates.js'

export * from './commands.js'
export * from './studio-link.js'
export { TEMPLATES } from './studio-templates.js'

export type Framework = 'nuxt' | 'next'
/** Where Easy CMS runs: inside a Nuxt or Next.js app, or as its own server. */
export type Target = Framework | 'standalone'

export interface IO {
  readonly out: (line: string) => void
  readonly err: (line: string) => void
  readonly interactive: boolean
  readonly prompt?: (question: string) => Promise<string>
  /** Runs a command (the package manager). Returns the exit code; 127 when it isn't installed. */
  readonly exec?: (command: string, args: string[], cwd: string) => Promise<number>
  /** Runs a command and returns what it printed, or `null` if it failed. */
  readonly capture?: (command: string, args: string[], cwd: string) => Promise<string | null>
}

const NOT_FOUND = 127

const defaultIO: IO = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  prompt: async (question) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    try {
      return (await rl.question(question)).trim()
    } finally {
      rl.close()
    }
  },
  exec: (command, args, cwd) =>
    new Promise((done) => {
      const child = spawn(command, args, {
        cwd,
        stdio: 'inherit',
        shell: process.platform === 'win32',
      })
      child.on('close', (code) => done(code ?? 1))
      child.on('error', (error) =>
        done((error as NodeJS.ErrnoException).code === 'ENOENT' ? NOT_FOUND : 1),
      )
    }),
  capture: (command, args, cwd) =>
    new Promise((done) => {
      const child = spawn(command, args, { cwd, shell: process.platform === 'win32' })
      let output = ''
      child.stdout?.on('data', (chunk) => {
        output += String(chunk)
      })
      child.on('close', (code) => done(code === 0 ? output.trim() : null))
      child.on('error', () => done(null))
    }),
}

const HELP = `Usage: create-easy-cms [dir] [options]

Adds Easy CMS to the Nuxt or Next.js project in [dir] (default: current directory).
In an empty or new directory it sets up a standalone Easy CMS server instead, the
backend for a Vite, React, Vue or static frontend.

Options:
  --standalone            Set up a standalone server even in an existing project
  --db <sqlite|postgres>  Database (default: ask, or sqlite with --yes)
  --from <link>           easy-cms.config.ts from a Studio link (studio.easycms.dev)
  --template <name>       A Studio template (crm, booking…) with its sample data
  --yes, -y               Accept the defaults without asking
  --pm <npm|pnpm|yarn|bun>  Package manager (default: the project's, or the one running this)
  --skip-install          Write files only; install the packages yourself
  -h, --help              Show help
`

/** Detects the framework from package.json dependencies. */
export function detectFramework(pkg: Record<string, unknown>): Framework | undefined {
  const deps = { ...(pkg.dependencies as object), ...(pkg.devDependencies as object) } as Record<
    string,
    string
  >
  if (deps.nuxt) return 'nuxt'
  if (deps.next) return 'next'
  return undefined
}

/**
 * The package manager to use: `--pm`, then package.json's `packageManager` (Corepack), then the
 * lockfile, then the one running this (`npm create`, `pnpm create`…), else npm.
 */
export function detectPackageManager(dir: string, explicit?: PackageManager): PackageManager {
  if (explicit) return explicit
  const declared = packageManagerField(dir)
  if (declared) return declared
  if (existsSync(join(dir, 'pnpm-lock.yaml'))) return 'pnpm'
  if (existsSync(join(dir, 'yarn.lock'))) return 'yarn'
  if (existsSync(join(dir, 'bun.lock')) || existsSync(join(dir, 'bun.lockb'))) return 'bun'
  if (existsSync(join(dir, 'package-lock.json'))) return 'npm'
  const agent = process.env.npm_config_user_agent ?? ''
  for (const pm of ['pnpm', 'yarn', 'bun'] as const) if (agent.startsWith(`${pm}/`)) return pm
  return 'npm'
}

function readPackage(dir: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  } catch {
    return undefined
  }
}

/** `"packageManager": "pnpm@10.12.1"` → `pnpm`. */
function packageManagerField(dir: string): PackageManager | undefined {
  const field = readPackage(dir)?.packageManager
  const name = typeof field === 'string' ? field.split('@')[0] : undefined
  return isPackageManager(name) ? name : undefined
}

/** Yarn 2 or later ("Berry"), whose default Plug'n'Play install Easy CMS does not support yet. */
export async function isYarnBerry(dir: string, io: IO): Promise<boolean> {
  const field = readPackage(dir)?.packageManager
  if (typeof field === 'string' && field.startsWith('yarn@'))
    return Number.parseInt(field.slice(5), 10) >= 2
  if (existsSync(join(dir, '.yarnrc.yml'))) return true
  const lock = join(dir, 'yarn.lock')
  if (existsSync(lock)) return readFileSync(lock, 'utf8').includes('__metadata:')
  const version = io.capture ? await io.capture('yarn', ['--version'], dir) : null
  return version !== null && Number.parseInt(version, 10) >= 2
}

function ownVersion(): string {
  try {
    const pkg = JSON.parse(
      readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'),
    )
    return pkg.version && pkg.version !== '0.0.0' ? `^${pkg.version}` : 'latest'
  } catch {
    return 'latest'
  }
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/

/** -1, 0 or 1: how `a` compares to `b` (plain x.y.z versions). */
function compareVersions(a: string, b: string): number {
  const [x, y] = [SEMVER.exec(a), SEMVER.exec(b)]
  if (!x || !y) return 0
  for (let i = 1; i <= 3; i++) {
    const diff = Number(x[i]) - Number(y[i])
    if (diff !== 0) return Math.sign(diff)
  }
  return 0
}

/**
 * The range to install for a config from Studio made with Easy CMS `made`: at least that version
 * when it is newer than this create-easy-cms in the same major (the config may use what came
 * in it); else this create-easy-cms's own, which runs older configs of its major. Across
 * majors, its own too, with a note (#483).
 */
export function rangeFor(made: string | undefined, own: string = ownVersion()): string {
  const installing = own.replace(/^\^/, '')
  if (!made || !SEMVER.test(made) || !SEMVER.test(installing)) return own
  if (made.split('.')[0] !== installing.split('.')[0]) return own
  return compareVersions(made, installing) > 0 ? `^${made}` : own
}

export function packagesFor(
  target: Target,
  db: DatabaseChoice,
  /** More `@easy-cms/*` packages the config imports (a config from Studio). */
  more: readonly string[] = [],
  /** The range for every `@easy-cms` package (`rangeFor`); this create-easy-cms's own by default. */
  v: string = ownVersion(),
): { deps: string[]; devDeps: string[] } {
  // Standalone: the `easy-cms` CLI is the server, so it is a runtime dependency.
  const deps =
    target === 'standalone'
      ? [`@easy-cms/core@${v}`, `easy-cms@${v}`]
      : [`@easy-cms/core@${v}`, `@easy-cms/${target}@${v}`]
  if (db === 'sqlite') deps.push(`@easy-cms/db-sqlite@${v}`)
  else deps.push(`@easy-cms/db-postgres@${v}`, '@electric-sql/pglite')
  for (const name of more) {
    const spec = `${name}@${v}`
    if (!deps.includes(spec)) deps.push(spec)
  }
  return { deps, devDeps: target === 'standalone' ? [] : [`easy-cms@${v}`] }
}

/** The database a config imports an adapter for, if one. */
export function databaseIn(code: string): DatabaseChoice | undefined {
  const packages = packagesIn(code)
  if (packages.includes('@easy-cms/db-postgres')) return 'postgres'
  if (packages.includes('@easy-cms/db-sqlite')) return 'sqlite'
  return undefined
}

/** Runs create-easy-cms and returns the exit code. */
export async function run(argv: readonly string[], io: IO = defaultIO): Promise<number> {
  let values: {
    db?: string
    from?: string
    template?: string
    yes?: boolean
    pm?: string
    standalone?: boolean
    'skip-install'?: boolean
    help?: boolean
  }
  let positionals: string[]
  try {
    ;({ values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        db: { type: 'string' },
        from: { type: 'string' },
        template: { type: 'string' },
        yes: { type: 'boolean', short: 'y' },
        pm: { type: 'string' },
        standalone: { type: 'boolean' },
        'skip-install': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    }))
  } catch (error) {
    io.err((error as Error).message)
    io.err(HELP)
    return 1
  }
  if (values.help) {
    io.out(HELP)
    return 0
  }

  // Read first: a bad link or template stops before anything is written.
  let studio: StudioConfig | undefined
  let template: Template | undefined
  if (values.from !== undefined && values.template !== undefined) {
    io.err('Choose one: --from or --template.')
    return 1
  }
  if (values.template !== undefined) {
    template = findTemplate(values.template)
    if (!template) {
      io.err(
        `${values.template ? `No template "${values.template}"` : '--template needs a name'}. The templates:\n${templateList()}`,
      )
      return 1
    }
    // A template is a config from Studio, made with this version.
    studio = { code: template.config }
  }
  if (values.from !== undefined) {
    try {
      studio = await decodeStudioLink(values.from)
    } catch (error) {
      if (!(error instanceof StudioLinkError)) throw error
      io.err(error.message)
      return 1
    }
  }

  if (values.pm !== undefined && !isPackageManager(values.pm)) {
    io.err(`--pm must be one of ${PACKAGE_MANAGERS.join(', ')} (got "${values.pm}")`)
    return 1
  }
  const dir = resolve(positionals[0] ?? process.cwd())
  const pm = detectPackageManager(dir, values.pm as PackageManager | undefined)
  const pkgFile = join(dir, 'package.json')
  const hasPackage = existsSync(pkgFile)
  const framework = hasPackage
    ? detectFramework(JSON.parse(await readFile(pkgFile, 'utf8')))
    : undefined
  let target: Target | undefined = values.standalone ? 'standalone' : framework
  if (!target && !hasPackage) {
    // A new or empty directory: nothing to add Easy CMS to, so it becomes the server itself.
    target = 'standalone'
  } else if (!target) {
    const question =
      'This is not a Nuxt or Next.js project. Set up a standalone Easy CMS server here? [Y/n] '
    // Only on request: an existing frontend (e.g. a Vite app) rarely wants server packages added.
    const yes =
      !values.yes && io.interactive && io.prompt ? !/^n/i.test(await io.prompt(question)) : false
    if (!yes) {
      io.err('This does not look like a Nuxt or Next.js project (no "nuxt" or "next" dependency).')
      io.err(
        `Create one first (\`${dlx(pm, 'nuxi init my-app')}\`, \`${createCommand(pm, 'next-app', 'my-app')}\`), or run with --standalone.`,
      )
      return 1
    }
    target = 'standalone'
  }

  let db = values.db as DatabaseChoice | undefined
  if (db !== undefined && db !== 'sqlite' && db !== 'postgres') {
    io.err(`--db must be "sqlite" or "postgres" (got "${db}")`)
    return 1
  }
  // A config from Studio names its database: the packages follow it.
  const studioDb = studio ? databaseIn(studio.code) : undefined
  if (studioDb && db && db !== studioDb) {
    io.err(
      `--db ${db}, but the config from Studio uses ${studioDb}: change db in it, or leave out --db`,
    )
    return 1
  }
  db ??= studioDb
  if (!db) {
    if (!values.yes && io.interactive && io.prompt) {
      const answer = (
        await io.prompt('Database? [1] SQLite (default)  [2] Postgres (PGlite locally): ')
      ).toLowerCase()
      db = answer === '2' || answer.startsWith('p') ? 'postgres' : 'sqlite'
    } else {
      db = 'sqlite'
    }
  }

  io.out(
    target === 'standalone'
      ? `Setting up a standalone Easy CMS server in ${relative(process.cwd(), dir) || '.'} (${db}).`
      : `Adding Easy CMS to this ${target === 'nuxt' ? 'Nuxt' : 'Next.js'} project (${db}).`,
  )
  const changes: string[] = []
  const notes: string[] = []

  // easy-cms.config.ts
  const configFile = join(dir, 'easy-cms.config.ts')
  if (studio) {
    await mkdir(dir, { recursive: true })
    // Never over a config already there: beside it, to compare.
    const file = existsSync(configFile) ? join(dir, 'easy-cms.config.studio.ts') : configFile
    await writeFile(file, studio.code.endsWith('\n') ? studio.code : `${studio.code}\n`)
    changes.push(
      `created ${relative(dir, file)} from ${template ? `the ${template.name} template` : 'the Studio link'}`,
    )
    if (file !== configFile)
      notes.push('easy-cms.config.ts already exists: the config from Studio is beside it.')
    if (!studioDb)
      notes.push(`The config from Studio has no database adapter: set db (${db}) in it.`)
    const made = studio.version
    const installing = ownVersion().replace(/^\^/, '')
    if (made && installing !== 'latest' && made.split('.')[0] !== installing.split('.')[0])
      notes.push(
        `The config was made in Studio with Easy CMS ${made}; this installs ${installing}.`,
      )
    else if (made && rangeFor(made) !== ownVersion())
      notes.push(
        `The config was made in Studio with Easy CMS ${made}, newer than this create-easy-cms (${installing}): it installs ${made} or later.`,
      )
  } else if (existsSync(configFile)) {
    notes.push('easy-cms.config.ts already exists; left unchanged.')
  } else {
    await mkdir(dir, { recursive: true })
    await writeFile(configFile, configTemplate(db, { standalone: target === 'standalone' }))
    changes.push('created easy-cms.config.ts')
  }

  // .env with a random secret (FR-INS-03)
  const envFile = join(dir, '.env')
  const env = existsSync(envFile) ? await readFile(envFile, 'utf8') : ''
  if (!/^EASY_CMS_SECRET=\S+/m.test(env)) {
    const secret = randomBytes(32).toString('hex')
    await writeFile(
      envFile,
      `${env}${env && !env.endsWith('\n') ? '\n' : ''}EASY_CMS_SECRET=${secret}\n`,
    )
    changes.push('added EASY_CMS_SECRET to .env')
  }

  // .gitignore
  const ignoreFile = join(dir, '.gitignore')
  const ignore = existsSync(ignoreFile) ? await readFile(ignoreFile, 'utf8') : ''
  const wanted = ['.env', 'cms.db*', 'uploads/', 'backups/', '.pglite/'].filter(
    (entry) => !ignore.split('\n').some((line) => line.trim() === entry),
  )
  if (wanted.length) {
    const block = `\n# Easy CMS\n${wanted.join('\n')}\n`
    await writeFile(
      ignoreFile,
      `${ignore}${ignore && !ignore.endsWith('\n') ? '\n' : ''}${block.trimStart()}`,
    )
    changes.push(`added ${wanted.join(', ')} to .gitignore`)
  }

  if (target === 'nuxt') await setupNuxt(dir, changes, notes)
  else if (target === 'next') await setupNext(dir, changes, notes)
  else await setupStandalone(dir, changes)
  if (template) await addSeed(dir, template, changes, notes)

  // Yarn 2+: node_modules instead of Plug'n'Play, which native packages (libsql) and the
  // frameworks don't fully work with.
  if (pm === 'yarn' && !existsSync(join(dir, '.yarnrc.yml')) && (await isYarnBerry(dir, io))) {
    await writeFile(join(dir, '.yarnrc.yml'), 'nodeLinker: node-modules\n')
    changes.push("created .yarnrc.yml (nodeLinker: node-modules; Plug'n'Play is not supported)")
  }

  for (const change of changes) io.out(`  ✓ ${change}`)
  for (const note of notes) io.out(`  • ${note}`)

  const { deps, devDeps } = packagesFor(
    target,
    db,
    studio ? packagesIn(studio.code) : [],
    rangeFor(studio?.version),
  )
  if (values['skip-install']) {
    io.out('\nInstall the packages:')
    io.out(`  ${pm} ${installArgs(pm, deps, false).join(' ')}`)
    if (devDeps.length) io.out(`  ${pm} ${installArgs(pm, devDeps, true).join(' ')}`)
  } else if (io.exec) {
    io.out(`\nInstalling with ${pm}…`)
    const code =
      (await io.exec(pm, installArgs(pm, deps, false), dir)) ||
      (devDeps.length ? await io.exec(pm, installArgs(pm, devDeps, true), dir) : 0)
    if (code !== 0) {
      const missing =
        code === NOT_FOUND
          ? `\n${pm} is not installed. ${INSTALL_HINT[pm]}, or choose another with --pm.`
          : '\nInstalling failed.'
      io.err(`${missing} Run it yourself:`)
      io.err(`  ${pm} ${installArgs(pm, deps, false).join(' ')}`)
      if (devDeps.length) io.err(`  ${pm} ${installArgs(pm, devDeps, true).join(' ')}`)
      return 1
    }
  }

  const devCommand = runScript(pm, 'dev')
  const cms = (command: string) => execBin(pm, `easy-cms ${command}`)
  // A template's sample data comes with a user per role, so no first admin to create.
  const seedStep = `${runScript(pm, 'seed')}   (sample data, and a user per role: it prints the password)`
  if (target === 'standalone') {
    const cd = relative(process.cwd(), dir) ? `cd ${relative(process.cwd(), dir)} && ` : ''
    io.out(`
Done. Next:
${
  template
    ? `  1. ${cd}${seedStep}
  2. ${devCommand}   (http://localhost:4000/admin), and sign in as admin@example.com`
    : `  1. ${cd}${devCommand}   (http://localhost:4000/admin)
  2. Create the first admin there (or run: ${cms('admin:create')})`
}
  3. Point your frontend at http://localhost:4000/api/cms and list its origin in \`cors\`
     in easy-cms.config.ts.
  4. Before deploying: ${cms('migrate:create init')}, commit easy-cms/migrations,
     run ${cms('migrate')}, then NODE_ENV=production ${runScript(pm, 'start')}.`)
    return 0
  }
  io.out(`
Done. Next:
${
  template
    ? `  1. ${seedStep}
  2. ${devCommand}, open /admin and sign in as admin@example.com`
    : `  1. ${devCommand}
  2. Open /admin and create the first admin (or run: ${cms('admin:create')})`
}
  3. Before deploying: ${cms('migrate:create init')}, commit easy-cms/migrations,
     and run ${cms('migrate')} where you deploy.
  4. Set EASY_CMS_SECRET in the production environment.${
    target === 'nuxt'
      ? `\n     Nuxt's production server does not read .env: set it on the host, or start with\n     node --env-file=.env .output/server/index.mjs`
      : ''
  }`)
  return 0
}

const INSTALL_HINT: Record<PackageManager, string> = {
  npm: 'Install Node.js from https://nodejs.org',
  pnpm: 'Install it with `npm install -g pnpm` (or `corepack enable`)',
  yarn: 'Install it with `npm install -g yarn` (or `corepack enable`)',
  bun: 'Install it from https://bun.sh',
}

const STANDALONE_SCRIPTS: Record<string, string> = {
  dev: 'easy-cms serve --watch',
  start: 'easy-cms serve',
  migrate: 'easy-cms migrate',
  'migrate:create': 'easy-cms migrate:create',
}

async function setupStandalone(dir: string, changes: string[]) {
  const file = join(dir, 'package.json')
  const existing = existsSync(file)
  const pkg = existing
    ? (JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>)
    : {
        name: basename(dir)
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-'),
        private: true,
        type: 'module',
      }
  const scripts = { ...(pkg.scripts as Record<string, string> | undefined) }
  const added = Object.entries(STANDALONE_SCRIPTS).filter(([name]) => !(name in scripts))
  if (existing && added.length === 0) return
  for (const [name, command] of added) scripts[name] = command
  await writeFile(file, `${JSON.stringify({ ...pkg, scripts }, null, 2)}\n`)
  changes.push(
    existing
      ? `added ${added.map(([name]) => name).join(', ')} scripts to package.json`
      : 'created package.json',
  )
}

/** A template's sample data: easy-cms/seed.ts, and a `seed` script that runs it. */
async function addSeed(dir: string, template: Template, changes: string[], notes: string[]) {
  const file = join(dir, 'easy-cms', 'seed.ts')
  if (existsSync(file)) {
    notes.push(
      `easy-cms/seed.ts already exists; left unchanged (the ${template.name} sample data is not in it).`,
    )
  } else {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, seedFile(template))
    changes.push(`created easy-cms/seed.ts (the ${template.name} sample data)`)
  }
  const pkgFile = join(dir, 'package.json')
  const pkg = JSON.parse(await readFile(pkgFile, 'utf8')) as Record<string, unknown>
  const scripts = { ...(pkg.scripts as Record<string, string> | undefined) }
  if ('seed' in scripts) return
  scripts.seed = 'easy-cms seed'
  await writeFile(pkgFile, `${JSON.stringify({ ...pkg, scripts }, null, 2)}\n`)
  changes.push('added the seed script to package.json')
}

async function setupNuxt(dir: string, changes: string[], notes: string[]) {
  const file = ['nuxt.config.ts', 'nuxt.config.js', 'nuxt.config.mjs']
    .map((f) => join(dir, f))
    .find(existsSync)
  const manual = "add '@easy-cms/nuxt' to `modules` in nuxt.config"
  if (!file) {
    notes.push(`No nuxt.config found: ${manual}.`)
    return
  }
  const source = await readFile(file, 'utf8')
  if (source.includes('@easy-cms/nuxt')) return
  let next: string | undefined
  if (/modules\s*:\s*\[/.test(source)) {
    next = source.replace(/modules\s*:\s*\[/, (match) => `${match}'@easy-cms/nuxt', `)
  } else if (/defineNuxtConfig\(\s*\{/.test(source)) {
    next = source.replace(
      /defineNuxtConfig\(\s*\{/,
      (match) => `${match}\n  modules: ['@easy-cms/nuxt'],`,
    )
  }
  if (next) {
    await writeFile(file, next)
    changes.push(`added @easy-cms/nuxt to modules in ${relative(dir, file)}`)
  } else {
    notes.push(`Could not edit ${relative(dir, file)}: ${manual}.`)
  }
}

async function setupNext(dir: string, changes: string[], notes: string[]) {
  const appDir = existsSync(join(dir, 'src', 'app')) ? join(dir, 'src', 'app') : join(dir, 'app')
  const routes = [
    { file: join(appDir, 'api', 'cms', '[[...path]]', 'route.ts'), template: nextApiRoute },
    { file: join(appDir, 'admin', '[[...path]]', 'route.ts'), template: nextAdminRoute },
  ]
  for (const { file, template } of routes) {
    if (existsSync(file)) {
      notes.push(`${relative(dir, file)} already exists; left unchanged.`)
      continue
    }
    const configImport = relative(dirname(file), join(dir, 'easy-cms.config')).replace(/\\/g, '/')
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, template(configImport))
    changes.push(`created ${relative(dir, file)}`)
  }

  const configFile = ['next.config.ts', 'next.config.mjs', 'next.config.js']
    .map((f) => join(dir, f))
    .find(existsSync)
  const manual =
    "wrap your Next config: `export default withEasyCMS(config)` from '@easy-cms/next/config'"
  if (!configFile) {
    await writeFile(
      join(dir, 'next.config.ts'),
      `import { withEasyCMS } from '@easy-cms/next/config'\n\nexport default withEasyCMS({})\n`,
    )
    changes.push('created next.config.ts')
    return
  }
  const source = await readFile(configFile, 'utf8')
  if (source.includes('withEasyCMS')) return
  // create-next-app exports a named constant (`export default nextConfig`); only rewrite that shape.
  const match = /export\s+default\s+([A-Za-z_$][\w$]*)\s*;?/.exec(source)
  if (!match) {
    notes.push(`Could not edit ${relative(dir, configFile)}: ${manual}.`)
    return
  }
  const updated = `import { withEasyCMS } from '@easy-cms/next/config'\n${source.replace(
    match[0],
    `export default withEasyCMS(${(match[1] as string).trim()})`,
  )}`
  await writeFile(configFile, updated)
  changes.push(`wrapped the config in withEasyCMS() in ${relative(dir, configFile)}`)
}
