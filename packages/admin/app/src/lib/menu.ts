import type { AdminNavNode, Label } from '@easy-cms/core'
/** Collections with a place of their own in the menu and dashboard: folders are in Media. */
export const listed = (c: { slug: string }) => c.slug !== 'media-folders'

/** Collections in the menu's order; those not in the menu after, the media library last. */
export function menuOrder<T extends { slug: string }>(
  list: readonly T[],
  nav: readonly AdminNavNode[] = [],
): T[] {
  // Collections in the menu's order (`admin.order` and groups), the media library last.
  const order: string[] = []
  const walk = (nodes: readonly AdminNavNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'group') walk(node.items)
      else if (node.kind === 'collection') order.push(node.slug)
    }
  }
  walk(nav)
  const rank = (item: T, index: number) => {
    const listed = order.indexOf(item.slug)
    if (listed !== -1) return listed
    return order.length + (item.slug === 'media' ? list.length : 0) + index
  }
  return list
    .map((item, index) => ({ item, key: rank(item, index) }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item)
}

/** A heading of the dashboard's tiles: a group of the menu, and its collections in it. */
export interface TileSection<T> {
  id: string
  /** The group's label (`admin.nav`), or none when nothing is grouped. */
  label: Label | null
  tiles: T[]
}

/**
 * The dashboard's tiles under the menu's own top-level groups (ADR-0078): a CRM's "Sales" and
 * "Customers", not one "Content" for everything. Tiles keep their order; one in no group (the
 * media library, say) goes with the tiles before it.
 */
export function tileSections<T extends { slug: string }>(
  tiles: readonly T[],
  nav: readonly AdminNavNode[] = [],
): TileSection<T>[] {
  const groupOf = new Map<string, { id: string; label: Label }>()
  for (const node of nav) {
    if (node.kind !== 'group') continue
    const walk = (nodes: readonly AdminNavNode[]) => {
      for (const child of nodes) {
        if (child.kind === 'group') walk(child.items)
        else if (child.kind === 'collection') groupOf.set(child.slug, node)
      }
    }
    walk(node.items)
  }
  const sections: TileSection<T>[] = []
  for (const tile of tiles) {
    const group = groupOf.get(tile.slug)
    const last = sections.at(-1)
    if (!group && last) last.tiles.push(tile)
    else if (group && last?.id === group.id) last.tiles.push(tile)
    else sections.push({ id: group?.id ?? '', label: group?.label ?? null, tiles: [tile] })
  }
  return sections
}
