// What the smoke tests share: a project directory that installs only from the smoke registry,
// and running commands there with what they printed kept for the error annotation.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

export const windows = process.platform === 'win32'

/**
 * Where Corepack keeps the package managers it prepared, as it works it out: the job's `corepack
 * prepare yarn@… --activate` put the matrix's Yarn there, under the runner's home.
 */
function corepackHome() {
  const { COREPACK_HOME, XDG_CACHE_HOME, LOCALAPPDATA } = process.env
  if (COREPACK_HOME) return COREPACK_HOME
  const cache =
    XDG_CACHE_HOME ?? LOCALAPPDATA ?? join(homedir(), windows ? 'AppData/Local' : '.cache')
  return join(cache, 'node', 'corepack')
}

/** A new directory, and the environment that installs only from `registry` into it. */
export function registryRoot(name: string, registry: string) {
  const root = mkdtempSync(join(tmpdir(), `easy-cms-smoke-${name}-`))
  // A home of its own, as on a machine that never ran a package manager: no ~/.npmrc, ~/.yarnrc,
  // ~/.bunfig.toml or caches of the runner's. The tools stay the runner's, on PATH.
  const home = join(root, 'home')
  mkdirSync(home)
  // Only this registry, like a user's default one; no CI or workspace settings leak in.
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home, // Windows: npm, pnpm and Bun find the home here, not in HOME
    // The Yarn the job prepared: the matrix's version, not Corepack's default.
    COREPACK_HOME: corepackHome(),
    npm_config_registry: registry,
    NPM_CONFIG_REGISTRY: registry,
    BUN_CONFIG_REGISTRY: registry,
    YARN_NPM_REGISTRY_SERVER: registry, // Yarn 2+
    YARN_REGISTRY: registry, // Yarn 1, which reads neither npm_config_registry nor a parent .npmrc
    YARN_UNSAFE_HTTP_WHITELIST: 'localhost',
    YARN_ENABLE_IMMUTABLE_INSTALLS: 'false',
    YARN_ENABLE_GLOBAL_CACHE: 'false',
    // Yarn 4.10+ waits a day before installing a new version; these were published a minute ago.
    YARN_NPM_MINIMAL_AGE_GATE: '0',
    npm_config_user_agent: undefined,
    // Fresh caches: package lists cached from an earlier run would miss this run's versions.
    npm_config_cache: join(root, '.cache', 'npm'),
    BUN_INSTALL_CACHE_DIR: join(root, '.cache', 'bun'),
    npm_config_store_dir: join(root, '.cache', 'pnpm'),
    EASY_CMS_ADMIN_PASSWORD: 'smoke-admin-password',
  }
  // Bun reads its registry from bunfig or .npmrc; the env var covers `bun create`'s install.
  writeFileSync(join(root, '.npmrc'), `registry=${registry}\n`)
  // The home is the one package managers read: npm's user config is in it.
  const userconfig = execFileSync('npm', ['config', 'get', 'userconfig'], {
    cwd: root,
    env,
    encoding: 'utf8',
    shell: windows,
  }).trim()
  const inside = relative(home, userconfig)
  if (inside.startsWith('..') || isAbsolute(inside))
    throw new Error(`npm reads ${userconfig}, not a file in the smoke test's home ${home}`)
  return { root, env }
}

/** The last lines a command printed, for the error annotation (CI logs need a login). */
let lastOutput: string[] = []

export function run(
  env: NodeJS.ProcessEnv,
  command: string,
  args: string[],
  cwd: string,
  extra: NodeJS.ProcessEnv = {},
) {
  console.log(`\n$ ${command} ${args.join(' ')}`)
  lastOutput = []
  return new Promise<void>((done, fail) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...env, ...extra },
      stdio: ['inherit', 'pipe', 'pipe'],
      shell: windows,
    })
    const keep = (chunk: Buffer, to: NodeJS.WriteStream) => {
      to.write(chunk)
      lastOutput = [...lastOutput, ...String(chunk).split('\n')].slice(-20)
    }
    child.stdout?.on('data', (chunk: Buffer) => keep(chunk, process.stdout))
    child.stderr?.on('data', (chunk: Buffer) => keep(chunk, process.stderr))
    child.on('error', fail)
    child.on('close', (code) =>
      code === 0 ? done() : fail(new Error(`${command} ${args.join(' ')} exited with ${code}`)),
    )
  })
}

/** Fails the run on an uncaught error, with an annotation that has the last lines printed. */
export function reportFailures(name: string) {
  const report = (error: unknown) => {
    const message = [
      String((error as Error)?.message ?? error),
      ...lastOutput.map((line) => stripVTControlCharacters(line)).filter((line) => line.trim()),
    ].join('\n')
    console.error(message)
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: set by GitHub Actions, not a Turborepo input
    if (process.env.GITHUB_ACTIONS)
      console.log(
        `::error title=smoke (${name})::${message.replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`,
      )
    process.exit(1)
  }
  process.on('uncaughtException', report)
  process.on('unhandledRejection', report)
}
