import { hash } from '../runtime/crypto.js'

/** Have I Been Pwned's list of leaked passwords, asked by the first five characters of a hash. */
export const PWNED_PASSWORDS = 'https://api.pwnedpasswords.com/range/'
const TIMEOUT_MS = 3000

/**
 * Whether a password is in the list of leaked ones. The password never leaves the server: only the
 * first 5 of its SHA-1's 40 characters do, which hundreds of others share, and the answer is
 * padded so its size says nothing. Throws when the service can't be asked.
 */
export async function isBreached(password: string, url = PWNED_PASSWORDS): Promise<boolean> {
  const digest = hash('sha1', password, 'hex').toUpperCase()
  const response = await fetch(`${url.replace(/\/?$/, '/')}${digest.slice(0, 5)}`, {
    headers: { 'add-padding': 'true' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const rest = digest.slice(5)
  // `<35 characters>:<times seen>` a line; padding is lines seen 0 times.
  return (await response.text()).split('\n').some((line) => {
    const [suffix, seen] = line.trim().split(':')
    return suffix === rest && Number(seen) > 0
  })
}
