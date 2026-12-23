import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import {
  ConfigError,
  createEasyCMS,
  type Database,
  type EasyCMS,
  EasyCMSError,
  type Field,
  jsonLogger,
  type Logger,
  loadConfig,
  ValidationError,
  warnDeprecated,
} from '@easy-cms/core'
import {
  CONFIG_FILE_NAMES,
  copyDatabase,
  decryptBackup,
  findConfigFile,
  generateTypes,
  logFormat,
  writeBackupFile,
} from '@easy-cms/core/internal'
import { buildWorkers, WORKERS_DIR } from './build-workers.js'
import { startServer } from './serve.js'

export interface IO {
  readonly out: (line: string) => void
  readonly err: (line: string) => void
  readonly interactive: boolean
  /** Asks a question in the terminal. `hidden` does not echo what is typed (passwords). */
  readonly prompt?: (question: string, options?: { hidden?: boolean }) => Promise<string>
}

async function ask(question: string, options: { hidden?: boolean } = {}): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  if (options.hidden) {
    // Echo nothing while the password is typed.
    const output = rl as unknown as { _writeToOutput: (s: string) => void }
    let asked = false
    output._writeToOutput = (text: string) => {
      if (!asked) {
        process.stdout.write(text)
        asked = true
      }
    }
  }
  try {
    return (await rl.question(question)).trim()
  } finally {
    if (options.hidden) process.stdout.write('\n')
    rl.close()
  }
}

const defaultIO: IO = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  prompt: ask,
}

const HELP = `Usage: easy-cms <command> [options]

Commands:
  migrate                 Apply pending migrations
  migrate:create <name>   Create a migration from config changes (--empty: SQL to write yourself, --data: with a .ts data step)
  migrate:schema          Move the tables to the config's Postgres schema
  migrate:status          List migrations and whether they are applied
  seed                    Run easy-cms/seed.ts (sample or starting content)
  generate:types          Write TypeScript types for your collections and globals
  admin:create            Create an admin user (also: create-admin)
  serve                   Run the CMS as its own server (admin + REST API)
  build --target workers  Write what Wrangler needs to deploy to Cloudflare Workers
  build:admin [files…]    Build admin components written in Vue, React or Svelte
  jobs:run                Run due scheduled publishes, jobs, webhook and email retries (also: run-scheduled)
  search:reindex [slug]   Build the search index again from the database
  recompute <collection>  Work out stored computed fields again (after changing a formula)
  audit:resign            After a new secret: sign the audit log with it
  secrets:rotate          After a new secret: encrypt connections and authenticator apps with it
  reset-sign-in           Sign-in back to the config's providers, for admins locked out
  reset-totp <email>      Remove a user's authenticator app, when they lost it
  backup <file>           Copy the database to a SQLite file while the CMS runs
  backup:decrypt <file>   Decrypt a backup made with backups.encryptionKey
  copy --from <config>    Copy all content from another config's database into this one
  <plugin command>        Commands from your config's plugins, e.g. nested:rebuild

Options:
  --config <file>         Config file (default: easy-cms.config.ts)
  --cwd <dir>             Project root (default: current directory); its .env is loaded
  -h, --help              Show help
`

