import { cpSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createApiHandler, defineConfig, sharedEasyCMS } from '@easy-cms/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db, SECRET, tempProject } from './helpers.js'

/**
 * Two copies of core in one server, as Next.js makes when it bundles core (pages in one, route
 * handlers in the other): a page makes the CMS, the other copy gives the admin its schema.
 */

const core = dirname(
  realpathSync(createRequire(import.meta.url).resolve('@easy-cms/core/package.json')),
)
const root = realpathSync(mkdtempSync(join(tmpdir(), 'easy-cms-schema-copy-')))
let copy: typeof import('@easy-cms/core')

beforeAll(async () => {
  const browser = join(core, 'dist', 'browser')
  cpSync(join(core, 'dist'), join(root, 'dist'), {
    recursive: true,
    filter: (path) => path !== browser && !path.startsWith(browser + sep),
  })
  cpSync(join(core, 'package.json'), join(root, 'package.json'))
  symlinkSync(join(core, 'node_modules'), join(root, 'node_modules'), 'junction')
  copy = await import(pathToFileURL(join(root, 'dist', 'index.js')).href)
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const note = (name: string) => ({ name, type: 'ui', admin: { component: 'acme-note' } }) as const

const config = () =>
  defineConfig({
    secret: SECRET,
    db: db(),
    collections: [
      {
        slug: 'deals',
        fields: [
          { name: 'title', type: 'text' },
          note('hint'),
          { name: 'tasks', type: 'join', collection: 'tasks', on: 'deal' },
          {
            name: 'terms',
            type: 'group',
            fields: [{ name: 'days', type: 'number' }, note('inner')],
          },
          {
            name: 'body',
            type: 'blocks',
            blocks: [{ slug: 'quote', fields: [{ name: 'text', type: 'text' }, note('tip')] }],
          },
        ],
        stateMachine: {
          initial: 'open',
          states: { open: {}, won: {} },
          transitions: { win: { from: 'open', to: 'won' } },
        },
      },
      {
        slug: 'tasks',
        fields: [
          { name: 'name', type: 'text' },
          { name: 'deal', type: 'relationship', to: 'deals' },
        ],
      },
    ],
    globals: [{ slug: 'site', fields: [{ name: 'name', type: 'text' }, note('help')] }],
  })

interface SchemaField {
  name: string
  fields?: SchemaField[]
  blocks?: { fields: SchemaField[] }[]
}
interface Schema {
  collections: {
    slug: string
    fields: SchemaField[]
    actions?: { name: string; transition?: unknown }[]
  }[]
  globals: { slug: string; fields: SchemaField[] }[]
}

const names = (fields?: SchemaField[]) => fields?.map((f) => f.name)

describe('the admin schema with two copies of core in one server', () => {
  it('has the ui and join fields and the transitions', async () => {
    const cms = await sharedEasyCMS(config(), { cwd: tempProject() })
    try {
      await cms.create('users', { email: 'a@x.co', password: 'password123', role: 'admin' })
      const { token } = await cms.auth.login({ email: 'a@x.co', password: 'password123' })
      const schema = async (api: (request: Request) => Promise<Response>) => {
        const res = await api(
          new Request('http://cms.test/api/cms/admin/ui/schema', {
            headers: { authorization: `Bearer ${token}` },
          }),
        )
        expect(res.status).toBe(200)
        return (await res.json()) as Schema
      }
      const theirs = await schema(copy.createApiHandler(config()))

      const deals = theirs.collections.find((c) => c.slug === 'deals')
      const field = (name: string) => deals?.fields.find((f) => f.name === name)
      expect.soft(names(deals?.fields)).toContain('hint')
      expect.soft(names(deals?.fields)).toContain('tasks')
      expect.soft(names(field('terms')?.fields)).toEqual(['days', 'inner'])
      expect.soft(names(field('body')?.blocks?.[0]?.fields)).toEqual(['text', 'tip'])
      expect
        .soft(names(theirs.globals.find((g) => g.slug === 'site')?.fields))
        .toEqual(['name', 'help'])
      expect
        .soft(deals?.actions?.find((a) => a.name === 'win')?.transition)
        .toEqual({ from: ['open'], to: 'won' })
      // And nothing else differs from the copy that made the CMS.
      expect.soft(theirs).toEqual(await schema(createApiHandler(config())))
    } finally {
      await cms.destroy()
    }
  })
})
