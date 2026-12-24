import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ResolvedConfig } from '../src/config.js'
import type { Logger } from '../src/logger.js'
import { hostOf, Outgoing } from '../src/outgoing.js'
import { guardedFetch, isPrivateHost } from '../src/runtime/node/outgoing.js'

/** Echoes the request; `/to?<url>` redirects there with `/to-<status>?<url>`. */
let server: Server
let other: Server
let base: string
let otherBase: string
const listen = (s: Server) =>
  new Promise<string>((done) =>
    s.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)),
  )
const echo = () =>
  createServer(async (req, res) => {
    const redirect = /^\/to-(\d+)\?(.+)$/.exec(req.url ?? '')
    if (redirect) {
      res.writeHead(Number(redirect[1]), { location: decodeURIComponent(String(redirect[2])) })
      return res.end()
    }
    if (req.url === '/slow') return
    if (req.url === '/empty') return res.writeHead(204).end()
    let body = ''
    for await (const chunk of req) body += chunk
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body }))
  })
beforeAll(async () => {
  server = echo()
  other = echo()
  base = await listen(server)
  otherBase = await listen(other)
})
afterAll(() => {
  for (const s of [server, other]) {
    s.closeAllConnections()
    s.close()
  }
})
afterEach(() => vi.unstubAllEnvs())

const local = ['127.0.0.1']
const to = (status: number, url: string) => `${base}/to-${status}?${encodeURIComponent(url)}`

describe('guardedFetch', () => {
  it('sends and answers as fetch does', async () => {
    const response = await guardedFetch(
      `${base}/hook`,
      { method: 'POST', headers: { 'x-key': 'k' }, body: JSON.stringify({ ข้อความ: 1 }) },
      local,
    )
    expect(response.ok).toBe(true)
    expect(await response.json()).toMatchObject({
      method: 'POST',
      url: '/hook',
      headers: { 'x-key': 'k' },
      body: '{"ข้อความ":1}',
    })
    const form = new URLSearchParams({ a: '1' })
    const sent = await guardedFetch(`${base}/form`, { method: 'POST', body: form }, local)
    expect(await sent.json()).toMatchObject({
      headers: { 'content-type': expect.stringContaining('x-www-form-urlencoded') },
      body: 'a=1',
    })
    expect((await guardedFetch(`${base}/empty`, {}, local)).status).toBe(204)
  })

  it('refuses private addresses, by number or by name, and says what to set', async () => {
    await expect(guardedFetch(base)).rejects.toThrow('integrationHosts')
    await expect(guardedFetch(base.replace('127.0.0.1', 'localhost'))).rejects.toThrow(
      'integrationHosts',
    )
    await expect(guardedFetch('http://[::ffff:127.0.0.1]/')).rejects.toThrow('integrationHosts')
    await expect(guardedFetch('http://169.254.169.254/')).rejects.toThrow('integrationHosts')
    await expect(guardedFetch('file:///etc/passwd')).rejects.toThrow("can't be used")
  })

  it('checks each redirect, and keeps headers from another origin', async () => {
    await expect(guardedFetch(to(302, 'http://10.0.0.1/'), {}, local)).rejects.toThrow('10.0.0.1')
    const init = {
      method: 'POST',
      headers: { authorization: 'Bearer secret', 'content-type': 'text/plain' },
      body: 'hi',
    }
    const same = await (await guardedFetch(to(307, `${base}/next`), init, local)).json()
    expect(same).toMatchObject({ method: 'POST', body: 'hi', headers: init.headers })
    const moved = await (await guardedFetch(to(307, `${otherBase}/next`), init, local)).json()
    expect(moved).toMatchObject({ method: 'POST', body: 'hi' })
    expect(moved.headers.authorization).toBeUndefined()
    const got = await (await guardedFetch(to(302, `${base}/next`), init, local)).json()
    expect(got).toMatchObject({ method: 'GET', body: '' })
    const manual = await guardedFetch(to(302, base), { redirect: 'manual' }, local)
    expect(manual.status).toBe(302)
    // Four redirects, each to the next.
    let hop = `${base}/end`
    for (let i = 0; i < 4; i++) hop = to(302, hop)
    await expect(guardedFetch(hop, {}, local)).rejects.toThrow('too many times')
  })

  it('stops with the signal, giving its reason', async () => {
    await expect(
      guardedFetch(`${base}/slow`, { signal: AbortSignal.timeout(50) }, local),
    ).rejects.toMatchObject({ name: 'TimeoutError' })
  })
})

describe('Outgoing', () => {
  const outgoing = (integrationHosts?: readonly string[]) => {
    const warn = vi.fn()
    return {
      warn,
      it: new Outgoing(
        { integrationHosts } as unknown as ResolvedConfig,
        { warn } as unknown as Logger,
      ),
    }
  }

  it('with integrationHosts, reaches only the private hosts listed', async () => {
    await expect(outgoing([]).it.fetch(base)).rejects.toThrow('integrationHosts')
    expect((await outgoing(local).it.fetch(base)).status).toBe(200)
    expect(await outgoing([]).it.allows('localhost')).toBe(false)
    expect(await outgoing(['localhost']).it.allows('localhost')).toBe(true)
  })

  it('without it, works, with one warning per host in production', async () => {
    const { it: out, warn } = outgoing()
    expect((await out.fetch(base)).status).toBe(200)
    expect(warn).not.toHaveBeenCalled()
    vi.stubEnv('NODE_ENV', 'production')
    await out.fetch(base)
    await out.fetch(base)
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1))
    expect(warn.mock.calls[0]?.[0]).toContain("integrationHosts: ['127.0.0.1']")
    expect(await out.allows('127.0.0.1')).toBe(true)
    expect(await out.allows('127.0.0.1', true)).toBe(false)
  })

  it('reads the host of what was typed', async () => {
    expect(hostOf('http://localhost:11434/v1')).toBe('localhost')
    expect(hostOf(' smtp.example.com ')).toBe('smtp.example.com')
    expect(await isPrivateHost('[::1]', [])).toBe(true)
    expect(await isPrivateHost('203.0.114.9', [])).toBe(false)
  })
})