const COMMAND_HELP: Record<string, string> = {
  migrate: `Usage: easy-cms migrate [options]

Applies every migration in easy-cms/migrations that the database has not run yet.
Each migration runs in its own transaction, its data step (<name>.ts) after its SQL;
a failure rolls both back and stops.
`,
  'migrate:create': `Usage: easy-cms migrate:create <name> [--empty | --data] [options]

Compares the config with the latest migration and writes a new migration
(easy-cms/migrations/<timestamp>_<name>.sql) if anything changed.
In a terminal you are asked whether changed fields were renamed.

  --empty   An empty SQL file to write yourself (your app's own tables, a view, a backfill),
            run and recorded with the others. The config's changes still need their own.
  --data    The config's changes (if any) and <name>.ts, a data step exporting
            async (tx) => {}: it runs after the SQL, in the same transaction, to move data.
`,
  seed: `Usage: easy-cms seed [--file <file>] [options]

Runs easy-cms/seed.ts (or --file), which exports async (cms) => {}: the Local API with access
off, to add sample or starting content. It runs on every call, so check what is there first
(e.g. \`if (await cms.count('posts')) return\`). In development the schema is pushed first; in
production run \`easy-cms migrate\` before it.
`,
  'migrate:status': `Usage: easy-cms migrate:status [options]

Lists migration files and whether each has been applied.
`,
  'migrate:schema': `Usage: easy-cms migrate:schema [--from <schema>] [--yes] [options]

Postgres: moves an existing install's tables from "public" (or --from) to the \`schema\` of
postgres() in the config. Lists them and asks first; all move in one transaction or none do. Run it
as the role that owns the tables. Does nothing when they were moved already.

To keep the site up, first put the new schema in the app role's search_path and restart the app:
  ALTER ROLE <role> SET search_path = <schema>, public
then run this, then deploy the config with \`schema\`.

  --from <schema>  Where the tables are now (default: public)
  --yes            Don't ask (CI)
`,
  'generate:types': `Usage: easy-cms generate:types [--out <file>] [options]

Writes interfaces for every collection and global (default: easy-cms-types.ts).
The file has no imports, so a frontend in another repository can copy it.
`,
  'admin:create': `Usage: easy-cms admin:create [--email <email>] [--name <name>] [--role <role>] [options]

Creates a user (role "admin" unless --role is given). The password is asked for in the
terminal, or read from EASY_CMS_ADMIN_PASSWORD when there is no terminal.
`,
  backup: `Usage: easy-cms backup <file> [options]

Copies the database to <file> (relative to the project root) as a SQLite file while the CMS keeps
running, as a consistent snapshot; a name ending in .gz is compressed. The file must not exist
yet. Postgres needs backups: { sqlite } in the config. Uploads are not included: back up the
uploads folder or bucket separately.

Postgres: use pg_dump, e.g. pg_dump --format=custom --file=cms.dump "$DATABASE_URL".
`,
  'backup:decrypt': `Usage: easy-cms backup:decrypt <file> [--out <file>] [options]

Decrypts a backup the admin made with backups.encryptionKey (a .db.gz.enc file, e.g. copied from
the backup bucket) into a .db.gz file, with the key from the config. The database isn't opened.
`,
  copy: `Usage: easy-cms copy --from <config> [options]

Copies every document, version, user and global from the database of the config in --from into
the database of this project's config (--config), for example from SQLite to Postgres. Ids stay
the same, so relationships and logins keep working. Both configs must have the same collections
and fields: import one into the other and change only \`db\`. The target must be empty; in
development its tables are created, in production run \`easy-cms migrate\` first.

Uploaded files are not copied: they stay in the uploads folder or bucket.
Stop writing to the source while copying, or copy from a backup.
`,
  'jobs:run': `Usage: easy-cms jobs:run [options]

Runs due scheduled publishes and unpublishes, and retries failed webhook deliveries, once:
for a cron job where no server process keeps running. Servers do this every minute on their own.
`,
  'search:reindex': `Usage: easy-cms search:reindex [collection] [options]

Builds the search index (\`search\` in the config) again from the published documents of every
collection with \`search\`, or of one: after adding \`search\` to a collection or changing its
fields, or when indexing failed. An in-memory index (memorySearch) is built when the server starts.
`,
  recompute: `Usage: easy-cms recompute <collection> [--after <id>] [options]

Works out the stored computed fields (\`computed: { mode: 'stored' }\`) of every document of a
collection again and writes those that changed: after adding a stored field to a collection with
documents, or changing a formula. Runs in batches by id, without hooks, versions or webhooks, and
leaves \`updatedAt\` as it was. If it stops, run it again with --after <the last id it printed>.

  --after <id>   Start after this id
`,
  'audit:resign': `Usage: easy-cms audit:resign [options]

After rotating the secret: signs the audit log's entries again with the current \`secret\`, so
\`previousSecrets\` can go. Entries that match no secret (changed after they were written) are left
as they are and listed, and the command exits with 1.
`,
  'secrets:rotate': `Usage: easy-cms secrets:rotate [options]

After rotating the secret: encrypts the Integrations' connections, app keys and users' authenticator
apps that still use one of \`previousSecrets\` with the current \`secret\`, so the old one can be
removed. They are also encrypted again one by one as they are used.
`,
  'reset-sign-in': `Usage: easy-cms reset-sign-in [options]

Forgets the sign-in providers admins turned on or off in Settings → Integrations, and who they let
sign in (passwords, signing up, roles from groups, who needs an authenticator app) in Settings →
Single sign-on, so people sign in as the config sets it (\`auth.providers\`, \`auth.password\`,
\`auth.providerSignUp\`, \`auth.providerRoles\`, \`auth.totp\`). For an admin who can't sign in any
more. Sessions started with providers turned on in the admin end. Recorded in the audit log.
`,
  'reset-totp': `Usage: easy-cms reset-totp <email> [options]

Removes the user's authenticator app and recovery codes, and signs them out everywhere, for someone
who lost both and has no other admin to do it (Settings → Users). They sign in with their password
again, and set up a new app then if their role must use one. Recorded in the audit log.
`,
  'build:admin': `Usage: easy-cms build:admin [files…] [--out <file>] [--watch] [options]

Builds admin components written in Vue (.vue), React (.tsx, .jsx) or Svelte (.svelte) into the
module the admin loads: one ES module that defines a custom element per component, named after
its file (acme-color-picker.vue → <acme-color-picker>). Needs @easy-cms/admin-build, and the
framework with its Vite plugin, in the project. With tailwindcss 4 or later and
@tailwindcss/vite in the project, the components can use Tailwind CSS.

Without files: every component in admin/components/, into admin/dist/components.js. With files:
a module per file in admin/dist/. List the module in admin.modules, e.g.
admin: { modules: ['./admin/dist/components.js'] }, and build it before the app:
"build": "easy-cms build:admin && next build".

  --out <file>   The module (one), or the folder for them (several files)
  --watch        Build again when a file changes; reload the admin to see it
`,
  build: `Usage: easy-cms build --target workers [options]

Writes what Wrangler needs to deploy the CMS as a Cloudflare Worker, the standalone server's
admin and REST API: the Worker's entry and the admin app in .easy-cms/workers/ (written again on
every build), and wrangler.jsonc when the project has none. Then:

  npx wrangler secret put EASY_CMS_SECRET    and the database's URL and token
  npx easy-cms migrate                       from your machine or CI, against that database
  npx wrangler deploy

A Worker has no disk: the config needs upload.storage (e.g. s3Storage() with R2) and a database
over HTTP (e.g. Turso). Images aren't resized there (no sharp).
`,
  serve: `Usage: easy-cms serve [--port <n>] [--host <host>] [--watch] [--trust-proxy] [options]

Runs Easy CMS without Nuxt or Next.js: the admin at /admin, the REST API at /api/cms and
/healthz and /readyz for load balancers. Frontends on other origins need \`cors\` in the config.

  --port <n>       Port (default: PORT, then 4000)
  --host <host>    Interface to listen on (default: HOST, then all interfaces)
  --watch          Reload when the config or files it imports change (development)
  --trust-proxy    Trust X-Forwarded-For / X-Forwarded-Proto from your reverse proxy
                   (or EASY_CMS_TRUST_PROXY=true)

In production (NODE_ENV=production) pending migrations stop the server from starting.
`,
}

