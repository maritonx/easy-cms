import type { AdminCollection, AdminDashboardItem, AdminField, AdminStatus } from '@easy-cms/core'
import { type Component, defineComponent, type Slot, shallowRef } from 'vue'
import { titleOf } from './fields'
import { formatDate, label, type MessageKey } from './i18n'

/**
 * The dashboard drawn from the config (ADR-0078): items in their order, stats side by side in a
 * row of tiles, cards (lists, built-in panels, components) two to a row unless `full`.
 */
export type DashboardBlock =
  | { kind: 'panel'; panel: 'attention' | 'collections' }
  | { kind: 'stats'; items: Extract<AdminDashboardItem, { kind: 'stat' }>[] }
  | { kind: 'cards'; items: { item: AdminDashboardItem; full: boolean }[] }

const isWide = (item: AdminDashboardItem) =>
  (item.kind === 'list' || item.kind === 'component') && item.width === 'full'

/** The blocks of a list of items; `skip` leaves out panels with nothing to show. */
export function dashboardBlocks(
  items: readonly AdminDashboardItem[],
  skip: (item: AdminDashboardItem) => boolean = () => false,
): DashboardBlock[] {
  const blocks: DashboardBlock[] = []
  for (const item of items) {
    if (skip(item)) continue
    const last = blocks.at(-1)
    if (item.kind === 'panel' && (item.panel === 'attention' || item.panel === 'collections'))
      blocks.push({ kind: 'panel', panel: item.panel })
    else if (item.kind === 'stat') {
      if (last?.kind === 'stats') last.items.push(item)
      else blocks.push({ kind: 'stats', items: [item] })
    } else if (last?.kind === 'cards') last.items.push({ item, full: isWide(item) })
    else blocks.push({ kind: 'cards', items: [{ item, full: isWide(item) }] })
  }
  return blocks
}

/** A stat's number as people read it: grouped digits, a sum or average rounded. */
export function statText(value: number | null, locale: string): string {
  if (value === null) return '–'
  return new Intl.NumberFormat(locale === 'th' ? 'th-TH' : 'en-US', {
    maximumFractionDigits: Number.isInteger(value) ? 0 : 1,
  }).format(value)
}

/**
 * What the System card says about `telemetry`: `warn` when a signal it turns on goes to no
 * OpenTelemetry SDK, as `@opentelemetry/api` then hands out no-ops. `null` while it's off.
 */
export function telemetryText(
  system: Pick<AdminStatus['system'], 'telemetry' | 'telemetrySdk'>,
): { key: MessageKey; warn: boolean } | null {
  if (system.telemetry !== true) return null
  // Older servers don't say.
  const sdk = system.telemetrySdk
  if (!sdk) return { key: 'status.telemetryOn', warn: false }
  const sent = Object.values(sdk)
  if (sent.length > 0 && !sent.includes(true)) return { key: 'status.telemetryNoSdk', warn: true }
  if (sdk.traces === false) return { key: 'status.telemetryNoTraces', warn: true }
  if (sdk.metrics === false) return { key: 'status.telemetryNoMetrics', warn: true }
  return { key: 'status.telemetryOn', warn: false }
}

/** A listed document's field, as text: dates, options, related documents by title. */
export function fieldText(
  field: AdminField | undefined,
  value: unknown,
  find: (slug: string) => AdminCollection | undefined,
): string {
  if (value === null || value === undefined || value === '') return ''
  if (Array.isArray(value)) return value.map((v) => fieldText(field, v, find)).join(', ')
  if (field?.type === 'date') return formatDate(value)
  if (field?.type === 'select') {
    const option = field.options?.find((o) => o.value === value)
    return option ? label(option.label, String(value)) : String(value)
  }
  if (field?.type === 'boolean') return value ? '✓' : ''
  if (typeof value === 'object') {
    const doc = value as Record<string, unknown>
    // A related document (depth 1), from one collection or several (`{ relationTo, value }`).
    if ('relationTo' in doc && doc.value && typeof doc.value === 'object')
      return titleOf(find(String(doc.relationTo)), doc.value as Record<string, unknown>)
    const to = typeof field?.to === 'string' ? field.to : undefined
    return titleOf(to ? find(to) : undefined, doc)
  }
  if (typeof value === 'number') return value.toLocaleString()
  return String(value)
}

/**
 * Markup written once and drawn in several places, with the page's own scoped styles (as
 * VueUse's `createReusableTemplate`): `<Define v-slot="props">…</Define>`, then `<Reuse … />`.
 */
export function createReusableTemplate(): { Define: Component; Reuse: Component } {
  const render = shallowRef<Slot | undefined>()
  const Define = defineComponent({
    setup(_, { slots }) {
      return () => {
        render.value = slots.default
        return null
      }
    },
  })
  const Reuse = defineComponent({
    inheritAttrs: false,
    setup(_, { attrs }) {
      return () => render.value?.(attrs)
    },
  })
  return { Define, Reuse }
}
