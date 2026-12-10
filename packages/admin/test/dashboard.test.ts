import type { AdminCollection, AdminDashboardItem, AdminField } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import { dashboardBlocks, fieldText, statText, telemetryText } from '../app/src/lib/dashboard'

// The dashboard drawn from the config (ADR-0078, #527).

const stat = (id: string): AdminDashboardItem => ({
  kind: 'stat',
  id,
  label: id,
  collection: 'deals',
  href: '/collections/deals',
})
const list = (id: string, width: 'half' | 'full' = 'half'): AdminDashboardItem => ({
  kind: 'list',
  id,
  label: id,
  collection: 'deals',
  href: '/collections/deals',
  fields: [],
  width,
})

describe('the dashboard from the config', () => {
  it('puts stats side by side, cards two to a row, and the top panels on their own', () => {
    const blocks = dashboardBlocks([
      { kind: 'panel', panel: 'attention' },
      stat('a'),
      stat('b'),
      list('today'),
      { kind: 'panel', panel: 'recent' },
      list('wide', 'full'),
      stat('c'),
      { kind: 'panel', panel: 'collections' },
    ])
    expect(
      blocks.map((b) =>
        b.kind === 'panel'
          ? b.panel
          : b.kind === 'stats'
            ? `stats:${b.items.map((i) => i.id).join(',')}`
            : `cards:${b.items
                .map(
                  ({ item, full }) =>
                    `${item.kind === 'panel' ? item.panel : item.kind}${full ? '!' : ''}`,
                )
                .join(',')}`,
      ),
    ).toEqual(['attention', 'stats:a,b', 'cards:list,recent,list!', 'stats:c', 'collections'])
  })

  it('leaves out what has nothing to show', () => {
    const blocks = dashboardBlocks(
      [{ kind: 'panel', panel: 'drafts' }, stat('a')],
      (item) => item.kind === 'panel' && item.panel === 'drafts',
    )
    expect(blocks).toEqual([{ kind: 'stats', items: [stat('a')] }])
  })

  it('writes numbers and listed fields as people read them', () => {
    expect(statText(1234567, 'en')).toBe('1,234,567')
    expect(statText(12.345, 'en')).toBe('12.3')
    expect(statText(null, 'en')).toBe('–')
    const companies = { slug: 'companies', useAsTitle: 'name' } as AdminCollection
    const find = (slug: string) => (slug === 'companies' ? companies : undefined)
    const rel = { name: 'company', type: 'relationship', to: 'companies' } as AdminField
    expect(fieldText(rel, { id: 3, name: 'Acme' }, find)).toBe('Acme')
    const stage = {
      name: 'stage',
      type: 'select',
      options: [{ value: 'won', label: 'Won' }],
    } as AdminField
    expect(fieldText(stage, 'won', find)).toBe('Won')
    expect(fieldText(undefined, null, find)).toBe('')
  })
})

describe("the System card's telemetry", () => {
  it('warns when telemetry is on but no OpenTelemetry SDK takes it', () => {
    expect(telemetryText({ telemetry: false, telemetrySdk: null })).toBeNull()
    expect(
      telemetryText({ telemetry: true, telemetrySdk: { traces: true, metrics: true } }),
    ).toEqual({ key: 'status.telemetryOn', warn: false })
    // No SDK: @opentelemetry/api's no-ops send nothing anywhere.
    expect(
      telemetryText({ telemetry: true, telemetrySdk: { traces: false, metrics: false } }),
    ).toEqual({ key: 'status.telemetryNoSdk', warn: true })
    expect(telemetryText({ telemetry: true, telemetrySdk: { traces: false } })).toEqual({
      key: 'status.telemetryNoSdk',
      warn: true,
    })
    // An SDK for one signal only.
    expect(
      telemetryText({ telemetry: true, telemetrySdk: { traces: true, metrics: false } }),
    ).toEqual({ key: 'status.telemetryNoMetrics', warn: true })
    expect(
      telemetryText({ telemetry: true, telemetrySdk: { traces: false, metrics: true } }),
    ).toEqual({ key: 'status.telemetryNoTraces', warn: true })
    // Metrics off in the config: traces are all there is to send.
    expect(telemetryText({ telemetry: true, telemetrySdk: { traces: true } })).toEqual({
      key: 'status.telemetryOn',
      warn: false,
    })
    // Older servers don't say.
    expect(telemetryText({ telemetry: true } as never)).toEqual({
      key: 'status.telemetryOn',
      warn: false,
    })
  })
})
