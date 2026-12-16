import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { type Config, createEasyCMS, defineConfig, type EasyCMS } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
// What the templates' configs import besides, loaded with this file rather than in a test.
import '@easy-cms/plugin-multi-tenant'
import '@easy-cms/plugin-seo'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { readStudioTemplates } from '../scripts/sync-studio-templates.js'
import { type IO, run, TEMPLATES } from '../src/index.js'
import { seedFile } from '../src/studio-templates.js'
import data from '../src/studio-templates.json' with { type: 'json' }

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10 })
})

async function create(...args: string[]) {
  const dir = join(mkdtempSync(join(tmpdir(), 'create-easy-cms-')), 'my-app')
  dirs.push(join(dir, '..'))
  const out: string[] = []
  const err: string[] = []
  const io: IO = { out: (l) => out.push(l), err: (l) => err.push(l), interactive: false }
  const code = await run([dir, '--skip-install', ...args], io)
  return { dir, code, out: out.join('\n'), err: err.join('\n') }
}

const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8')

describe('--template (#391, #392)', () => {
  it('has the templates Studio has: run `pnpm sync:templates` after changing them', async () => {
    expect(data).toEqual(await readStudioTemplates())
    expect(TEMPLATES.map((t) => t.id)).toEqual(expect.arrayContaining(['crm', 'booking']))
  })

  it('starts a project from a template, with its sample data', async () => {
    const { dir, code, out } = await create('--template', 'crm')
    expect(code).toBe(0)
    expect(read(dir, 'easy-cms.config.ts')).toBe(TEMPLATES.find((t) => t.id === 'crm')?.config)
    expect(read(dir, 'easy-cms/seed.ts')).toContain("Easy CMS Studio's CRM template")
    expect(JSON.parse(read(dir, 'package.json')).scripts).toMatchObject({
      dev: 'easy-cms serve --watch',
      seed: 'easy-cms seed',
    })
    expect(out).toContain('created easy-cms.config.ts from the CRM template')
    // Seed first: its users stand in for the first admin.
    expect(out).toMatch(/1\. cd \S*my-app && \S+ (run )?seed .*prints the password/)
    expect(out).toContain('sign in as admin@example.com')
  })

  it('adds the seed script to a Nuxt project, and keeps a seed file that is there', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'create-easy-cms-'))
    dirs.push(dir)
    writeFileSync(join(dir, 'package.json'), '{"devDependencies":{"nuxt":"^4"}}')
    mkdirSync(join(dir, 'easy-cms'))
    writeFileSync(join(dir, 'easy-cms', 'seed.ts'), 'export default async () => {}\n')
    const out: string[] = []
    const io: IO = { out: (l) => out.push(l), err: () => {}, interactive: false }
    expect(await run([dir, '--template', 'booking', '--skip-install'], io)).toBe(0)
    expect(JSON.parse(read(dir, 'package.json')).scripts).toEqual({ seed: 'easy-cms seed' })
    expect(read(dir, 'easy-cms/seed.ts')).toBe('export default async () => {}\n')
    expect(out.join('\n')).toContain('easy-cms/seed.ts already exists; left unchanged')
  })

  it('lists the templates for an unknown one, and takes --from or --template', async () => {
    const unknown = await create('--template', 'crn')
    expect(unknown.code).toBe(1)
    expect(unknown.err).toContain('No template "crn". The templates:')
    expect(unknown.err).toMatch(/ {2}booking {2,}Services, staff/)
    const both = await create('--template', 'crm', '--from', 'https://studio.easycms.dev/#c=x')
    expect(both.code).toBe(1)
    expect(both.err).toBe('Choose one: --from or --template.')
  })
})

describe("each template's seed file", () => {
  // Inside this package, so the configs find @easy-cms/* in its node_modules.
  const root = join(import.meta.dirname, '.tmp', 'templates')
  // Windows may hold the SQLite files a moment after close: retry, then leave them.
  afterAll(() => {
    try {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch {
      // test/.tmp is ignored by git
    }
  })
  process.env.EASY_CMS_SECRET ??= 'a-test-secret-that-is-at-least-32-characters'
  // What a seed prints goes to the lines of the test that runs it, through its async context, not
  // to whichever test replaced console last: one that timed out goes on in the background, and
  // must not take the next test's lines or put back a console over its.
  const output = new AsyncLocalStorage<string[]>()
  const { log, warn } = console
  beforeAll(() => {
    console.log = (line: string, ...rest: unknown[]) => {
      const lines = output.getStore()
      if (lines) lines.push(line)
      else log(line, ...rest)
    }
    console.warn = (line: string, ...rest: unknown[]) => {
      const lines = output.getStore()
      if (lines) lines.push(`warn: ${line}`)
      else warn(line, ...rest)
    }
  })
  afterAll(() => {
    console.log = log
    console.warn = warn
  })
  // The first CMS in this file loads libsql and drizzle-kit (for `schema: 'push'`). Beside every
  // other package's tests on the 3-core macOS runner, that and loading the packages took the
  // first template 20–30 s of its 60, and at times all of them. Make one here, with time for it,
  // so each template's test times its own seed.
  beforeAll(async () => {
    const dir = join(root, 'warm-up')
    mkdirSync(dir, { recursive: true })
    const config = defineConfig({
      secret: process.env.EASY_CMS_SECRET ?? '',
      db: sqlite({ url: 'file:./cms.db' }),
      collections: [],
    })
    const cms = await createEasyCMS(config, { cwd: dir, schema: 'push', scheduler: false })
    await cms.destroy()
  }, 180_000)

  it.each(TEMPLATES.map((t) => [t.id, t] as const))(
    '%s: seeds every sample',
    { timeout: 60_000 },
    async (id, t) => {
      const dir = join(root, id)
      mkdirSync(join(dir, 'easy-cms'), { recursive: true })
      writeFileSync(join(dir, 'easy-cms.config.ts'), t.config)
      writeFileSync(join(dir, 'easy-cms', 'seed.ts'), seedFile(t))
      const config = (await import(pathToFileURL(join(dir, 'easy-cms.config.ts')).href))
        .default as Config
      const seed = (await import(pathToFileURL(join(dir, 'easy-cms', 'seed.ts')).href)).default as (
        cms: EasyCMS,
      ) => Promise<void>
      // Its own database: file:./cms.db, in `dir`.
      const cms = await createEasyCMS(config, { cwd: dir, schema: 'push', scheduler: false })
      const logs: string[] = []
      try {
        await output.run(logs, () => seed(cms))
        const samples = Object.values(t.samples).flat().length
        expect(logs.filter((l) => l.startsWith('warn'))).toEqual([])
        expect(logs).toContain(`Added ${samples} sample documents.`)
        for (const role of cms.config.auth.roles)
          expect(
            await cms.count('users', { where: { email: { equals: `${role}@example.com` } } }),
          ).toBe(1)
        // Again: nothing more.
        logs.length = 0
        await output.run(logs, () => seed(cms))
        expect(logs).toEqual(['Added 0 sample documents.'])
      } finally {
        await cms.destroy()
      }
    },
  )
})
