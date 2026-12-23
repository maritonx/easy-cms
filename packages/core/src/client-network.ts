/**
 * The network a client's address is counted under. An IPv6 client has a whole /64 (at least) to
 * take addresses from, so its first 64 bits count as one client; IPv4 addresses count each, also
 * when written as IPv6 (`::ffff:203.0.113.7`).
 */
export function clientNetwork(ip: string): string {
  const address = ip.trim().toLowerCase().split('%')[0] as string
  if (!address.includes(':')) return address
  const mapped = /^(?:0*:)*:?(?:0+:)*ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address)
  if (mapped?.[1]) return mapped[1]
  const [head = '', rest] = address.split('::')
  const left = head ? head.split(':') : []
  const right = rest ? rest.split(':') : []
  // A dotted tail takes two groups; it is past the first 64 bits either way.
  const tail = right.at(-1)?.includes('.') ? right.length + 1 : right.length
  const groups =
    rest === undefined
      ? left
      : [...left, ...Array(Math.max(0, 8 - left.length - tail)).fill('0'), ...right]
  if (!groups.slice(0, 4).every((g) => /^[0-9a-f]{1,4}$/.test(g)) || groups.length < 4)
    return address
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}
