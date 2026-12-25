import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Config } from '../src/config.js'
import { warnLegacySignature, warnOldNode, warnOutboxDefault } from '../src/next-major.js'
import { resolveConfig } from '../src/resolve-config.js'
import { baseConfig } from './helpers.js'

// What 2.0 changes, said at start (ADR-0088).

let emit: ReturnType<typeof vi.spyOn>
const warned = () =>
  (emit.mock.calls as unknown as [string, { code: string }][]).map(
    ([message, { code }]) => `${code} ${message}`,
  )
beforeEach(() => {
  ;(globalThis as { [k: symbol]: Set<string> | undefined })[
    Symbol.for('easy-cms.deprecations')
  ]?.clear()
  emit = vi.spyOn(process, 'emitWarning').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const title = { name: 'title', type: 'text' } as const
const hook = () => {}

describe('EASY_CMS_DEP007: outbox on by default', () => {
  const check = async (extra: Partial<Config>) => {
    warnOutboxDefault(await resolveConfig(baseConfig(extra)))
    return warned()
  }

  it('says nothing when nothing runs after saves, uploads included', async () => {
    expect(await check({ collections: [{ slug: 'posts', fields: [title] }] })).toEqual([])
    expect(await check({ collections: [{ slug: 'media', fields: [title] }] })).toEqual([])
    expect(await check({ upload: { folders: true } })).toEqual([])
  })

  it('names the collections and globals with after hooks', async () => {
    const [message, ...more] = await check({
      collections: [
        { slug: 'posts', fields: [title], hooks: { afterChange: [hook] } },
        { slug: 'pages', fields: [title], hooks: { beforeChange: [({ data }) => data] } },
        { slug: 'media', fields: [], hooks: { afterDelete: [hook] } },
      ],
      globals: [{ slug: 'site', fields: [title], hooks: { afterChange: [hook] } }],
    })
    expect(message).toMatch(/^EASY_CMS_DEP007 /)
    expect(message).toMatch(/after hooks \((?=.*posts)(?=.*media)(?=.*site)[^)]*\)/)
    expect(message).not.toContain('pages')
    expect(more).toEqual([])
  })

  it('counts hooks that plugins add', async () => {
    const plugin = (config: Config): Config => ({
      ...config,
      collections: (config.collections ?? []).map((c) => ({
        ...c,
        hooks: { ...c.hooks, afterChange: [hook] },
      })),
    })
    const [message] = await check({
      collections: [{ slug: 'posts', fields: [title] }],
      plugins: [plugin],
    })
    expect(message).toContain('after hooks (posts)')
  })

  it('names webhooks and httpCache.purge', async () => {
    const [message] = await check({
      webhooks: [{ url: 'https://example.com/hook' }],
      httpCache: { purge: () => {} },
    })
    expect(message).toContain('webhooks, httpCache.purge')
  })

  it.each([true, false])('ends with `outbox: %s`', async (outbox) => {
    expect(await check({ outbox, webhooks: [{ url: 'https://example.com/hook' }] })).toEqual([])
  })
})

describe('EASY_CMS_DEP009: the old webhook signature', () => {
  const check = async (webhooks: Config['webhooks']) => {
    warnLegacySignature(await resolveConfig(baseConfig(webhooks ? { webhooks } : {})))
    return warned()
  }

  it('names the hosts of signed webhooks, never the rest of their URL', async () => {
    const [message, ...more] = await check([
      { url: 'https://user:pass@a.example.com/hook/t0ken?key=k3y', secret: 's3cret' },
      { url: 'https://a.example.com/other', secret: 's3cret' },
      { url: 'http://b.example.com:8080/hook', secret: 's3cret' },
      { url: 'https://unsigned.example.com/hook' },
      { url: 'https://done.example.com/hook', secret: 's3cret', legacySignature: false },
    ])
    expect(message).toMatch(
      /^EASY_CMS_DEP009 Webhooks to a\.example\.com, b\.example\.com:8080 still/,
    )
    expect(message).toContain('`legacySignature: false`')
    expect(message).not.toMatch(/t0ken|k3y|pass|s3cret|unsigned|done/)
    expect(more).toEqual([])
  })

  it('says nothing without a signed webhook, or once each stopped sending it', async () => {
    expect(await check(undefined)).toEqual([])
    expect(await check([{ url: 'https://example.com/hook' }])).toEqual([])
    expect(
      await check([{ url: 'https://example.com/hook', secret: 's', legacySignature: false }]),
    ).toEqual([])
  })

  it('takes only `false`: 2.0 has no way to keep the old signature', async () => {
    await expect(
      check([{ url: 'https://example.com/hook', secret: 's', legacySignature: true as never }]),
    ).rejects.toThrow(/webhooks\[0\]\.legacySignature.*can only be false/)
  })
})

describe('EASY_CMS_DEP008: Node.js 24.11', () => {
  it.each(['22.12.0', '22.24.0', '23.11.1', '24.0.0', '24.10.0'])('warns on %s', (version) => {
    warnOldNode(version)
    warnOldNode(version)
    expect(warned()).toEqual([expect.stringMatching(/^EASY_CMS_DEP008 .*24\.11/)])
    expect(warned()[0]).toContain(version)
  })

  it.each(['24.11.0', '24.24.0', '25.0.0', '26.13.0'])('says nothing on %s', (version) => {
    warnOldNode(version)
    expect(warned()).toEqual([])
  })

  it('leaves other runtimes alone, whatever Node.js they say they are', () => {
    vi.stubGlobal('process', { ...process, versions: { node: '22.6.0', bun: '1.3.0' } })
    warnOldNode()
    vi.stubGlobal('process', { ...process, versions: { node: '22.6.0', deno: '2.5.0' } })
    warnOldNode()
    vi.stubGlobal('process', { ...process, versions: { node: '22.6.0' } })
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' })
    warnOldNode()
    vi.stubGlobal('process', undefined)
    vi.stubGlobal('navigator', undefined)
    warnOldNode()
    vi.unstubAllGlobals()
    expect(warned()).toEqual([])
  })
})
