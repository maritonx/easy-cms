import { promises as dns } from 'node:dns'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { guardedLookup, hostAllowed, isPrivateAddress } from './remote-file.js'

export { isPrivateAddress } from './remote-file.js'

/** Requests to addresses someone typed (Integrations), kept off the private network. */

const MAX_REDIRECTS = 3
/** An answer larger than this is refused: nothing an integration reads comes near it. */
const MAX_BYTES = 32 * 1024 * 1024

const bare = (host: string) => host.replace(/^\[|\]$/g, '')

const refused = (host: string) =>
  new Error(
    `${host} is a private network address: add it to \`integrationHosts\` in the config to allow it`,
  )

/**
 * Whether `host` is on the private network and not one of `allowedHosts`. A name that can't be
 * looked up is not: connecting to it fails by itself.
 */
export async function isPrivateHost(
  host: string,
  allowedHosts: readonly string[],
): Promise<boolean> {
  const name = bare(host)
  if (hostAllowed(name, allowedHosts)) return false
  if (isIP(name)) return isPrivateAddress(name)
  const found = await dns.lookup(name, { all: true }).catch(() => [])
  return found.some((a) => isPrivateAddress(a.address))
}

/**
 * `fetch`, but only to public addresses and `allowedHosts`: checked on the address connected to,
 * after DNS and at every redirect. A redirect to another origin doesn't get the request's own
 * headers, which may hold a key.
 */
export async function guardedFetch(
  input: string | URL,
  init: RequestInit = {},
  allowedHosts: readonly string[] = [],
): Promise<Response> {
  const first = new Request(input, init)
  let url = new URL(first.url)
  let method = first.method
  let headers = Object.fromEntries(first.headers)
  let body = first.body ? new Uint8Array(await first.arrayBuffer()) : undefined
  for (let redirects = 0; ; redirects++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
      throw new Error(`${url.protocol} addresses can't be used`)
    const response = await send(url, { method, headers, body, signal: init.signal, allowedHosts })
    const location = response.headers.get('location')
    const { status } = response
    if (![301, 302, 303, 307, 308].includes(status) || !location || init.redirect === 'manual')
      return response
    if (init.redirect === 'error' || redirects >= MAX_REDIRECTS)
      throw new Error(`${url.host} redirects ${init.redirect === 'error' ? '' : 'too many times'}`)
    const next = new URL(location, url)
    if (next.origin !== url.origin) {
      const { accept, 'content-type': type } = headers
      headers = { ...(accept ? { accept } : {}), ...(type ? { 'content-type': type } : {}) }
    }
    // As browsers do: only 307 and 308 send the body again.
    if (status === 303 || ((status === 301 || status === 302) && method === 'POST')) {
      method = 'GET'
      body = undefined
      const { 'content-type': _type, 'content-length': _length, ...rest } = headers
      headers = rest
    }
    url = next
  }
}

async function send(
  url: URL,
  options: {
    method: string
    headers: Record<string, string>
    body: Uint8Array | undefined
    signal: AbortSignal | null | undefined
    allowedHosts: readonly string[]
  },
): Promise<Response> {
  const { method, headers, body, signal, allowedHosts } = options
  const host = bare(url.hostname)
  const allowed = hostAllowed(host, allowedHosts)
  // IP literals skip DNS: check them here.
  if (!allowed && isIP(host) && isPrivateAddress(host)) throw refused(host)
  try {
    const answer = await new Promise<IncomingMessage>((resolve, reject) => {
      const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
        method,
        headers: {
          'user-agent': 'EasyCMS',
          ...headers,
          ...(body ? { 'content-length': String(body.byteLength) } : {}),
        },
        lookup: guardedLookup(allowed),
        ...(signal ? { signal } : {}),
      })
      request.on('response', resolve)
      request.on('error', reject)
      request.end(body)
    })
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of answer as AsyncIterable<Buffer>) {
      size += chunk.byteLength
      if (size > MAX_BYTES) {
        answer.destroy()
        throw new Error(`${url.host} answered with more than 32 MB`)
      }
      chunks.push(chunk)
    }
    const status = answer.statusCode ?? 502
    const received = new Headers()
    for (const [name, value] of Object.entries(answer.headers))
      for (const item of Array.isArray(value) ? value : [value])
        if (item !== undefined) received.append(name, item)
    return new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), {
      status,
      headers: received,
    })
  } catch (error) {
    // As `fetch` does: the signal's own reason (a TimeoutError).
    if (signal?.aborted) throw signal.reason
    if ((error as NodeJS.ErrnoException).code === 'ECMS_PRIVATE') throw refused(host)
    throw error
  }
}
