import { createElement } from 'react'

export interface EasyAnalyticsProps {
  /** Where the Easy CMS API is mounted. Default `/api/cms`. */
  readonly api?: string
}

/**
 * The script of `@easy-cms/plugin-analytics` (ADR-0073): Google Tag Manager, the consent banner
 * and `dataLayer` events, from the settings in the admin. Put it once in the root layout:
 *
 * ```tsx
 * import { EasyAnalytics } from '@easy-cms/next/analytics'
 *
 * export default function RootLayout({ children }) {
 *   return <html lang="en"><body>{children}<EasyAnalytics /></body></html>
 * }
 * ```
 */
export function EasyAnalytics({ api = '/api/cms' }: EasyAnalyticsProps = {}) {
  let base = api
  while (base.endsWith('/')) base = base.slice(0, -1)
  return createElement('script', { src: `${base}/analytics.js`, async: true })
}

export interface EasyViewProps {
  /** The collection, e.g. `posts`: one of `views.collections` of `@easy-cms/plugin-analytics`. */
  readonly collection: string
  /** The document's ID. */
  readonly id: string | number
  /** The locale the page shows it in, with `localization`; views are kept per locale too. */
  readonly locale?: string
}

/**
 * Counts a view of a document (ADR-0079): put it on the document's page, with `<EasyAnalytics />`
 * in the root layout. It renders an empty, hidden element that the script reads, so it works in
 * server components and counts again when a client-side navigation shows another document.
 *
 * ```tsx
 * import { EasyView } from '@easy-cms/next/analytics'
 *
 * <EasyView collection="posts" id={post.id} />
 * ```
 */
export function EasyView({ collection, id, locale }: EasyViewProps) {
  return createElement('span', {
    hidden: true,
    'data-easy-view': `${collection}:${id}`,
    ...(locale ? { 'data-easy-view-locale': locale } : {}),
  })
}
