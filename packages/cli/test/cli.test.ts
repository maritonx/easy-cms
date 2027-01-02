import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { createEasyCMS, defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { type IO, run } from '../src/index.js'

/** Temp cleanup: Windows may still hold SQLite files for a moment after close; retry, then give up quietly. */
function removeTemp(path: string) {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch {
    // leave it to the OS temp cleaner
  }
}

// Projects live inside the package so the config can import workspace packages.
const TMP = join(import.meta.dirname, '.tmp')
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTemp(dir)
})

function project(fields = "[{ name: 'title', type: 'text' }]") {
  mkdirSync(TMP, { recursive: true })
  const dir = mkdtempSync(join(TMP, 'project-'))
  dirs.push(dir)
  writeConfig(dir, fields)
  return dir
}

function writeConfig(dir: string, fields: string) {
  writeFileSync(
    join(dir, 'easy-cms.config.ts'),
    `import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

export default defineConfig({
  secret: '${'s'.repeat(32)}',
  db: sqlite({ url: 'file:./cms.db' }),
  collections: [{ slug: 'posts', fields: ${fields} }],
})
`,
  )
}

/** The project's CMS, as its config makes it. */
const open = (cwd: string) =>
  createEasyCMS(
    defineConfig({
      secret: 's'.repeat(32),
      db: sqlite({ url: 'file:./cms.db' }),
      collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
    }),
    { cwd, schema: 'skip' },
  )

async function cli(...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const io: IO = { out: (l) => out.push(l), err: (l) => err.push(l), interactive: false }
  const code = await run(argv, io)
  return { code, out: out.join('\n'), err: err.join('\n') }
}

describe('easy-cms build --target workers (ADR-0067)', () => {
  const withStorage = (dir: string) =>
    writeFileSync(
      join(dir, 'easy-cms.config.ts'),
      `import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

export default defineConfig({
  secret: '${'s'.repeat(32)}',
  db: sqlite({ url: 'libsql://cms.example.turso.io' }),
  upload: {
    storage: { name: 'r2', apiVersion: 1, async put() {}, async get() { return null }, async delete() {} },
  },
  collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
})
`,
    )

  it('writes the Worker, the admin app and wrangler.jsonc', async () => {
    const dir = project()
    withStorage(dir)
    writeFileSync(join(dir, 'package.json'), '{"name":"@acme/My CMS"}')
    const built = await cli('build', '--target', 'workers', '--cwd', dir)
    expect(built).toMatchObject({ code: 0, out: expect.stringContaining('Wrote wrangler.jsonc') })
    const workers = join(dir, '.easy-cms', 'workers')
    expect(readFileSync(join(workers, 'worker.ts'), 'utf8')).toContain(
      "import config from '../../easy-cms.config.ts'\n\nexport default createWorker(config)",
    )
    expect(readFileSync(join(workers, 'unavailable.js'), 'utf8')).toContain('not available')
    expect(readdirSync(join(workers, 'assets', '_easy-cms', 'admin'))).toContain('shell.html')
    const wrangler = JSON.parse(
      readFileSync(join(dir, 'wrangler.jsonc'), 'utf8').replace(/^\/\/.*$/gm, ''),
    )
    expect(wrangler).toMatchObject({
      name: 'my-cms',
      main: '.easy-cms/workers/worker.ts',
      compatibility_flags: ['nodejs_compat'],
      assets: { directory: '.easy-cms/workers/assets', binding: 'ASSETS', run_worker_first: true },
      alias: { sharp: './.easy-cms/workers/unavailable.js' },
      triggers: { crons: ['* * * * *'] },
      vars: { NODE_ENV: 'production' },
    })

    // Not the day of the build: the runtime in Wrangler is older, and refuses a date it doesn't know.
    const age = Date.now() - Date.parse(wrangler.compatibility_date)
    expect(age).toBeGreaterThan(14 * 24 * 60 * 60 * 1000)

    // The project's own once written.
    writeFileSync(join(dir, 'wrangler.jsonc'), '{ "name": "mine" }')
    const again = await cli('build', '--target', 'workers', '--cwd', dir)
    expect(again).toMatchObject({ code: 0, out: expect.stringContaining('Kept your wrangler') })
    expect(readFileSync(join(dir, 'wrangler.jsonc'), 'utf8')).toBe('{ "name": "mine" }')
  })

  it('needs a target, and upload.storage', async () => {
    const dir = project()
    expect((await cli('build', '--cwd', dir)).code).toBe(1)
    const noStorage = await cli('build', '--target', 'workers', '--cwd', dir)
    expect(noStorage).toMatchObject({ code: 1, err: expect.stringContaining('upload.storage') })
  })
})

