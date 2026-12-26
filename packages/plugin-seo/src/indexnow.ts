import type { EasyCMS, TaskConfig } from '@easy-cms/core'

export interface IndexNowOptions {
  /**
   * Your IndexNow key: 8–128 letters, digits or dashes, e.g. a UUID. The site must serve it at
   * `/<key>.txt`; the standalone server does, and Nuxt or Next.js apps use `indexNowKeyFile()`.
   */
  readonly key: string
  /** Where to send changed URLs. Default `https://api.indexnow.org/indexnow` (Bing, Yandex…). */
  readonly endpoint?: string
  /** How long to gather changes before sending them together, in ms. Default 5000. */
  readonly delay?: number
  /**
   * Send again what IndexNow didn't take (unreachable, too many requests, a server error): after 1
   * and 5 minutes, half an hour, 2 and 12 hours. It is kept as a task, listed in Settings → Jobs →
   * Tasks. In a project without `tasks` or `workflows` this adds their table: create a migration.
   * Default `false`: a failure is only logged.
   */
  readonly retry?: boolean
  /** For tests: the `fetch` to send with. */
  readonly fetch?: typeof fetch
}

export const INDEXNOW_KEY = /^[A-Za-z0-9-]{8,128}$/
const DEFAULT_ENDPOINT = 'https://api.indexnow.org/indexnow'
/** IndexNow takes up to 10,000 URLs per request. */
const MAX_URLS = 10_000

interface Logger {
  warn(message: string): void
}

/**
 * Only public addresses are sent: development servers, e2e runs and staging on `localhost` or
 * a `.test` domain stay quiet.
 */
export function isPublicUrl(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  const host = parsed.hostname
  return (
    parsed.protocol === 'https:' &&
    host.includes('.') &&
    !/^(\d+\.){3}\d+$/.test(host) &&
    !/(^|\.)(localhost|local|test|example|invalid|internal)$/.test(host)
  )
}

/** The task that sends again what failed, with `retry: true`. */
export const INDEXNOW_TASK = 'seo:indexnow'
/** URLs of one task, in characters: a task's payload is at most 256 KB. */
const TASK_CHARS = 60_000

/** An answer that may be different later: too many requests, or a server in trouble. */
const isTemporary = (status: number) => status === 408 || status === 429 || status >= 500

/** Gathers changed URLs and sends them to IndexNow in batches, one request per host. */
export function createIndexNow(options: IndexNowOptions) {
  const pending = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let cms: EasyCMS | undefined
  let sending: Promise<void> = Promise.resolve()

  /** One request: why it failed when sending again later may help, else `undefined`. */
  async function post(host: string, urlList: string[], logger: Logger) {
    try {
      const response = await (options.fetch ?? fetch)(options.endpoint ?? DEFAULT_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          host,
          key: options.key,
          keyLocation: `https://${host}/${options.key}.txt`,
          urlList,
        }),
        signal: AbortSignal.timeout(10_000),
      })
      // 200 and 202 mean received.
      if (response.ok) return undefined
      const problem = `IndexNow: ${host} answered ${response.status}`
      if (isTemporary(response.status)) return problem
      logger.warn(problem)
      return undefined
    } catch (error) {
      return `IndexNow: could not send ${host}: ${(error as Error).message}`
    }
  }

  /** Sends the URLs; returns those to send again later, with why. */
  async function send(urls: readonly string[], logger: Logger) {
    const byHost = new Map<string, string[]>()
    for (const url of urls) {
      const host = new URL(url).host
      const list = byHost.get(host)
      if (list) list.push(url)
      else byHost.set(host, [url])
    }
    const failed: { urls: string[]; problem: string }[] = []
    for (const [host, list] of byHost) {
      for (let i = 0; i < list.length; i += MAX_URLS) {
        const batch = list.slice(i, i + MAX_URLS)
        const problem = await post(host, batch, logger)
        if (problem) failed.push({ urls: batch, problem })
      }
    }
    return failed
  }

  async function sendOrQueue(urls: readonly string[], cms: EasyCMS | undefined) {
    const logger = cms?.logger ?? console
    for (const { urls: batch, problem } of await send(urls, logger)) {
      if (!options.retry || !cms) {
        // Search engines crawl anyway.
        logger.warn(problem)
        continue
      }
      try {
        for (const part of parts(batch))
          await cms.jobs.enqueue(INDEXNOW_TASK, { urls: part }, { delay: '1m' })
        logger.warn(`${problem}; will retry`)
      } catch (error) {
        logger.warn(`${problem}; could not keep it to retry: ${(error as Error).message}`)
      }
    }
  }

  function flush(): Promise<void> {
    if (timer) clearTimeout(timer)
    timer = undefined
    const urls = [...pending]
    const from = cms
    pending.clear()
    if (urls.length > 0) sending = sending.then(() => sendOrQueue(urls, from))
    return sending
  }

  /** Sends again what failed: the queue waits longer after each failure, then gives up. */
  const task: TaskConfig<{ urls: string[] }> = {
    name: INDEXNOW_TASK,
    // The first attempt was the send that queued this.
    backoff: [5 * 60_000, 30 * 60_000, 2 * 3_600_000, 12 * 3_600_000],
    retries: 4,
    concurrency: 1,
    run: async ({ payload, cms }) => {
      const [failed] = await send(payload.urls, cms.logger)
      if (failed) throw new Error(failed.problem)
    },
  }

  return {
    /** Queues URLs of a page that changed for visitors; sends them after `delay`. */
    submit(urls: readonly string[], from: EasyCMS) {
      cms = from
      for (const url of urls) if (isPublicUrl(url)) pending.add(url)
      if (pending.size === 0 || timer) return
      timer = setTimeout(() => void flush(), options.delay ?? 5000)
      ;(timer as { unref?: () => void }).unref?.()
    },
    flush,
    task,
  }
}

/** URLs of one host, split so that each part fits a task. */
function parts(urls: readonly string[]): string[][] {
  const out: string[][] = []
  let size = Number.POSITIVE_INFINITY
  for (const url of urls) {
    if (size + url.length > TASK_CHARS) {
      out.push([])
      size = 0
    }
    out.at(-1)?.push(url)
    size += url.length
  }
  return out
}

export type IndexNow = ReturnType<typeof createIndexNow>

/**
 * The key file for a request's path: the key when the path is `/<key>.txt`, otherwise
 * `undefined`. Serve it as plain text from your app's root.
 */
export function indexNowKeyFile(
  cms: { readonly config: { readonly endpoints: readonly { readonly handler: unknown }[] } },
  pathname: string,
): string | undefined {
  for (const endpoint of cms.config.endpoints) {
    const key = (endpoint.handler as { [INDEXNOW_SOURCE]?: string })[INDEXNOW_SOURCE]
    if (key && pathname === `/${key}.txt`) return key
  }
  return undefined
}

/** Kept on the key file's endpoint handler, found through the config (see `SEO_SOURCE`). */
export const INDEXNOW_SOURCE = Symbol.for('easy-cms.plugin-seo.indexnow')
