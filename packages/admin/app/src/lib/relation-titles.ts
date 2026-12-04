import { reactive } from 'vue'
import { api, type Doc, type Paginated, toQuery } from './api'
import { titleOf } from './fields'
import { findCollection } from './session'

/** Titles of related documents, by `<collection>:<id>`, for filters that name them. */
export const relationTitles = reactive<Record<string, string>>({})

/**
 * Fetches the titles of these documents that aren't known yet, in one request; with `fresh`, of
 * all of them again (a list or board that loaded), forgetting those the user can no longer read.
 */
export async function loadRelationTitles(
  to: string,
  ids: readonly string[],
  { fresh = false }: { fresh?: boolean } = {},
): Promise<void> {
  const missing = fresh ? [...new Set(ids)] : ids.filter((id) => !(`${to}:${id}` in relationTitles))
  if (missing.length === 0) return
  try {
    const found = await api<Paginated<Doc>>(
      'GET',
      `/${to}${toQuery({ where: { id: { in: missing.join(',') } }, limit: missing.length, depth: 0, draft: true })}`,
    )
    const titles = new Map(
      found.docs.map((doc) => [String(doc.id), titleOf(findCollection(to), doc)]),
    )
    for (const id of missing) {
      const title = titles.get(id)
      if (title !== undefined) relationTitles[`${to}:${id}`] = title
      else if (fresh) delete relationTitles[`${to}:${id}`]
    }
  } catch {
    // Unreadable or gone: shown by id.
  }
}

/** A related document's title, or `#<id>` until (or unless) it is known. */
export function relationTitle(to: string, id: string): string {
  return relationTitles[`${to}:${id}`] ?? `#${id}`
}