describe('easy-cms CLI (FR-INS-06..08)', () => {
  it('shows help', async () => {
    const help = await cli('--help')
    expect(help.code).toBe(0)
    expect(help.out).toContain('migrate:create <name>')
    expect((await cli('migrate', '--help')).out).toContain('Usage: easy-cms migrate')
  })

  it('knows every command it lists', async () => {
    const help = (await cli('--help')).out
    const commands = [...help.matchAll(/^ {2}([a-z][a-z:-]*)\s/gm)].map((m) => m[1] as string)
    expect(commands).toContain('secrets:rotate')
    for (const command of commands) {
      const shown = await cli(command, '--help')
      expect(shown, command).toMatchObject({
        code: 0,
        out: expect.stringContaining(`easy-cms ${command}`),
      })
    }
  })

  it('runs secrets:rotate, audit:resign and reset-sign-in', async () => {
    const dir = project()
    await cli('migrate:create', 'init', '--cwd', dir)
    await cli('migrate', '--cwd', dir)
    expect(await cli('secrets:rotate', '--cwd', dir)).toMatchObject({
      code: 0,
      out: expect.stringContaining('0 connections and 0 authenticator apps encrypted'),
    })
    expect((await cli('audit:resign', '--cwd', dir)).err).not.toContain('Unknown command')
    expect(await cli('reset-sign-in', '--cwd', dir)).toMatchObject({
      code: 0,
      out: "Sign-in is as the config sets it: admins hadn't changed it.",
    })
  })

  it("resets a user's authenticator app with reset-totp", async () => {
    const dir = project()
    await cli('migrate:create', 'init', '--cwd', dir)
    await cli('migrate', '--cwd', dir)
    expect(await cli('reset-totp', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('Missing email'),
    })
    expect(await cli('reset-totp', 'nobody@acme.test', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('No user has the email'),
    })
    const cms = await open(dir)
    const { id } = await cms.create('users', {
      email: 'a@acme.test',
      password: 'password123',
      role: 'admin',
    } as never)
    const now = new Date().toISOString()
    await cms.db.create({
      collection: 'user-totp',
      data: { user: id, secret: 'x', revision: 0, createdAt: now, updatedAt: now },
    })
    const { token } = await cms.auth.createSession(id)
    await cms.destroy()
    // Any case, as people type it.
    expect(await cli('reset-totp', 'A@acme.test', '--cwd', dir)).toMatchObject({
      code: 0,
      out: expect.stringContaining('has no authenticator app any more'),
    })
    const after = await open(dir)
    expect(await after.db.count({ collection: 'user-totp' })).toBe(0)
    expect(await after.auth.verify(token)).toBeNull()
    await after.destroy()
    expect((await cli('reset-totp', 'a@acme.test', '--cwd', dir)).out).toContain('nothing to reset')
  })

  it('fails with a non-zero code on bad input', async () => {
    expect((await cli()).code).toBe(1)
    expect(await cli('nope')).toMatchObject({
      code: 1,
      err: expect.stringContaining('Unknown command "nope"'),
    })
    expect(await cli('--bogus')).toMatchObject({ code: 1 })
    const dir = project()
    expect(await cli('migrate:create', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('Missing migration name'),
    })
  })

  it('explains a missing config', async () => {
    mkdirSync(TMP, { recursive: true })
    const empty = mkdtempSync(join(TMP, 'empty-'))
    dirs.push(empty)
    const result = await cli('migrate', '--cwd', empty)
    expect(result.code).toBe(1)
    expect(result.err).toContain('create easy-cms')
    expect(result.err).not.toContain('    at ') // no stack trace
  })

  it('creates, lists and applies migrations', async () => {
    const dir = project()
    expect((await cli('migrate:status', '--cwd', dir)).out).toContain('No migrations yet')

    const created = await cli('migrate:create', 'init', '--cwd', dir)
    expect(created).toMatchObject({ code: 0, out: expect.stringMatching(/Created .*_init\.sql/) })
    expect(await cli('migrate:create', 'again', '--cwd', dir)).toMatchObject({
      out: 'No changes; nothing to migrate.',
    })
    expect((await cli('migrate:status', '--cwd', dir)).out).toMatch(/• pending\s+\d+_init/)

    expect(await cli('migrate', '--cwd', dir)).toMatchObject({
      code: 0,
      out: expect.stringContaining('Applied 1 migration(s).'),
    })
    expect((await cli('migrate:status', '--cwd', dir)).out).toMatch(/✓ applied\s+\d+_init/)
    expect((await cli('migrate', '--cwd', dir)).out).toContain('No pending migrations.')
    expect(readdirSync(join(dir, 'easy-cms/migrations'))).toHaveLength(2)
  })

  it('creates empty and data migrations, and lists the data steps (#441)', async () => {
    const dir = project()
    await cli('migrate:create', 'init', '--cwd', dir)
    expect(await cli('migrate:create', 'x', '--empty', '--data', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('Choose one'),
    })
    await new Promise((r) => setTimeout(r, 1100)) // names are timestamped to the second
    expect(await cli('migrate:create', 'by hand', '--empty', '--cwd', dir)).toMatchObject({
      code: 0,
      out: expect.stringMatching(/_by_hand\.sql: write its SQL/),
    })
    await new Promise((r) => setTimeout(r, 1100))
    const data = await cli('migrate:create', 'titles', '--data', '--cwd', dir)
    expect(data.out).toMatch(/_titles\.ts: write its data step/)
    expect(await cli('migrate', '--cwd', dir)).toMatchObject({
      code: 0,
      out: expect.stringContaining('Applied 3 migration(s).'),
    })
    const status = (await cli('migrate:status', '--cwd', dir)).out.split('\n')
    expect(status).toEqual([
      expect.stringMatching(/✓ applied\s+\d+_init$/),
      expect.stringMatching(/✓ applied\s+\d+_by_hand$/),
      expect.stringMatching(/✓ applied\s+\d+_titles {2}\(\+ data\)$/),
    ])
    // Seeding a migrated database (a build without NODE_ENV=production) doesn't push onto it.
    writeFileSync(
      join(dir, 'easy-cms/seed.ts'),
      "export default async (cms) => { await cms.create('posts', { title: 'x' }) }\n",
    )
    expect((await cli('seed', '--cwd', dir)).code).toBe(0)
    expect(await cli('migrate', '--cwd', dir)).toMatchObject({
      code: 0,
      out: 'No pending migrations.',
    })
  })

  it('says to recompute a new stored computed field, and recomputes (ADR-0075)', async () => {
    const dir = project("[{ name: 'price', type: 'number' }]")
    await cli('migrate:create', 'init', '--cwd', dir)
    await cli('migrate', '--cwd', dir)
    writeFileSync(
      join(dir, 'easy-cms/seed.ts'),
      "export default async (cms) => { for (const price of [1, 2, 3]) await cms.create('posts', { price }) }\n",
    )
    expect((await cli('seed', '--cwd', dir)).code).toBe(0)
    writeConfig(
      dir,
      `[{ name: 'price', type: 'number' },
        { name: 'withTax', type: 'number',
          computed: { mode: 'stored', deps: ['price'], compute: ({ data }) => data.price * 2 } }]`,
    )
    const created = await cli('migrate:create', 'with-tax', '--cwd', dir)
    expect(created.out).toContain(
      'New stored computed field(s) withTax of posts: after `easy-cms migrate`, run `easy-cms recompute posts`',
    )
    await cli('migrate', '--cwd', dir)
    expect(await cli('recompute', 'posts', '--cwd', dir)).toMatchObject({
      code: 0,
      out: expect.stringContaining('Done: 3 document(s) of posts checked, 3 updated.'),
    })
    expect(await cli('recompute', 'posts', '--after', '2', '--cwd', dir)).toMatchObject({
      code: 0,
      out: expect.stringContaining('Done: 1 document(s) of posts checked, 0 updated.'),
    })
    expect(await cli('recompute', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('Missing collection'),
    })
  })

  it('runs easy-cms/seed.ts, or --file, on every call (#441)', async () => {
    const dir = project()
    expect(await cli('seed', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('create easy-cms/seed.ts'),
    })
    mkdirSync(join(dir, 'easy-cms'))
    writeFileSync(
      join(dir, 'easy-cms/seed.ts'),
      `import type { Seed } from '@easy-cms/core'

const seed: Seed = async (cms) => {
  await cms.create('posts', { title: 'Seeded' })
}
export default seed
`,
    )
    expect(await cli('seed', '--cwd', dir)).toMatchObject({
      code: 0,
      out: expect.stringContaining('seed.ts'),
    })
    await cli('seed', '--cwd', dir)
    writeFileSync(
      join(dir, 'count.mjs'),
      `export default async (cms) => { console.log('posts:', await cms.count('posts')) }\n`,
    )
    const logged: string[] = []
    const log = console.log
    console.log = (...args: unknown[]) => logged.push(args.join(' '))
    try {
      expect((await cli('seed', '--file', 'count.mjs', '--cwd', dir)).code).toBe(0)
    } finally {
      console.log = log
    }
    expect(logged).toEqual(['posts: 2'])
    expect(await cli('seed', '--file', 'missing.ts', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('missing.ts not found'),
    })
    writeFileSync(join(dir, 'bad.mjs'), 'export const x = 1\n')
    expect(await cli('seed', '--file', 'bad.mjs', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('no default export function'),
    })
  })

  it('builds admin components with @easy-cms/admin-build (#443)', async () => {
    expect((await cli('--help')).out).toContain('build:admin [files…]')
    const dir = project()
    expect(await cli('build:admin', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('No components in admin/components/'),
    })
    expect(await cli('build:admin', 'admin/Color.vue', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('not found'),
    })
  })

  it('loads .env from the project root', async () => {
    const dir = project()
    const config = join(dir, 'easy-cms.config.ts')
    writeFileSync(
      config,
      readFileSync(config, 'utf8').replace(
        /secret: '[^']+'/,
        'secret: process.env.CLI_TEST_SECRET ?? ""',
      ),
    )
    expect((await cli('migrate:status', '--cwd', dir)).code).toBe(1)
    writeFileSync(join(dir, '.env'), `CLI_TEST_SECRET=${'e'.repeat(32)}\n`)
    expect(await cli('migrate:status', '--cwd', dir)).toMatchObject({ code: 0 })
    delete process.env.CLI_TEST_SECRET
  })

  it('generates types (FR-INS-05)', async () => {
    const dir = project("[{ name: 'title', type: 'text', required: true }]")
    const result = await cli('generate:types', '--cwd', dir)
    expect(result).toMatchObject({ code: 0, out: expect.stringContaining('easy-cms-types.ts') })
    const types = readFileSync(join(dir, 'easy-cms-types.ts'), 'utf8')
    expect(types).toContain('export interface Post {')
    expect(types).toContain('  title: string')
    expect((await cli('generate:types', '--cwd', dir, '--out', 'cms-types.ts')).code).toBe(0)
    expect(readFileSync(join(dir, 'cms-types.ts'), 'utf8')).toContain('export interface Post {')
  })

  it('creates an admin from flags and EASY_CMS_ADMIN_PASSWORD (FR-INS-04)', async () => {
    const dir = project()
    process.env.EASY_CMS_ADMIN_PASSWORD = 'a strong password'
    try {
      expect(
        await cli('create-admin', '--email', 'Ada@Example.com', '--name', 'Ada', '--cwd', dir),
      ).toMatchObject({
        code: 0,
        out: expect.stringMatching(/Created admin ada@example\.com\. Log in at \/admin$/),
      })
      // Duplicate emails are reported, not thrown.
      const again = await cli('admin:create', '--email', 'ada@example.com', '--cwd', dir)
      expect(again).toMatchObject({ code: 1, err: 'email: must be unique' })
    } finally {
      delete process.env.EASY_CMS_ADMIN_PASSWORD
    }
  })

  it('backs up a SQLite database to a new file', async () => {
    const dir = project()
    process.env.EASY_CMS_ADMIN_PASSWORD = 'a strong password'
    try {
      await cli('admin:create', '--email', 'ada@example.com', '--cwd', dir)
    } finally {
      delete process.env.EASY_CMS_ADMIN_PASSWORD
    }
    const first = await cli('backup', 'backups/cms.db', '--cwd', dir)
    expect(first).toMatchObject({ code: 0, out: expect.stringContaining('Backed up the database') })
    // Restored into another project, the copy has the data: the same admin already exists.
    const restored = project()
    copyFileSync(join(dir, 'backups/cms.db'), join(restored, 'cms.db'))
    process.env.EASY_CMS_ADMIN_PASSWORD = 'a strong password'
    try {
      expect(
        await cli('admin:create', '--email', 'ada@example.com', '--cwd', restored),
      ).toMatchObject({ code: 1, err: 'email: must be unique' })
    } finally {
      delete process.env.EASY_CMS_ADMIN_PASSWORD
    }

    expect(await cli('backup', 'backups/cms.db', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('already exists'),
    })
    expect(await cli('backup', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('Missing backup file'),
    })
  })

  it("copies another config's database into an empty one", async () => {
    const dir = project()
    process.env.EASY_CMS_ADMIN_PASSWORD = 'a strong password'
    try {
      await cli('admin:create', '--email', 'ada@example.com', '--cwd', dir)
      // The old database becomes the source; the project's config moves to a new database.
      writeFileSync(
        join(dir, 'easy-cms.old.config.ts'),
        `import { sqlite } from '@easy-cms/db-sqlite'
import config from './easy-cms.config.ts'
export default { ...config, db: sqlite({ url: 'file:./cms.db' }) }
`,
      )
      const main = readFileSync(join(dir, 'easy-cms.config.ts'), 'utf8')
      writeFileSync(join(dir, 'easy-cms.config.ts'), main.replace('./cms.db', './new.db'))

      expect(await cli('copy', '--cwd', dir)).toMatchObject({
        code: 1,
        err: expect.stringContaining('Missing --from'),
      })
      const copied = await cli('copy', '--from', 'easy-cms.old.config.ts', '--cwd', dir)
      expect(copied).toMatchObject({ code: 0, out: expect.stringContaining('ecms_users: 1') })
      expect(copied.out).toContain('Uploaded files were not copied')
      // The admin is in the new database now.
      expect(await cli('admin:create', '--email', 'ada@example.com', '--cwd', dir)).toMatchObject({
        code: 1,
        err: 'email: must be unique',
      })
      // A second copy would mix content: refused.
      expect(await cli('copy', '--from', 'easy-cms.old.config.ts', '--cwd', dir)).toMatchObject({
        code: 1,
        err: expect.stringContaining('is not empty'),
      })
    } finally {
      delete process.env.EASY_CMS_ADMIN_PASSWORD
    }
  })

  it('asks for the email and a hidden password in a terminal', async () => {
    const dir = project()
    const asked: { question: string; hidden: boolean }[] = []
    const io: IO = {
      out: () => {},
      err: () => {},
      interactive: true,
      prompt: async (question, options) => {
        asked.push({ question, hidden: options?.hidden === true })
        return question.startsWith('Email') ? 'term@example.com' : 'short'
      },
    }
    const errors: string[] = []
    const code = await run(['admin:create', '--cwd', dir], { ...io, err: (l) => errors.push(l) })
    expect(asked).toEqual([
      { question: 'Email: ', hidden: false },
      { question: 'Password (8+ characters): ', hidden: true },
    ])
    expect(code).toBe(1)
    expect(errors).toEqual(['password: must be at least 8 characters'])
  })

  it('needs a password without a terminal', async () => {
    const dir = project()
    expect(await cli('admin:create', '--email', 'x@example.com', '--cwd', dir)).toMatchObject({
      code: 1,
      err: expect.stringContaining('EASY_CMS_ADMIN_PASSWORD'),
    })
  })

  it('reports config errors', async () => {
    const dir = project("[{ name: 'bad name', type: 'text' }]")
    const result = await cli('migrate:status', '--cwd', dir)
    expect(result.code).toBe(1)
    expect(result.err).toContain('Invalid Easy CMS config')
  })
})

