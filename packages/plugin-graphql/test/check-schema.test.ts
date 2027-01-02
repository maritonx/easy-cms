import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'

// scripts/check-graphql-schema.mjs, which CI runs on pull requests.
const SCRIPT = fileURLToPath(new URL('../../../scripts/check-graphql-schema.mjs', import.meta.url))
const SNAPSHOT = 'packages/plugin-graphql/test/__snapshots__/schema.graphql'
const SCHEMA = `type Query { posts(limit: Int = 10): [Post!]! }
type Post { title: String summary: String size: Size }
enum Size { small large }`

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10 })
})

/** Runs the check in a repository whose last commit made these changes to `SCHEMA`'s. */
function check(files: Record<string, string>, before: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'easy-cms-check-schema-'))
  dirs.push(root)
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
      cwd: root,
      stdio: 'pipe',
    })
  const commit = (changes: Record<string, string>) => {
    for (const [file, text] of Object.entries(changes)) {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), text)
    }
    git('add', '-A')
    git('commit', '-q', '--no-gpg-sign', '--allow-empty', '-m', 'change')
  }
  git('init', '-q')
  commit({ [SNAPSHOT]: SCHEMA, ...before })
  commit(files)
  const run = spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' })
  return { status: run.status, out: run.stdout + run.stderr }
}

const renamed = { [SNAPSHOT]: SCHEMA.replace('summary', 'excerpt') }
const changeset = (text: string, name = '@easy-cms/plugin-graphql') => ({
  '.changeset/change.md': `---\n'${name}': minor\n---\n\n${text}\n`,
})

it('passes without a word when the schema stays, or only gains fields', () => {
  for (const files of [{}, { [SNAPSHOT]: SCHEMA.replace('summary', 'extra: Int summary') }]) {
    const { status, out } = check(files)
    expect(status, out).toBe(0)
    expect(out).not.toContain('::')
  }
})

it('fails on a renamed field, and names it', () => {
  const { status, out } = check(renamed)
  expect(status).toBe(1)
  expect(out).toMatch(/::error .*Post\.summary was removed/)
  expect(out).toContain('no changeset says so')
})

it('passes, with a warning, when a changeset of the plugin says "Breaking"', () => {
  const { status, out } = check({
    ...renamed,
    ...changeset('**Breaking:** `summary` is `excerpt`.'),
  })
  expect(status, out).toBe(0)
  expect(out).toMatch(/::warning .*Post\.summary was removed/)
})

it("isn't satisfied by another changeset", () => {
  // Without the word, of another package, and one that was there before.
  const breaking = changeset('**Breaking:** something.')
  expect(check({ ...renamed, ...changeset('Renames `summary`.') }).status).toBe(1)
  expect(check({ ...renamed, ...changeset('**Breaking:** x.', '@easy-cms/core') }).status).toBe(1)
  expect(check(renamed, breaking).status).toBe(1)
})

it('only warns about what may surprise a client', () => {
  const { status, out } = check({ [SNAPSHOT]: SCHEMA.replace('= 10', '= 20') })
  expect(status, out).toBe(0)
  expect(out).toMatch(/::warning .*from 10 to 20/)
})
