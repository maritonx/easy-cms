import { cpSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { defineConfig, sharedEasyCMS, ValidationError } from '@easy-cms/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db, SECRET, tempProject } from './helpers.js'

/**
 * Two copies of core in one server, as Next.js makes when it bundles core (pages in one, route
 * handlers in the other): a page makes the CMS, the REST API of the other copy answers with it.
 */

const core = dirname(
  realpathSync(createRequire(import.meta.url).resolve('@easy-cms/core/package.json')),
)
const root = realpathSync(mkdtempSync(join(tmpdir(), 'easy-cms-copy-')))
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

const config = () =>
  defineConfig({
    secret: SECRET,
    db: db(),
    auth: { maxLoginAttempts: 2 },
    collections: [
      {
        slug: 'posts',
        access: { create: () => true, read: () => true },
        fields: [{ name: 'title', type: 'text', required: true }],
      },
    ],
  })

describe('two copies of core in one server', () => {
  it('answers with the status, code and fields of the error', async () => {
    expect(copy.ValidationError).not.toBe(ValidationError)
    const cms = await sharedEasyCMS(config(), { cwd: tempProject() })
    try {
      await cms.create('users', { email: 'a@x.co', password: 'password123', role: 'admin' })
      const api = copy.createApiHandler(config())
      const send = async (path: string, body?: unknown) => {
        const res = await api(
          new Request(`http://cms.test/api/cms${path}`, {
            method: body ? 'POST' : 'GET',
            headers: { 'content-type': 'application/json' },
            ...(body ? { body: JSON.stringify(body) } : {}),
          }),
        )
        return { res, body: (await res.json()) as { errors: Record<string, unknown>[] } }
      }

      const bad = await send('/auth/verify-email', { token: 'bad' })
      expect(bad.res.status).toBe(400)
      expect(bad.body.errors[0]).toMatchObject({ field: 'token', code: 'VALIDATION_ERROR' })

      const invalid = await send('/posts', {})
      expect(invalid.res.status).toBe(400)
      expect(invalid.body.errors[0]).toMatchObject({ field: 'title', rule: 'required' })

      const missing = await send('/posts/999999')
      expect(missing.res.status).toBe(404)

      const login = { email: 'a@x.co', password: 'wrong-password' }
      const wrong = await send('/auth/login', login)
      expect(wrong.res.status).toBe(401)
      expect(wrong.res.headers.get('www-authenticate')).toBe('Bearer')
      expect(wrong.body.errors[0]?.code).toBe('UNAUTHORIZED')
      await send('/auth/login', login)
      const locked = await send('/auth/login', login)
      expect(locked.res.status).toBe(429)
      expect(locked.res.headers.get('retry-after')).toBe(String(15 * 60))
    } finally {
      await cms.destroy()
    }
  })
})
