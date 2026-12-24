import type { ResolvedConfig } from './config.js'
import type { Logger } from './logger.js'
import { guardedFetch, isPrivateHost } from './runtime/node/outgoing.js'

/**
 * Calls to addresses typed in Integrations (an AI server, a webhook, an identity provider).
 * Whoever may open that page could otherwise have the server call services that only it can reach.
 * With `integrationHosts` set, private addresses are refused except the ones listed. Without it
 * they work, with a warning in production, but only admins may enter them.
 */
export class Outgoing {
  private readonly seen = new Set<string>()

  constructor(
    private readonly config: ResolvedConfig,
    private readonly logger: Logger,
  ) {}

  /** `fetch` for an address someone typed. */
  readonly fetch = async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    // Workers can't look up addresses, and can't reach a private network either.
    if (globalThis.navigator?.userAgent === 'Cloudflare-Workers') return fetch(input, init)
    const hosts = this.config.integrationHosts
    if (hosts) return guardedFetch(input, init, hosts)
    void this.warn(new URL(input).hostname)
    return fetch(input, init)
  }

  /** Whether the address may be used; `strict` also when `integrationHosts` isn't set. */
  async allows(host: string, strict = false): Promise<boolean> {
    const hosts = this.config.integrationHosts
    return hosts || strict ? !(await isPrivateHost(host, hosts ?? [])) : true
  }

  private async warn(host: string) {
    if (process.env.NODE_ENV !== 'production' || this.seen.has(host)) return
    this.seen.add(host)
    if (await isPrivateHost(host, []))
      this.logger.warn(
        `Integrations: ${host} is on the private network. Set integrationHosts: ['${host}'] in the config, so that no other private address can be used.`,
      )
  }
}

/** The host of a typed address: a URL's, or a host name as it is. */
export function hostOf(address: string): string {
  try {
    if (address.includes('://')) return new URL(address).hostname
  } catch {
    // As typed.
  }
  return address.trim()
}
