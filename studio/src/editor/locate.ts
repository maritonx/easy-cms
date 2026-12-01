/**
 * Where a state or transition of a collection's `stateMachine` is in the config's code (#515),
 * for the diagram to go to: its key in `states` or `transitions`, after the collection's `slug`
 * when the machine is written there. -1 when the code doesn't have it as a key.
 */
export function locate(
  code: string,
  collection: string,
  kind: 'state' | 'transition',
  name: string,
): number {
  const slug = new RegExp(`\\bslug\\s*:\\s*(['"\`])${escapeRegExp(collection)}\\1`).exec(code)
  const machine =
    after(code, /\bstateMachine\s*:/g, slug?.index ?? 0) ?? after(code, /\bstateMachine\s*:/g, 0)
  const section = (from: number) =>
    after(code, kind === 'state' ? /\bstates\s*:/g : /\btransitions\s*:/g, from) ?? from
  const key = new RegExp(`(?<![\\w$.'"])(['"]?)${escapeRegExp(name)}\\1\\s*:`, 'g')
  // In this collection's machine; else anywhere (a machine kept in a variable of its own).
  for (const from of machine === undefined ? [0] : [machine, 0]) {
    key.lastIndex = section(from)
    const found = key.exec(code)
    if (found) return found.index + (found[1]?.length ?? 0)
  }
  return -1
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Where the pattern is first found at or after `from`. */
function after(code: string, pattern: RegExp, from: number): number | undefined {
  pattern.lastIndex = from
  return pattern.exec(code)?.index
}