/** Runs the CLI and returns the exit code. */
export async function run(argv: readonly string[], io: IO = defaultIO): Promise<number> {
  // Plugins' commands take options of their own, so only the built-in commands are parsed strictly.
  const loose = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: false,
    options: OPTIONS,
  })
  const [named, ...looseRest] = loose.positionals
  // Names from before 0.60.
  const command = named === undefined ? undefined : (RENAMED_COMMANDS[named] ?? named)
  if (named !== undefined && RENAMED_COMMANDS[named])
    warnDeprecated(
      named === 'create-admin' ? 'EASY_CMS_DEP004' : 'EASY_CMS_DEP005',
      `\`easy-cms ${named}\` is now \`easy-cms ${command}\`; the old name works through 1.x.`,
    )
  if (command && !(command in COMMAND_HELP))
    return await pluginCommand(command, looseRest, loose.values, io)

  let parsed: ReturnType<typeof parse>
  try {
    parsed = parse(argv)
  } catch (error) {
    io.err((error as Error).message)
    io.err(command ? (COMMAND_HELP[command] as string) : HELP)
    return 1
  }
  const { values } = parsed
  const rest = parsed.positionals.slice(1)

  if (!command) {
    ;(values.help ? io.out : io.err)(HELP)
    return values.help ? 0 : 1
  }
  if (values.help) {
    io.out(COMMAND_HELP[command] as string)
    return 0
  }

  const cwd = values.cwd ?? process.cwd()
  loadDotEnv(cwd)
  const logger: Logger = { info: io.out, warn: (m) => io.err(`warning: ${m}`), error: io.err }

  try {
    const load = () => loadConfig({ cwd, ...(values.config ? { configFile: values.config } : {}) })
    if (command === 'serve') return await serve(values, cwd, logger, load, io)
    // Needs no config: the components and the frameworks are in the project.
    if (command === 'build:admin') return await buildAdminModules(rest, values, cwd, io)
    const config = await load()
    if (command === 'build') {
      if (values.target !== 'workers') {
        io.err('Which target? Only workers for now: easy-cms build --target workers\n')
        return 1
      }
      const configFile = values.config ? resolve(cwd, values.config) : findConfigFile(cwd)
      if (!configFile) {
        io.err(`No config file in ${cwd} (${CONFIG_FILE_NAMES.join(', ')}).`)
        return 1
      }
      const result = await buildWorkers({ cwd, configFile, config })
      io.out(`Wrote ${WORKERS_DIR}/ (the Worker and the admin app).`)
      io.out(
        result.wroteWrangler
          ? 'Wrote wrangler.jsonc: check its name, then set secrets with `npx wrangler secret put`.'
          : 'Kept your wrangler config: it needs nodejs_compat, the ASSETS binding and the alias in `easy-cms build --help`.',
      )
      io.out('Next: npx easy-cms migrate (against the same database), then npx wrangler deploy')
      return 0
    }
    if (command === 'generate:types') {
      const out = values.out ?? 'easy-cms-types.ts'
      const file = isAbsolute(out) ? out : resolve(cwd, out)
      await writeFile(file, generateTypes(config))
      io.out(`Wrote ${file}`)
      return 0
    }
    if (command === 'copy') return await copy(values.from, config, cwd, logger, io)
    if (command === 'backup:decrypt') {
      const source = rest.join(' ').trim()
      const key = config.backups?.encryptionKey
      if (!source || !key) {
        io.err(source ? 'Set backups.encryptionKey in the config.\n' : 'Missing backup file.\n')
        io.err(COMMAND_HELP['backup:decrypt'] as string)
        return 1
      }
      const input = isAbsolute(source) ? source : resolve(cwd, source)
      const target = values.out ?? input.replace(/\.enc$/, '')
      const out = isAbsolute(target) ? target : resolve(cwd, target)
      if (out === input || existsSync(out)) {
        io.err(`${out} already exists; choose another name with --out.`)
        return 1
      }
      await writeFile(out, decryptBackup(await readFile(input), key))
      io.out(`Decrypted ${input} to ${out}`)
      return 0
    }
    // admin:create and seed write, so the schema must exist: push in development like the app
    // does; in production it must be migrated already.
    const production = process.env.NODE_ENV === 'production'
    const schema =
      command === 'admin:create'
        ? production
          ? 'skip'
          : 'push'
        : command === 'seed'
          ? production
            ? 'verify'
            : 'skip' // pushed below, unless the project uses migrations
          : 'skip'
    if (command === 'migrate:create' && values.empty && values.data) {
      io.err('Choose one: --empty or --data.\n')
      io.err(COMMAND_HELP['migrate:create'] as string)
      return 1
    }
    const seedFile = command === 'seed' ? findSeedFile(cwd, values.file) : undefined
    if (command === 'seed' && !seedFile) {
      io.err(
        values.file
          ? `${resolve(cwd, values.file)} not found.`
          : `No seed file: create easy-cms/seed.ts with\n  export default async (cms) => { … }`,
      )
      return 1
    }
    const open = (mode: typeof schema | 'push') =>
      createEasyCMS(config, {
        cwd,
        schema: mode,
        logger,
        interactive: io.interactive,
        scheduler: false,
      })
    let cms = await open(schema)
    // Seeding in development: push the schema like the app does, but never onto a database that
    // migrations made (a build without NODE_ENV=production): `migrate` would refuse it afterwards.
    if (command === 'seed' && !production && (await cms.db.migrationStatus()).length === 0) {
      await cms.destroy()
      cms = await open('push')
    }
    try {
      switch (command) {
        case 'backup': {
          const target = rest.join(' ').trim()
          if (!target) {
            io.err('Missing backup file.\n')
            io.err(COMMAND_HELP.backup as string)
            return 1
          }
          if (!cms.db.backup && !cms.config.backups?.sqlite) {
            io.err(
              'Postgres is copied into a SQLite file: add backups: { sqlite } to the config (sqlite from @easy-cms/db-sqlite).\nOr use pg_dump, e.g.\n  pg_dump --format=custom --file=cms.dump "$DATABASE_URL"',
            )
            return 1
          }
          const file = isAbsolute(target) ? target : resolve(cwd, target)
          if (existsSync(file)) {
            io.err(`${file} already exists; choose a new file name.`)
            return 1
          }
          await mkdir(dirname(file), { recursive: true })
          // `.gz`: compressed, like the backups made from the admin.
          if (file.endsWith('.gz')) {
            const plain = file.slice(0, -3)
            await writeBackupFile(cms, plain)
            await writeFile(file, gzipSync(await readFile(plain)))
            await rm(plain, { force: true })
          } else {
            await writeBackupFile(cms, file)
          }
          io.out(`Backed up the database to ${file}`)
          return 0
        }
        case 'jobs:run': {
          const { scheduled, webhooks, emails, outbox } = await cms.runJobs()
          const { ran, failed } = scheduled
          io.out(`Ran ${ran} scheduled job(s)${failed ? `, ${failed} failed` : ''}.`)
          if (webhooks.sent || webhooks.failed)
            io.out(
              `Retried webhooks: ${webhooks.sent} sent${webhooks.failed ? `, ${webhooks.failed} gave up` : ''}.`,
            )
          if (emails.sent || emails.failed)
            io.out(
              `Retried emails: ${emails.sent} sent${emails.failed ? `, ${emails.failed} gave up` : ''}.`,
            )
          if (outbox.ran || outbox.failed)
            io.out(
              `Outbox: ${outbox.ran} ran${outbox.failed ? `, ${outbox.failed} failed (retried later)` : ''}.`,
            )
          return failed ? 1 : 0
        }
        case 'audit:resign': {
          const { checked, resigned, invalid } = await cms.audit.resign()
          io.out(`Checked ${checked} audit entries: ${resigned} signed with the current secret.`)
          if (invalid.length === 0) return 0
          io.err(
            `${invalid.length} entries match no secret (changed after they were written), left as they are: #${invalid.slice(0, 20).join(', #')}${invalid.length > 20 ? ', …' : ''}`,
          )
          return 1
        }
        case 'reset-sign-in': {
          const { was, rules } = await cms.signIn.reset(null)
          if (was.on.length === 0 && was.off.length === 0 && !rules) {
            io.out("Sign-in is as the config sets it: admins hadn't changed it.")
            return 0
          }
          const providers = cms.config.auth.providers.map((p) => p.name)
          const password = cms.config.auth.password
          const changed = [
            ...(was.on.length
              ? [`${was.on.length} provider(s) turned on in the admin are off`]
              : []),
            ...(was.off.length ? [`${was.off.join(', ')} are on again`] : []),
            ...(rules
              ? [
                  "who may use a password and sign up, roles from groups and who needs an authenticator app are the config's again",
                ]
              : []),
          ]
          io.out(
            `Sign-in is back to the config's: ${changed.join(', ')}. People sign in with ${[
              ...(password === true
                ? ['a password']
                : password === false
                  ? ['a password (admins)']
                  : ['a password (break-glass accounts)']),
              ...providers,
            ].join(', ')}.`,
          )
          return 0
        }
        case 'reset-totp': {
          const email = rest.join(' ').trim().toLowerCase()
          if (!email) {
            io.err('Missing email.\n')
            io.err(COMMAND_HELP['reset-totp'] as string)
            return 1
          }
          const { docs } = await cms.find('users', {
            where: { email: { equals: email } },
            limit: 1,
          } as never)
          const user = docs[0] as { id: number | string } | undefined
          if (!user) {
            io.err(`No user has the email ${email}.`)
            return 1
          }
          io.out(
            (await cms.auth.totp.reset(null, user.id))
              ? `${email} has no authenticator app any more and is signed out everywhere.`
              : `${email} has no authenticator app: nothing to reset.`,
          )
          return 0
        }
        case 'secrets:rotate': {
          const connections =
            cms.config.integrations.length > 0 ? (await cms.integrations.rotate()).resealed : 0
          const apps = (await cms.auth.totp.rotate()).resealed
          io.out(
            `${connections} connections and ${apps} authenticator apps encrypted with the current secret. previousSecrets can go once every server runs with it.`,
          )
          return 0
        }
        case 'search:reindex': {
          if (!cms.config.search) {
            io.err('Set `search` in the config first, e.g. search: memorySearch().')
            return 1
          }
          if (cms.config.search.ephemeral) {
            io.out(
              'This search index lives in the memory of the server process and is built when it starts: restart the server instead.',
            )
            return 0
          }
          const slug = rest.join(' ').trim()
          for (const done of await cms.reindexSearch(slug || undefined))
            io.out(`Indexed ${done.documents} document(s) of ${done.collection}.`)
          return 0
        }
        case 'recompute': {
          const slug = rest.join(' ').trim()
          if (!slug) {
            io.err('Missing collection.\n')
            io.err(COMMAND_HELP.recompute as string)
            return 1
          }
          const after = values.after === undefined ? undefined : parseAfter(values.after)
          if (after === null) {
            io.err(`--after must be an id (got ${values.after}).`)
            return 1
          }
          const done = await cms.recompute(slug, {
            ...(after !== undefined ? { after } : {}),
            onBatch: ({ scanned, updated, last }) =>
              io.out(`${scanned} checked, ${updated} updated (last id ${last})`),
          })
          io.out(`Done: ${done.scanned} document(s) of ${slug} checked, ${done.updated} updated.`)
          return 0
        }
        case 'migrate': {
          const applied = await cms.db.migrate()
          const { tableSchema } = cms.db
          const where = tableSchema ? ` in schema ${tableSchema}` : ''
          io.out(
            applied.length === 0
              ? `No pending migrations${where}.`
              : `Applied ${applied.length} migration(s)${where}.`,
          )
          return 0
        }
        case 'migrate:schema':
          return await moveSchema(cms.db, values.from, values.yes ?? false, io)
        case 'migrate:create': {
          const name = rest.join(' ').trim()
          if (!name) {
            io.err('Missing migration name.\n')
            io.err(COMMAND_HELP['migrate:create'] as string)
            return 1
          }
          const kind = values.empty ? 'empty' : values.data ? 'data' : 'changes'
          const created = await cms.db.createMigration({ name, kind })
          if (!created) {
            io.out('No changes; nothing to migrate.')
          } else if (kind === 'empty') {
            io.out(`Created ${created.file}: write its SQL.`)
            io.out('Commit it, then run `easy-cms migrate` where you deploy.')
          } else {
            io.out(`Created ${created.file} (${created.statements.length} statements).`)
            if (created.dataFile) io.out(`Created ${created.dataFile}: write its data step.`)
            io.out('Review it, commit it, then run `easy-cms migrate` where you deploy.')
            // Stored computed fields are worked out in TypeScript, which SQL can't run.
            for (const [slug, fields] of newComputedColumns(cms.config, created.statements))
              io.out(
                `New stored computed field(s) ${fields.join(', ')} of ${slug}: after \`easy-cms migrate\`, run \`easy-cms recompute ${slug}\` to fill them in existing documents.`,
              )
          }
          return 0
        }
        case 'admin:create': {
          const email =
            values.email ?? (io.interactive && io.prompt ? await io.prompt('Email: ') : '')
          if (!email) {
            io.err('Missing --email.\n')
            io.err(COMMAND_HELP['admin:create'] as string)
            return 1
          }
          const password =
            process.env.EASY_CMS_ADMIN_PASSWORD ??
            (io.interactive && io.prompt
              ? await io.prompt('Password (8+ characters): ', { hidden: true })
              : '')
          if (!password) {
            io.err('Missing password: run in a terminal or set EASY_CMS_ADMIN_PASSWORD.')
            return 1
          }
          try {
            const user = await cms.create('users', {
              email,
              password,
              role: values.role ?? 'admin',
              ...(values.name ? { name: values.name } : {}),
            })
            io.out(`Created ${user.role} ${user.email}. Log in at ${cms.config.admin.path}`)
            return 0
          } catch (error) {
            if (error instanceof ValidationError) {
              for (const e of error.errors) io.err(`${e.field}: ${e.message}`)
              return 1
            }
            throw error
          }
        }
        case 'migrate:status': {
          const list = await cms.db.migrationStatus()
          if (list.length === 0)
            io.out('No migrations yet. Create one with `easy-cms migrate:create init`.')
          for (const m of list)
            io.out(
              `${m.applied ? '✓ applied' : '• pending'}  ${m.name}${m.data ? '  (+ data)' : ''}`,
            )
          return 0
        }
        case 'seed': {
          const seed = await importDefault(seedFile as string)
          if (typeof seed !== 'function') {
            io.err(
              `${seedFile} has no default export function: export default async (cms) => { … }`,
            )
            return 1
          }
          await seed(cms)
          io.out(`Ran ${seedFile}`)
          return 0
        }
      }
      return 1
    } finally {
      await cms.destroy()
    }
  } catch (error) {
    const known = error instanceof ConfigError || error instanceof EasyCMSError
    if (error instanceof Error)
      io.err(!known && process.env.DEBUG ? (error.stack ?? error.message) : error.message)
    else io.err(String(error))
    return 1
  }
}

