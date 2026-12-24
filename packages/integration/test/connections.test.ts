import {
  type AuthUser,
  createRestHandler,
  defineConfig,
  type IntegrationConfig,
} from '@easy-cms/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { db, open, SECRET, tempProject } from './helpers.js'

/** Addresses typed in Integrations, and proxies nobody declared (#170). */

const server: IntegrationConfig = {
  id: 'server',
  label: 'Server',
  category: 'ai',
  kind: 'fields',
  fields: [
    { name: 'url', type: 'url', required: true },
    { name: 'model', lookup: () => [{ value: 'm', label: 'M' }] },
  ],
}

const closing: { destroy(): Promise<void> }[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  for (const cms of closing.splice(0)) await cms.destroy()
})

async function start(integrationHosts?: readonly string[]) {
  const cms = await open(
    defineConfig({
      secret: SECRET,
      db: db(),
      integrations: [server],
      ...(integrationHosts ? { integrationHosts } : {}),
      collections: [],
    }),
    tempProject(),
  )
  closing.push(cms)
  const as = (role: string) => ({ id: 1, email: `${role}@x.test`, role }) as unknown as AuthUser
  const connect = (url: string, role = 'admin') =>
    cms.integrations.connect('server', { name: url, values: { url } }, as(role))
  return { cms, connect, as }
}

const refused = {
  errors: [{ field: 'url', message: expect.stringContaining('integrationHosts') }],
}

describe('integrationHosts', () => {
  it('keeps typed addresses off the private network, except the hosts listed', async () => {
    const { cms, connect, as } = await start(['localhost'])
    await expect(connect('http://127.0.0.1:8080')).rejects.toMatchObject(refused)
    await expect(connect('http://169.254.169.254/latest')).rejects.toMatchObject(refused)
    const { id } = await connect('http://localhost:11434/v1')
    await connect('https://203.0.114.1')
    const moved = { url: 'http://10.0.0.1' }
    await expect(
      cms.integrations.update('server', id, { values: moved }, as('admin')),
    ).rejects.toMatchObject(refused)
    await expect(
      cms.integrations.lookup('server', 'model', { values: moved }, as('admin')),
    ).rejects.toMatchObject(refused)
  })

  it('without it, lets only admins use them', async () => {
    const { connect } = await start()
    await connect('http://127.0.0.1:8080')
    await expect(connect('http://127.0.0.1:9090', 'editor')).rejects.toMatchObject(refused)
    await connect('https://203.0.114.1', 'editor')
  })
})

describe('a proxy nobody declared', () => {
  const visit = async (options: { ip: string; trustProxy?: boolean; forwarded?: string }) => {
    const { cms } = await start()
    const warn = vi.spyOn(cms.logger, 'warn').mockClear()
    const handle = createRestHandler(cms, {
      getClientIp: () => options.ip,
      ...(options.trustProxy ? { trustProxy: true } : {}),
    })
    for (let i = 0; i < 2; i++)
      await handle(
        new Request('http://cms.test/api/cms/auth/me', {
          headers: options.forwarded ? { 'x-forwarded-for': options.forwarded } : {},
        }),
      )
    return warn.mock.calls.map(([m]) => m).filter((m) => m.includes('proxy'))
  }

  it('is named once, in production', async () => {
    const behind = { ip: '172.18.0.1', forwarded: '198.51.100.7' }
    expect(await visit(behind)).toEqual([])
    vi.stubEnv('NODE_ENV', 'production')
    expect(await visit(behind)).toEqual([expect.stringContaining('172.18.0.1')])
    expect(await visit({ ...behind, trustProxy: true })).toEqual([])
    expect(await visit({ ip: '172.18.0.1' })).toEqual([])
    // A client that sends the header itself isn't a proxy.
    expect(await visit({ ...behind, ip: '203.0.114.9' })).toEqual([])
  })
})
