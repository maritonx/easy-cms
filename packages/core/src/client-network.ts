/**
 * The network a client's address is counted under. An IPv6 client has a whole /64 (at least) to
 * take addresses from, so its first 64 bits count as one client; IPv4 addresses count each, also
 * when written as IPv6 (`::ffff:203.0.113.7`).
 */
export function clientNetwork(ip: string): string {
  const address = ip.trim().toLowerCase().split('%')[0] as string
  if (!address.includes(':')) return address
  const [head = '', rest] = address.split('::')
  const left = head ? head.split(':') : []
  const right = rest ? rest.split(':') : []
  // A dotted tail takes two groups; it is past the first 64 bits either way.
  const tail = right.at(-1)?.includes('.') ? right.length + 1 : right.length
  const groups =
    rest === undefined
      ? left
      : [...left, ...Array(Math.max(0, 8 - left.length - tail)).fill('0'), ...right]
  const v4 = mappedV4(groups)
  if (v4) return v4
  if (!groups.slice(0, 4).every((g) => /^[0-9a-f]{1,4}$/.test(g)) || groups.length < 4)
    return address
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}

/** The IPv4 address in an IPv6 one's groups (`::ffff:203.0.113.7`, `::ffff:cb00:7107`). */
function mappedV4(groups: readonly string[]): string | undefined {
  const last = groups.at(-1) ?? ''
  const dotted = last.includes('.')
  if (groups.length !== (dotted ? 7 : 8) || groups[5] !== 'ffff') return
  if (!groups.slice(0, 5).every((g) => /^0{1,4}$/.test(g))) return
  if (dotted) return last
  const bytes = groups.slice(6).flatMap((g) => {
    const n = Number.parseInt(g, 16)
    return [n >> 8, n & 255]
  })
  return bytes.some(Number.isNaN) ? undefined : bytes.join('.')
}
