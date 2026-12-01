import type { StateGraph } from '@easy-cms/core'

/**
 * What a transition is to a document now (ADR-0076), for the edit page's diagram: one it may make
 * (`open`), one from its state it can't make yet (`blocked`: a guard or `requires`), or neither.
 */
export function moveKind(
  transition: string,
  from: string,
  state: string,
  available: readonly string[],
  blocked: Readonly<Record<string, string>>,
): 'open' | 'blocked' | 'other' {
  if (from !== state) return 'other'
  if (blocked[transition]) return 'blocked'
  return available.includes(transition) ? 'open' : 'other'
}

/** Where a document can go from its state: the transitions it may make, ready or not. */
export function movesFrom(
  graph: StateGraph,
  state: string,
  available: readonly string[],
  blocked: Readonly<Record<string, string>>,
): { name: string; label: string; to: string; reason?: string }[] {
  return graph.transitions
    .filter(
      (t) =>
        t.from.includes(state) && moveKind(t.name, state, state, available, blocked) !== 'other',
    )
    .map((t) => ({
      name: t.name,
      label: t.label,
      to: t.to,
      ...(blocked[t.name] ? { reason: blocked[t.name] as string } : {}),
    }))
}