describe('commands from the config', () => {
  it('runs them with the CMS open', async () => {
    const dir = project()
    writeFileSync(
      join(dir, 'easy-cms.config.ts'),
      `import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

export default defineConfig({
  secret: '${'s'.repeat(32)}',
  db: sqlite({ url: 'file:./cms.db' }),
  collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
  cliCommands: [
    {
      name: 'posts:hello',
      description: 'Says hello',
      run: ({ cms, args, flags, log }) => {
        log(\`hello \${args.join(' ')} \${cms.config.collections.some((c) => c.slug === 'posts')}\`)
        if (Object.keys(flags).length) log(JSON.stringify(flags))
        return args.includes('fail') ? 2 : undefined
      },
    },
  ],
})
`,
    )
    expect(await cli('posts:hello', 'there', '--cwd', dir)).toMatchObject({
      code: 0,
      out: 'hello there true',
    })
    expect((await cli('posts:hello', 'fail', '--cwd', dir)).code).toBe(2)
    // Options the CLI doesn't know go to the command.
    expect((await cli('posts:hello', 'x', '--dry-run', '--limit=5', '--cwd', dir)).out).toContain(
      '{"dryRun":true,"limit":"5"}',
    )
    // …but built-in commands still reject them.
    const typo = await cli('generate:types', '--outt', 'x.ts', '--cwd', dir)
    expect(typo.code).toBe(1)
    expect(typo.err).toContain('--outt')
    expect((await cli('posts:hello', '--help', '--cwd', dir)).out).toContain('Says hello')
    const unknown = await cli('posts:nope', '--cwd', dir)
    expect(unknown.code).toBe(1)
    expect(unknown.err).toContain('posts:hello')
  })
})