/** `easy-cms migrate:schema`: says what would move and who would lose the tables, asks, moves. */
async function moveSchema(
  db: Database,
  from: string | undefined,
  yes: boolean,
  io: IO,
): Promise<number> {
  if (!db.planSchemaMove) {
    io.err('This database has no schemas to move between: only Postgres does.')
    return 1
  }
  const move = await db.planSchemaMove(from)
  if (!move) {
    io.out(`Nothing to move: the tables are in schema ${db.tableSchema} already.`)
    return 0
  }
  const { to, tables, others, withoutPath, withoutUsage } = move
  io.out(`${tables.length} table(s) move from schema ${move.from} to ${to}:`)
  for (const table of tables) io.out(`  ${table}`)
  if (others.length > 0)
    io.out(`Not Easy CMS's, so they stay in ${move.from}: ${others.join(', ')}`)
  if (withoutUsage.length > 0)
    io.err(
      `warning: these roles can read the tables now but may not use schema ${to}, and lose them: ${withoutUsage.join(', ')}. For each that needs them: GRANT USAGE ON SCHEMA "${to}" TO <role>`,
    )
  if (withoutPath.length > 0)
    io.err(
      `warning: these roles don't have ${to} in their search_path: ${withoutPath.join(', ')}. An app running as one of them, without \`schema\` in its config, stops working after the move. First: ALTER ROLE <role> SET search_path = "${to}", public, then restart the app.`,
    )
  if (!yes) {
    if (!io.interactive || !io.prompt) {
      io.err('Nothing moved: run it in a terminal to confirm, or pass --yes.')
      return 1
    }
    const answer = await io.prompt('Move them? (y/N) ')
    if (!/^y(es)?$/i.test(answer.trim())) {
      io.out('Nothing moved.')
      return 1
    }
  }
  await move.run()
  io.out(`Moved ${tables.length} table(s) to schema ${to}. Now deploy the config with \`schema\`.`)
  return 0
}

