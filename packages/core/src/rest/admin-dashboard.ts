// The admin's dashboard from the config (ADR-0078, #527): which panels and widgets a user sees,
// and the numbers and documents of the stat and list widgets, computed with their read access.
import type { AuthUser, RequestContext, Where } from '../access.js'
import type {
  AdminViewAccess,
  CollectionConfig,
  DashboardItem,
  DashboardList,
  DashboardPanelName,
  DashboardStat,
  DashboardWidget,
} from '../config.js'
import type { AdminComponent, Label } from '../fields.js'
import type { EasyCMS } from '../local-api.js'
import type { AdminComponentRef } from './admin-schema.js'

export const DASHBOARD_PANELS: readonly DashboardPanelName[] = [
  'attention',
  'collections',
  'drafts',
  'recent',
  'scheduled',
  'system',
]

/** A dashboard entry as the admin draws it. */
export type AdminDashboardItem =
  | { kind: 'panel'; panel: DashboardPanelName }
  | { kind: 'component'; component: AdminComponentRef; width: 'half' | 'full' }
  | {
      kind: 'stat'
      id: string
      label: Label
      collection: string
      href: string
      sum?: string
      avg?: string
    }
  | {
      kind: 'list'
      id: string
      label: Label
      collection: string
      href: string
      fields: string[]
      width: 'half' | 'full'
    }

/** The dashboard of one user. `layout`: the items are the whole page, in order. */
export interface AdminDashboard {
  items: AdminDashboardItem[]
  layout: boolean
}

/** A widget's numbers or documents (`GET <api>/admin/ui/dashboard`), or why there are none. */
export type AdminWidgetData =
  | { value: number | null }
  | { docs: Record<string, unknown>[]; total: number }
  | { error: string }

const isPanel = (item: DashboardItem): item is DashboardPanelName | { panel: DashboardPanelName } =>
  typeof item === 'string' || 'panel' in item
const panelOf = (item: DashboardPanelName | { panel: DashboardPanelName }) =>
  typeof item === 'string' ? item : item.panel

/** Its id: as given, else `<type>-<place>`. */
export const widgetId = (item: DashboardStat | DashboardList, index: number) =>
  item.id ?? `${item.type}-${index}`

async function allowed(
  item: { roles?: readonly string[]; access?: AdminViewAccess },
  user: AuthUser,
): Promise<boolean> {
  if (item.roles && !item.roles.includes(user.role)) return false
  if (!item.access) return true
  try {
    return (await item.access({ user })) === true
  } catch {
    return false
  }
}

/**
 * The list's link for a widget: the collection's list, filtered by the widget's `where` when the
 * list's filters can say it (fields and their operators, no `and`/`or`).
 */
export function widgetHref(item: DashboardStat | DashboardList): string {
  if (item.href) return item.href
  const base = `/collections/${item.collection}`
  const where = item.where
  if (!where || 'and' in where || 'or' in where) return base
  const query: string[] = []
  let i = 0
  for (const [field, ops] of Object.entries(where)) {
    if (!ops || typeof ops !== 'object' || Array.isArray(ops)) return base
    for (const [op, value] of Object.entries(ops)) {
      const text = Array.isArray(value) ? value.map(String).join(',') : String(value)
      query.push(`where[and][${i}][${field}][${op}]=${encodeURIComponent(text)}`)
    }
    i++
  }
  return query.length ? `${base}?${query.join('&')}` : base
}

/** The dashboard this user sees. */
export async function adminDashboard(
  cms: EasyCMS,
  user: AuthUser,
  componentRef: (component: AdminComponent) => AdminComponentRef,
): Promise<AdminDashboard> {
  const config = cms.config.admin.dashboard
  const layout = config.some(isPanel)
  const items: AdminDashboardItem[] = []
  for (const [index, item] of config.entries()) {
    if (isPanel(item)) {
      if (typeof item === 'object' && !(await allowed(item, user))) continue
      items.push({ kind: 'panel', panel: panelOf(item) })
    } else if ('component' in item) {
      const widget = item as DashboardWidget
      const tag = typeof widget.component === 'string' ? widget.component : widget.component.tag
      if (!(await allowed(widget, user))) continue
      if (!(await cms.roles.canView(user, `widget:${widget.id ?? tag}`))) continue
      items.push({
        kind: 'component',
        component: componentRef(widget.component),
        width: widget.width ?? 'half',
      })
    } else {
      if (!(await allowed(item, user))) continue
      const common = {
        id: widgetId(item, index),
        label: item.label,
        collection: item.collection,
        href: widgetHref(item),
      }
      if (item.type === 'stat')
        items.push({
          kind: 'stat',
          ...common,
          ...(item.sum ? { sum: item.sum } : {}),
          ...(item.avg ? { avg: item.avg } : {}),
        })
      else
        items.push({
          kind: 'list',
          ...common,
          fields: [...(item.fields ?? [])],
          width: item.width ?? 'half',
        })
    }
  }
  // What is wrong shows to admins whatever the list says (the admin shows it to them only).
  if (layout && !items.some((i) => i.kind === 'panel' && i.panel === 'attention'))
    items.unshift({ kind: 'panel', panel: 'attention' })
  return { items, layout }
}

/** The numbers and documents of the stat and list widgets this user sees, with their access. */
export async function adminDashboardData(
  cms: EasyCMS,
  user: AuthUser,
  context: RequestContext,
): Promise<Record<string, AdminWidgetData>> {
  const access = { user, context, overrideAccess: false } as const
  const out: Record<string, AdminWidgetData> = {}
  const config = cms.config.admin.dashboard
  await Promise.all(
    config.map(async (item, index) => {
      if (isPanel(item) || 'component' in item) return
      if (!(await allowed(item, user))) return
      const id = widgetId(item, index)
      const where = item.where as Where | undefined
      try {
        if (item.type === 'stat') {
          const value =
            item.sum || item.avg
              ? await cms.aggregate(item.collection as never, {
                  ...(item.sum ? { sum: item.sum } : { avg: item.avg as string }),
                  ...(where ? { where } : {}),
                  ...access,
                })
              : await cms.count(item.collection as never, {
                  ...(where ? { where } : {}),
                  ...access,
                })
          out[id] = { value }
          return
        }
        const collection = cms.config.collections.find((c) => c.slug === item.collection)
        const found = await cms.find(item.collection as never, {
          ...(where ? { where } : {}),
          sort: item.sort ?? '-updatedAt',
          limit: item.limit ?? 5,
          depth: 1,
          ...access,
        })
        out[id] = {
          docs: found.docs.map((doc) => pick(doc as Record<string, unknown>, collection, item)),
          total: found.totalDocs,
        }
      } catch (error) {
        out[id] = { error: error instanceof Error ? error.message : String(error) }
      }
    }),
  )
  return out
}

/** A listed document: its id, title and the fields the widget shows; related ones by title. */
function pick(
  doc: Record<string, unknown>,
  collection: CollectionConfig | undefined,
  item: DashboardList,
): Record<string, unknown> {
  const title = collection?.useAsTitle ?? 'title'
  const out: Record<string, unknown> = { id: doc.id, [title]: doc[title] }
  for (const name of item.fields ?? []) out[name] = doc[name]
  return out
}