describe('easy-cms migrate:schema', () => {
  // The move itself runs against Postgres in the integration and upgrade tests.
  function movable(plan: string) {
    const dir = project()
    writeFileSync(
      join(dir, 'easy-cms.config.ts'),
      `import { writeFileSync } from 'node:fs'
import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

const adapter = sqlite({ url: 'file:./cms.db' })
export default defineConfig({
  secret: '${'s'.repeat(32)}',
  db: {
    ...adapter,
    init: async (args) =>
      Object.create(await adapter.init(args), {
        tableSchema: { value: 'easy_cms' },
        planSchemaMove: { value: async (from = 'public') => ${plan} },
      }),
  },
  collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
})
`,
    )
    return { dir, moved: join(dir, 'moved') }
  }
  const PLAN = (dir: string) => `({
    from, to: 'easy_cms', tables: ['ecms_posts', 'ecms_migrations'], others: ['ecms_mine'],
    withoutPath: ['cms'], withoutUsage: ['cms_app'],
    run: async () => writeFileSync(${JSON.stringify(join(dir, 'moved'))}, from),
  })`

  it('lists the tables, warns about roles, and moves only after a yes', async () => {
    const { dir, moved } = movable('null')
    const config = join(dir, 'easy-cms.config.ts')
    writeFileSync(config, readFileSync(config, 'utf8').replace('=> null', `=> ${PLAN(dir)}`))

    const unasked = await cli('migrate:schema', '--cwd', dir)
    expect(unasked.code).toBe(1)
    expect(unasked.out).toContain('2 table(s) move from schema public to easy_cms')
    expect(unasked.out).toContain('stay in public: ecms_mine')
    expect(unasked.err).toMatch(/GRANT USAGE[\s\S]*ALTER ROLE[\s\S]*--yes/)
    expect(existsSync(moved)).toBe(false)

    const answer = (text: string) =>
      run(['migrate:schema', '--cwd', dir], {
        out: () => {},
        err: () => {},
        interactive: true,
        prompt: async () => text,
      })
    expect(await answer('')).toBe(1)
    expect(existsSync(moved)).toBe(false)
    expect(await answer('y')).toBe(0)
    expect(existsSync(moved)).toBe(true)

    const yes = await cli('migrate:schema', '--yes', '--from', 'cms_old', '--cwd', dir)
    expect(yes).toMatchObject({ code: 0, out: expect.stringContaining('Moved 2 table(s)') })
    expect(readFileSync(moved, 'utf8')).toBe('cms_old')
  })

  it('does nothing when they were moved, and refuses SQLite', async () => {
    const { dir } = movable('null')
    expect(await cli('migrate:schema', '--cwd', dir)).toMatchObject({
      code: 0,
      out: expect.stringContaining('Nothing to move'),
    })
    expect(await cli('migrate:schema', '--cwd', project())).toMatchObject({
      code: 1,
      err: expect.stringContaining('only Postgres'),
    })
  })
})
