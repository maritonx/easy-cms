import { isIP } from 'node:net'

/** Hosts on this machine or a private network, where TLS is often not offered. */
function isNearby(host: string): boolean {
  const name = host.replace(/^\[|\]$/g, '').toLowerCase()
  if (isIP(name) === 4)
    return /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(
      name,
    )
  if (isIP(name) === 6) return name === '::1' || /^f[cde]/.test(name)
  return !name.includes('.') || /\.(internal|local|localhost|svc|lan)$/.test(name)
}

/**
 * What is missing between here and the database, if anything: no TLS, or TLS that takes any
 * certificate, as postgres.js does for `require`, `prefer` and `allow`. Nothing for a database on
 * a private network, or when TLS is turned off on purpose.
 */
export function tlsProblem(url: string, ssl?: unknown): string | undefined {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return undefined
  }
  const { hostname, searchParams } = parsed
  if (!hostname || isNearby(decodeURIComponent(hostname))) return undefined
  const mode =
    ssl ??
    (searchParams.get('sslrootcert') === 'system' ? 'verify-full' : null) ??
    searchParams.get('sslmode') ??
    searchParams.get('ssl') ??
    process.env.PGSSL
  if (mode === undefined || mode === '')
    return `The connection to the database at ${hostname} is not encrypted. Add ?sslmode=verify-full to its URL.`
  if (
    mode === 'require' ||
    mode === 'prefer' ||
    mode === 'allow' ||
    (typeof mode === 'object' &&
      (mode as { rejectUnauthorized?: unknown }).rejectUnauthorized === false)
  )
    return `The connection to the database at ${hostname} doesn't check the server's certificate, so another server could pose as it. Use sslmode=verify-full in its URL, or the ssl option with your provider's CA certificate.`
  return undefined
}
