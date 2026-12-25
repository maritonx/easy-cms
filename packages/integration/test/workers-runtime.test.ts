import { builtinModules } from 'node:module'
import { join } from 'node:path'
import { createEasyCMS } from '@easy-cms/core'
import { build } from 'esbuild'
import { Miniflare } from 'miniflare'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { serveHrana } from './fixtures/hrana-server.js'
import { workerConfig } from './fixtures/worker-config.js'
import { DIALECT, tempProject } from './helpers.js'

// `createWorker` in workerd, on SQLite over HTTP. Workers stops what a request still does once its
// response is sent, unless `ctx.waitUntil` has it; a write stopped so must not hold up the others.

/** The Worker, bundled as Wrangler does. The schema is there already: a Worker has no files. */
async function bundle(): Promise<string> {
  const builtin = new RegExp(`^(${builtinModules.filter((m) => !/^_|:/.test(m)).join('|')})$`)
  const result = await build({
    stdin: {
      contents: `
        import { createWorker } from 'easy-cms/workers'
        import { workerConfig } from './fixtures/worker-config.ts'
        const config = workerConfig(process.env.DATABASE_URL)
        const { init } = config.db
        export default createWorker({
          ...config,
          db: { ...config.db, init: (args) => init({ ...args, schema: 'skip' }) },
        })`,
      resolveDir: import.meta.dirname,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    conditions: ['workerd', 'worker', 'browser'],
    mainFields: ['browser', 'module', 'main'],
    external: ['node:*', 'cloudflare:*'],
    logLevel: 'error',
    plugins: [
      {
        name: 'workers',
        setup(b) {
          b.onResolve({ filter: builtin }, ({ path }) => ({ path: `node:${path}`, external: true }))
          // What `easy-cms build --target workers` makes unavailable.
          b.onResolve({ filter: /^(sharp|@opentelemetry\/api|drizzle-kit\/api)$/ }, () => ({
            path: 'unavailable',
            namespace: 'unavailable',
          }))
          b.onLoad({ filter: /.*/, namespace: 'unavailable' }, () => ({
            contents: `throw new Error('not available on Workers')`,
          }))
        },
      },
    ],
  })
  return result.outputFiles[0]?.text ?? ''
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe.skipIf(DIALECT !== 'sqlite')('writes on Cloudflare Workers', () => {
  let mf: Miniflare
  let database: Awaited<ReturnType<typeof serveHrana>>
  let delay: (statements: string[]) => number = () => 0
  beforeAll(async () => {
    const file = join(tempProject(), 'cms.db')
    const cms = await createEasyCMS(workerConfig(`file:${file}`), {
      schema: 'push',
      scheduler: false,
    })
    await cms.destroy()
    database = await serveHrana(file, (statements) => delay(statements))
    mf = new Miniflare({
      workers: [
        {
          config: {
            name: 'cms',
            compatibilityDate: '2026-01-01',
            compatibilityFlags: ['nodejs_compat'],
            env: {
              DATABASE_URL: { type: 'text', value: database.url },
              NODE_ENV: { type: 'text', value: 'production' },
            },
            manifest: {
              mainModule: 'worker.mjs',
              modules: { 'worker.mjs': { type: 'esm', contents: await bundle() } },
            },
          },
        },
      ],
    })
    expect((await mf.dispatchFetch('http://cms.test/healthz')).status).toBe(200)
  })
  afterAll(async () => {
    await mf?.dispose()
    await database?.close()
  })

  const list = () =>
    mf.dispatchFetch('http://cms.test/api/cms/posts', {
      headers: { 'cf-connecting-ip': '203.0.113.7' },
    })
  /** The status of creating a post, or `hung` after `within` ms. */
  const create = (title: string, within: number) =>
    Promise.race([
      mf
        .dispatchFetch('http://cms.test/api/cms/posts', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title }),
        })
        .then(async (response) => {
          await response.text()
          return response.status
        }),
      sleep(within).then(() => 'hung' as const),
    ])

  it('keeps the Worker for the rate limiter, which saves its counts after the response', async () => {
    const saved: string[] = []
    const isSave = (sql: string) => /^\s*(insert|update)\b.*rate_limits/is.test(sql)
    delay = (statements) => {
      const save = statements.find(isSave)
      if (save) saved.push(save)
      // The response is sent while the counts are still being saved.
      if (save) return 500
      return statements.some((sql) => /from "ecms_posts"/i.test(sql)) ? 50 : 0
    }
    // Counts are saved every 5 seconds, by whichever request comes then.
    await sleep(5200)
    const read = await list()
    await read.text()
    expect(read.status).toBe(200)
    expect(saved).toHaveLength(1)
    expect(await create('after the counts', 5000)).toBe(201)
  })

  it('goes on after a write that was stopped with its request', async () => {
    delay = (statements) =>
      statements.some((sql) => /^\s*insert into "ecms_posts"/i.test(sql)) ? 400 : 0
    const left = await mf.dispatchFetch('http://cms.test/api/cms/leave-a-write', { method: 'POST' })
    expect(await left.text()).toBe('left')
    delay = () => 0
    expect(await create('after the stopped write', 20_000)).toBe(201)
    // And the ones after it don't wait for their turn (10 seconds). The stopped write's lock (5
    // seconds) may fall on this one instead, when the write before got to the database first.
    expect(await create('the next one', 8000)).toBe(201)
  })
})
