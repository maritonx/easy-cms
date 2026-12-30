import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEasyCMS, createRestHandler, defineConfig, silentLogger } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { expect, it } from 'vitest'
import { graphqlPlugin } from '../src/index.js'

it('visitors get a global empty until it is published, also when they ask for drafts', async () => {
  const cms = await createEasyCMS(
    defineConfig({
      secret: '9b2e7c41d8f05a63e1c4b7d92a0f6e38',
      db: sqlite({ url: 'file:./cms.db' }),
      collections: [],
      globals: [
        {
          slug: 'site',
          drafts: true,
          access: { read: () => true },
          fields: [{ name: 'name', type: 'text' }],
        },
      ],
      plugins: [graphqlPlugin()],
    }),
    { cwd: mkdtempSync(join(tmpdir(), 'ecms-gql-')), schema: 'push', logger: silentLogger },
  )
  const handle = createRestHandler(cms)
  const ask = async (query: string) => {
    const response = await handle(
      new Request('http://cms.test/api/cms/graphql', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query }),
      }),
    )
    return ((await response.json()) as { data: { site: { name: string | null } } }).data.site.name
  }
  await cms.updateGlobal('site', { name: 'Secret' })
  expect(await ask('{ site { name } }')).toBeNull()
  expect(await ask('{ site(draft: true) { name } }')).toBeNull()
  await cms.updateGlobal('site', { status: 'published' })
  expect(await ask('{ site { name } }')).toBe('Secret')
  await cms.destroy()
})