/** A command from the config's `commands` (e.g. added by a plugin). */
async function pluginCommand(
  command: string,
  args: readonly string[],
  values: Readonly<Record<string, string | boolean | undefined>>,
  io: IO,
): Promise<number> {
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
  const cwd = text(values.cwd) ?? process.cwd()
  const configFile = text(values.config)
  loadDotEnv(cwd)
  const logger: Logger = { info: io.out, warn: (m) => io.err(`warning: ${m}`), error: io.err }
  const unknown = (note?: string) => {
    io.err(`Unknown command "${command}".\n`)
    io.err(HELP)
    if (note) io.err(note)
    return 1
  }
  let config: Awaited<ReturnType<typeof loadConfig>>
  try {
    config = await loadConfig({ cwd, ...(configFile ? { configFile } : {}) })
  } catch (error) {
    return unknown(`(Commands from the config were not loaded: ${(error as Error).message})`)
  }
  try {
    const found = config.cliCommands.find((c) => c.name === command)
    if (!found) {
      const extra = config.cliCommands.map((c) => `  ${c.name.padEnd(24)}${c.description}`)
      return unknown(extra.length ? `Commands from your config:\n${extra.join('\n')}\n` : undefined)
    }
    if (values.help) {
      io.out(found.help ?? `Usage: easy-cms ${found.name}\n\n${found.description}\n`)
      return 0
    }
    const cms = await createEasyCMS(config, {
      cwd,
      schema: 'skip',
      logger,
      interactive: io.interactive,
      scheduler: false,
    })
    try {
      const flags = Object.fromEntries(
        Object.entries(values)
          .filter(([key, value]) => !['config', 'cwd', 'help'].includes(key) && value !== undefined)
          // `--dry-run` → `dryRun`
          .map(([key, value]) => [
            key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()),
            value,
          ]),
      ) as Record<string, string | boolean>
      return (await found.run({ cms: cms as unknown as EasyCMS, args, flags, log: io.out })) ?? 0
    } finally {
      await cms.destroy()
    }
  } catch (error) {
    if (error instanceof ValidationError) {
      for (const e of error.errors) io.err(`${e.field}: ${e.message}`)
      return 1
    }
    const known = error instanceof ConfigError || error instanceof EasyCMSError
    if (error instanceof Error)
      io.err(!known && process.env.DEBUG ? (error.stack ?? error.message) : error.message)
    else io.err(String(error))
    return 1
  }
}

