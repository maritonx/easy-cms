// Breaking changes to the schema `@easy-cms/plugin-graphql` generates. Its names are API: clients
// and their generated types depend on them. The snapshot shows a change as a diff, but `vitest -u`
// makes any change pass. CI runs this on every pull request: it compares the snapshot with the one
// on the base branch, and fails on a breaking change that no changeset of the pull request calls
// "Breaking". Changes that may surprise a client (a new enum value, another default) only warn.
//
//   node scripts/check-graphql-schema.mjs [--base <commit>] [--root <dir>]
//
// The base is HEAD^1: the base branch, in the merge commit GitHub checks out for a pull request.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const PACKAGE = '@easy-cms/plugin-graphql'
const SNAPSHOT = 'packages/plugin-graphql/test/__snapshots__/schema.graphql'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const root = option('--root', process.cwd())
const base = option('--base', 'HEAD^1')
const git = (...command) => execFileSync('git', command, { cwd: root, encoding: 'utf8' })

/** A changeset for the plugin with the word "Breaking" in its text. */
function announces(file) {
  const [, packages, text] = readFileSync(join(root, file), 'utf8').match(
    /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/,
  ) ?? [null, '', '']
  return packages.includes(PACKAGE) && /\bBreaking\b/.test(text)
}

git('rev-parse', '--verify', '--quiet', `${base}^{commit}`) // Stops here when the base isn't there.
if (!git('ls-tree', '--name-only', base, '--', SNAPSHOT).trim()) {
  console.log(`${base} has no ${SNAPSHOT}: nothing to compare.`)
  process.exit(0)
}
if (!existsSync(join(root, SNAPSHOT))) {
  console.log(`::error::${SNAPSHOT} is gone. If it moved, change SNAPSHOT in this script.`)
  process.exit(1)
}

const require = createRequire(new URL('../packages/plugin-graphql/package.json', import.meta.url))
const { buildSchema, findBreakingChanges, findDangerousChanges } = require('graphql')
const before = buildSchema(git('show', `${base}:${SNAPSHOT}`))
const after = buildSchema(readFileSync(join(root, SNAPSHOT), 'utf8'))
const breaking = findBreakingChanges(before, after)
const dangerous = findDangerousChanges(before, after)

const annotate = (level, title, changes) => {
  for (const { description } of changes)
    console.log(`::${level} file=${SNAPSHOT},title=${title}::${description}`)
}
annotate('warning', 'GraphQL schema: may surprise clients', dangerous)
if (breaking.length === 0) {
  console.log('No breaking change in the GraphQL schema.')
  process.exit(0)
}

const announced = git('diff', '--name-only', '--diff-filter=AMR', base, '--', '.changeset')
  .split('\n')
  .filter((file) => file.endsWith('.md'))
  .find(announces)
annotate(announced ? 'warning' : 'error', 'GraphQL schema: breaking change', breaking)
if (announced) {
  console.log(`\nAnnounced in ${announced}.`)
  process.exit(0)
}
console.log(`
${breaking.length} breaking change(s) in the GraphQL schema, and no changeset says so. Either undo them, or, when they are meant:
  1. Add a changeset for ${PACKAGE} whose text says "Breaking" and what clients must change.
  2. Add a section to website/guide/upgrading.md and its Thai version.
  3. While the plugin is experimental, the time until it is stable starts again (website/guide/versioning.md).`)
process.exit(1)
