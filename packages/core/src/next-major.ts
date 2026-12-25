import type { ResolvedConfig } from './config.js'
import { warnDeprecated, warnDeprecatedFor } from './deprecation.js'

// What 2.0 changes for a running project (ADR-0088), said through 1.x: at start, except
// `EASY_CMS_DEP010` and `EASY_CMS_DEP011`, which depend on what is saved.

/** The oldest Node.js of 2.0: the first LTS release of 24. */
const NEXT_NODE = [24, 11] as const

/** What runs after saves, as the config names it: hooks per collection, webhooks, purges. */
function runsAfterSaves(config: ResolvedConfig): string[] {
  const hooks = [
    ...config.collections.filter((c) => {
      // The media library deletes its files in a hook of its own, always the first (`withMedia`).
      const builtIn = c.slug === 'media' ? 1 : 0
      const count = (c.hooks?.afterChange?.length ?? 0) + (c.hooks?.afterDelete?.length ?? 0)
      return count > builtIn
    }),
    ...config.globals.filter((g) => (g.hooks?.afterChange?.length ?? 0) > 0),
  ].map((c) => c.slug)
  return [
    ...(hooks.length > 0 ? [`after hooks (${hooks.join(', ')})`] : []),
    ...((config.webhooks?.length ?? 0) > 0 ? ['webhooks'] : []),
    ...(config.httpCache?.purge ? ['httpCache.purge'] : []),
  ]
}

/** `EASY_CMS_DEP007`: the outbox becomes the default (ADR-0053), and hooks then run later. */
export function warnOutboxDefault(config: ResolvedConfig): void {
  if (config.outbox !== undefined) return
  const runs = runsAfterSaves(config)
  if (runs.length === 0) return
  warnDeprecated(
    'EASY_CMS_DEP007',
    `\`outbox\` is not set, and 2.0 turns it on: ${runs.join(', ')} will run after the response, and may run more than once. Set \`outbox: true\` to have that now, or \`outbox: false\` to keep them as they are.`,
  )
}

/** `EASY_CMS_DEP009`: the signature of the body alone goes (ADR-0060). */
export function warnLegacySignature(config: ResolvedConfig): void {
  // Hosts only: a webhook's path often holds a token.
  const hosts = new Set(
    (config.webhooks ?? [])
      .filter((hook) => hook.secret && hook.legacySignature !== false)
      .map((hook) => new URL(hook.url).host),
  )
  if (hosts.size === 0) return
  warnDeprecated(
    'EASY_CMS_DEP009',
    `Webhooks to ${[...hosts].join(', ')} still get \`x-easy-cms-signature\`, which 2.0 stops sending. Check \`x-easy-cms-signature-v2\` in the receiver (\`verifyWebhook()\`), then set \`legacySignature: false\` on the webhook.`,
  )
}

/** `EASY_CMS_DEP010`: publishing needs the default locale's `required` values (#587). */
export function warnRequiredLocales(
  kind: 'collection' | 'global',
  slug: string,
  fields: readonly string[],
  defaultLocale: string,
): void {
  warnDeprecatedFor(
    'EASY_CMS_DEP010',
    `${kind} ${slug}`,
    `The ${kind} "${slug}" published a document whose required ${fields.join(', ')} ${fields.length === 1 ? 'is' : 'are'} empty in the default locale (${defaultLocale}), which 2.0 refuses. Set \`localization.requiredLocales\`, or \`requiredLocales\` on the ${kind}: \`'default'\` to have that now, or \`'written'\` to keep checking only the locale being saved.`,
  )
}

/** `EASY_CMS_DEP011`: an update may not leave what `access.update` allows (ADR-0089). */
export function warnCheckAfterUpdate(slug: string): void {
  warnDeprecatedFor(
    'EASY_CMS_DEP011',
    slug,
    `A change took a document of "${slug}" out of what \`access.update\` allows its user, which 2.0 refuses. Set \`access.checkAfterUpdate\` on the collection: \`true\` to refuse it now, \`false\` to keep allowing it, or a function returning what must match after a change, for a rule about the status such as "only drafts".`,
  )
}

/** The Node.js version, or `undefined` on another runtime that says it is one. */
function nodeVersion(): string | undefined {
  if (globalThis.navigator?.userAgent === 'Cloudflare-Workers') return undefined
  const versions = (globalThis as { process?: { versions?: Record<string, string | undefined> } })
    .process?.versions
  if (versions?.bun || versions?.deno) return undefined
  return versions?.node
}

/** `EASY_CMS_DEP008`: 2.0 needs Node.js 24.11. */
export function warnOldNode(version: string | undefined = nodeVersion()): void {
  if (!version) return
  const [major = 0, minor = 0] = version.split('.').map(Number)
  if (major > NEXT_NODE[0] || (major === NEXT_NODE[0] && minor >= NEXT_NODE[1])) return
  warnDeprecated(
    'EASY_CMS_DEP008',
    `Easy CMS 2.0 needs Node.js ${NEXT_NODE.join('.')} or newer; this is ${version}. 1.x keeps running on it.`,
  )
}