const RENAMED_COMMANDS: Readonly<Record<string, string>> = {
  'create-admin': 'admin:create',
  'run-scheduled': 'jobs:run',
}

const snakeCase = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toLowerCase()

/**
 * Collections whose new migration adds the column of a stored computed field (ADR-0075), with
 * those fields: their existing rows get the value from `easy-cms recompute`.
 */
function newComputedColumns(
  config: { collections: readonly { slug: string; fields: readonly Field[] }[] },
  statements: readonly string[],
): Map<string, string[]> {
  const added = statements.filter((s) => /\balter\s+table\b[\s\S]*\badd\b/i.test(s))
  const found = new Map<string, string[]>()
  for (const collection of config.collections) {
    const table = snakeCase(collection.slug)
    const walk = (fields: readonly Field[], path: string[], column: string[]) => {
      for (const field of fields) {
        const at = [...path, field.name]
        if (field.computed?.mode === 'stored') {
          const name = [...column, field.name].map(snakeCase).join('_')
          if (added.some((s) => s.includes(table) && new RegExp(`["\`]${name}["\`]`).test(s)))
            found.set(collection.slug, [...(found.get(collection.slug) ?? []), at.join('.')])
        } else if (field.type === 'group') walk(field.fields, at, [...column, field.name])
        else if (field.type === 'array') walk(field.fields, at, [])
      }
    }
    walk(collection.fields, [], [])
  }
  return found
}

