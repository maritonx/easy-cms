// Time-based one-time passwords (RFC 6238) and recovery codes: the arithmetic, without storage.
import { encode, utf8 } from '../runtime/bytes.js'
import { hmac, randomBytes, safeEqual, scrypt } from '../runtime/crypto.js'

/** What every authenticator app supports: SHA-1, 6 digits, 30 seconds. */
const DIGITS = 6
const PERIOD = 30
/** Steps before and after now that count: a phone's clock is a little off, and people are slow. */
const WINDOW = 1
/** RFC 4648 base32, for the secret an app reads. */
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
/** Crockford's base32: no I, L, O or U, which people misread. */
const READABLE = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

function toBase32(bytes: Uint8Array, alphabet: string): string {
  let out = ''
  let bits = 0
  let value = 0
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += alphabet[(value >>> bits) & 31]
    }
    value &= (1 << bits) - 1
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31]
  return out
}

function fromBase32(text: string): Uint8Array {
  const out: number[] = []
  let bits = 0
  let value = 0
  for (const char of text) {
    const index = BASE32.indexOf(char)
    if (index < 0) throw new Error('Not base32')
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      bits -= 8
      out.push((value >>> bits) & 255)
    }
    value &= (1 << bits) - 1
  }
  return new Uint8Array(out)
}

/** A new secret (160 bits) in base32, as apps take it. */
export function newTotpSecret(): string {
  return toBase32(randomBytes(20), BASE32)
}

/** The `otpauth://` address behind the QR code. */
export function totpURI(secret: string, issuer: string, account: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`
  // Not URLSearchParams: some apps show its `+` for a space.
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`
}

/** The code of a 30-second step. */
export function totpCode(secret: string, step: number): string {
  const counter = new Uint8Array(8)
  new DataView(counter.buffer).setBigUint64(0, BigInt(step))
  const mac = hmac(fromBase32(secret), counter, 'hex', 'sha1')
  const offset = Number.parseInt(mac.slice(-1), 16) * 2
  const number = Number.parseInt(mac.slice(offset, offset + 8), 16) & 0x7fffffff
  return String(number % 10 ** DIGITS).padStart(DIGITS, '0')
}

/** The step a moment is in. */
export const totpStep = (at: number): number => Math.floor(at / 1000 / PERIOD)

/**
 * The step `code` belongs to, or `null` when it is wrong. Steps up to `after` don't count: a code
 * works once, and none before it work any more.
 */
export function matchTotp(
  secret: string,
  code: string,
  after: number,
  now = Date.now(),
): number | null {
  const current = totpStep(now)
  let found: number | null = null
  for (let step = current - WINDOW; step <= current + WINDOW; step++)
    if (safeEqual(totpCode(secret, step), code) && step > after && found === null) found = step
  return found
}

/** A code as typed: spaces out. Six digits are the app's; anything else a recovery code. */
export function readCode(value: unknown): { totp: string } | { recovery: string } | null {
  const text = String(value ?? '')
    .normalize('NFKC')
    .replace(/[\s-]/g, '')
  if (/^\d{6}$/.test(text)) return { totp: text }
  // Letters people read for others in the alphabet, back to what was meant.
  const code = text.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1')
  return code.length === RECOVERY_LENGTH && [...code].every((c) => READABLE.includes(c))
    ? { recovery: code }
    : null
}

const RECOVERY_CODES = 10
const RECOVERY_LENGTH = 10

/**
 * scrypt, lighter than for passwords: a code is 50 random bits, not something a person chose, and
 * ten are hashed at once.
 */
const hashCode = (code: string, salt: string) =>
  scrypt(code, utf8(salt), 32, { N: 2 ** 14, r: 8, p: 1 }).then((key) => encode(key, 'base64url'))

/** Ten recovery codes: to show once, and what the database keeps (one salt per set). */
export async function newRecoveryCodes(): Promise<{
  codes: string[]
  salt: string
  hashes: string[]
}> {
  const salt = encode(randomBytes(16), 'base64url')
  const codes: string[] = []
  const hashes: string[] = []
  while (codes.length < RECOVERY_CODES) {
    const code = toBase32(randomBytes(7), READABLE).slice(0, RECOVERY_LENGTH)
    codes.push(`${code.slice(0, 5)}-${code.slice(5)}`)
    hashes.push(await hashCode(code, salt))
  }
  return { codes, salt, hashes }
}

/** Which of the hashes a recovery code (from `readCode`) has; -1 for none. */
export async function matchRecovery(
  code: string,
  salt: string,
  hashes: readonly string[],
): Promise<number> {
  const hash = await hashCode(code, salt)
  let found = -1
  for (const [i, stored] of hashes.entries()) if (safeEqual(stored, hash)) found = i
  return found
}
