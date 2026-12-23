import {
  type FragmentDefinitionNode,
  GraphQLError,
  Kind,
  type SelectionSetNode,
  type ValidationRule,
} from 'graphql'

export const DEFAULT_DEPTH = 7
/** The longest query read, in tokens (names, braces…): far more than codegen's introspection. */
export const MAX_TOKENS = 10_000

/** How many levels of fields a selection goes down; introspection (`__schema`…) is not counted. */
function depthOf(
  selections: SelectionSetNode,
  fragments: ReadonlyMap<string, FragmentDefinitionNode>,
  known: Map<string, number>,
): number {
  let deepest = 0
  for (const selection of selections.selections) {
    if (selection.kind === Kind.FIELD) {
      if (selection.name.value.startsWith('__')) continue
      const below = selection.selectionSet ? depthOf(selection.selectionSet, fragments, known) : 0
      deepest = Math.max(deepest, 1 + below)
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      deepest = Math.max(deepest, depthOf(selection.selectionSet, fragments, known))
    } else {
      const name = selection.name.value
      const fragment = fragments.get(name)
      if (!fragment) continue
      // Each fragment is measured once: they may spread each other many times over. One that
      // spreads itself counts as 0 there; the standard rules report it.
      let depth = known.get(name)
      if (depth === undefined) {
        known.set(name, 0)
        depth = depthOf(fragment.selectionSet, fragments, known)
        known.set(name, depth)
      }
      deepest = Math.max(deepest, depth)
    }
  }
  return deepest
}

/** Refuses operations that go more than `max` levels of fields deep. */
export function depthLimit(max: number): ValidationRule {
  return (context) => {
    const fragments = new Map(
      context
        .getDocument()
        .definitions.filter((d): d is FragmentDefinitionNode => d.kind === Kind.FRAGMENT_DEFINITION)
        .map((d) => [d.name.value, d]),
    )
    const known = new Map<string, number>()
    return {
      OperationDefinition(node) {
        const depth = depthOf(node.selectionSet, fragments, known)
        if (depth > max)
          context.reportError(
            new GraphQLError(`This query is ${depth} levels deep; at most ${max} (limits.depth)`, {
              nodes: node,
              extensions: { code: 'QUERY_TOO_DEEP' },
            }),
          )
      },
    }
  }
}