/** `--after`: an integer id, or a text id; `null` when empty. */
function parseAfter(value: string): number | string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  return /^[1-9]\d*$/.test(trimmed) ? Number(trimmed) : trimmed
}

const OPTIONS = {
  config: { type: 'string' },
  cwd: { type: 'string' },
  out: { type: 'string' },
  from: { type: 'string' },
  email: { type: 'string' },
  name: { type: 'string' },
  role: { type: 'string' },
  port: { type: 'string' },
  host: { type: 'string' },
  watch: { type: 'boolean' },
  'trust-proxy': { type: 'boolean' },
  target: { type: 'string' },
  empty: { type: 'boolean' },
  data: { type: 'boolean' },
  file: { type: 'string' },
  after: { type: 'string' },
  yes: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const

/**
 * `easy-cms build:admin`: from @easy-cms/admin-build, installed in the project (it brings Vite,
 * so it isn't a dependency of the CLI).
 */
async function buildAdminModules(
  files: readonly string[],
  values: ReturnType<typeof parse>['values'],
  cwd: string,
  io: IO,
): Promise<number> {
  let file: string
  try {
    file = createRequire(join(cwd, 'package.json')).resolve('@easy-cms/admin-build')
  } catch {
    io.err(
      'Building admin components needs @easy-cms/admin-build: npm install -D @easy-cms/admin-build',
    )
    return 1
  }
  const { buildAdmin } = (await import(
    pathToFileURL(file).href
  )) as typeof import('@easy-cms/admin-build')
  await buildAdmin({
    cwd,
    entries: files,
    ...(values.out ? { out: values.out } : {}),
    watch: values.watch ?? false,
    log: io.out,
    warn: io.err,
  })
  if (values.watch) await new Promise(() => {}) // until stopped
  return 0
}

/** `easy-cms/seed.ts` (or .mts, .js, .mjs), or the `--file` given; undefined when missing. */
function findSeedFile(cwd: string, file: string | undefined): string | undefined {
  const candidates = file
    ? [isAbsolute(file) ? file : resolve(cwd, file)]
    : ['.ts', '.mts', '.js', '.mjs'].map((ext) => join(cwd, 'easy-cms', `seed${ext}`))
  return candidates.find((c) => existsSync(c))
}

function parse(argv: readonly string[]) {
  return parseArgs({ args: [...argv], allowPositionals: true, options: OPTIONS })
}

async function serve(
  values: ReturnType<typeof parse>['values'],
  cwd: string,
  logger: Logger,
  load: () => ReturnType<typeof loadConfig>,
  io: IO,
): Promise<number> {
  const port = Number(values.port ?? process.env.PORT ?? 4000)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    io.err(`Invalid port "${values.port ?? process.env.PORT}".`)
    return 1
  }
  const host = values.host ?? process.env.HOST
  const config = await load()
  // `logs.format: 'json'` (or EASY_CMS_LOG_FORMAT=json): every line JSON, these ones too.
  const json = logFormat(config.logs) === 'json'
  const serverLogger = json ? jsonLogger() : logger
  const server = await startServer({
    port,
    ...(host ? { host } : {}),
    cwd,
    logger: serverLogger,
    loadConfig: load,
    watch: values.watch ?? false,
    trustProxy: values['trust-proxy'] ?? process.env.EASY_CMS_TRUST_PROXY === 'true',
  })
  const admin = `${server.url}/${config.admin.path.replace(/^\/+|\/+$/g, '')}`
  if (json) {
    serverLogger.info(`Easy CMS running at ${server.url}`, {
      ...(config.admin.enabled ? { admin } : {}),
      api: `${server.url}${config.routes.api}`,
    })
  } else {
    io.out(`Easy CMS running at ${server.url}`)
    if (config.admin.enabled) io.out(`  admin  ${admin}`)
    io.out(`  API    ${server.url}${config.routes.api}`)
    if (values.watch) io.out('  watching for changes')
  }

  await new Promise<void>((resolveStop) => {
    const stop = (signal: string) => {
      if (json) serverLogger.info(`${signal} received, shutting down`)
      else io.out(`\n${signal} received, shutting down…`)
      resolveStop()
    }
    process.once('SIGINT', () => stop('SIGINT'))
    process.once('SIGTERM', () => stop('SIGTERM'))
  })
  await server.close()
  return 0
}

