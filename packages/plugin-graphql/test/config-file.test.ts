import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'

/**
 * `easy-cms.config.ts` is loaded by jiti, this plugin by Node. With graphql 17 they used to pick
 * different files of it, so types from the config's `extend` broke the whole schema. Only a real
 * Node process shows it: vitest resolves packages its own way.
 */
it('takes graphql types made in the config file', async () => {
  // Inside the package, to find the same dependencies.
  const tmp = join(import.meta.dirname, '.tmp')
  await mkdir(tmp, { recursive: true })
  const dir = await mkdtemp(join(tmp, 'config-'))
  try {
    await writeFile(
      join(dir, 'easy-cms.config.ts'),
      `import { GraphQLInt } from 'graphql'
import { GraphQLString } from 'graphql/type'
export default { extend: { query: { a: { type: GraphQLInt }, b: { type: GraphQLString } } } }
`,
    )
    await writeFile(
      join(dir, 'run.mjs'),
      `import { importConfig } from '@easy-cms/core/internal'
import { GraphQLInt, GraphQLString } from 'graphql'
const { a, b } = (await importConfig(process.argv[2])).extend.query
console.log(a.type === GraphQLInt, b.type === GraphQLString)
`,
    )
    const { stdout } = await promisify(execFile)(process.execPath, [
      join(dir, 'run.mjs'),
      join(dir, 'easy-cms.config.ts'),
    ])
    expect(stdout.trim()).toBe('true true')
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