/** `easy-cms copy`: opens both databases and copies the source into the (empty) target. */
async function copy(
  from: string | undefined,
  config: Awaited<ReturnType<typeof loadConfig>>,
  cwd: string,
  logger: Logger,
  io: IO,
): Promise<number> {
  if (!from) {
    io.err('Missing --from <config>.\n')
    io.err(COMMAND_HELP.copy as string)
    return 1
  }
  const sourceConfig = await loadConfig({ cwd, configFile: from })
  // Only read the source: never change its schema.
  const source = await createEasyCMS(sourceConfig, {
    cwd,
    schema: 'skip',
    logger,
    scheduler: false,
  })
  try {
    const target = await createEasyCMS(config, {
      cwd,
      // Development: create the target's tables. Production: they must be migrated already.
      schema: process.env.NODE_ENV === 'production' ? 'verify' : 'push',
      logger,
      interactive: io.interactive,
      scheduler: false,
    })
    try {
      io.out(`Copying from ${sourceConfig.db.name} (${from}) to ${config.db.name}…`)
      const result = await copyDatabase(source.db, target.db, {
        onTable: ({ table, rows }) => {
          if (rows > 0) io.out(`  ${table}: ${rows}`)
        },
      })
      io.out(`Copied ${result.rows} row(s) from ${result.tables} table(s).`)
      io.out('Uploaded files were not copied; they stay in the uploads folder or bucket.')
      return 0
    } finally {
      await target.destroy()
    }
  } finally {
    await source.destroy()
  }
}

/** Loads `<cwd>/.env` like Nuxt and Next do. Variables already set are kept. */
function loadDotEnv(cwd: string) {
  const file = join(cwd, '.env')
  if (existsSync(file)) process.loadEnvFile(file)
}

export {
  createStandaloneHandler,
  type RunningServer,
  type StartOptions,
  startServer,
} from './serve.js'

/**
 * `importDefault` of `@easy-cms/core`, looked up when used: it is new in core 1.50, and a static
 * import would stop this package from loading beside an older core (npm installs the newest
 * easy-cms with a pinned core).
 */
async function importDefault(file: string): Promise<unknown> {
  const internal: { importDefault?: (file: string) => Promise<unknown> } = await import(
    '@easy-cms/core/internal'
  )
  if (!internal.importDefault)
    throw new Error(
      `Loading ${file} needs @easy-cms/core 1.50 or later: upgrade every @easy-cms/* package together.`,
    )
  return internal.importDefault(file)
}
