// Signs in the way an admin does: new projects ask admins for an authenticator app in production
// (`auth.totp.requiredRoles`), so the first sign-in sets one up and later ones use a recovery code
// (a code from the app works once per 30 seconds).
import { createHmac } from 'node:crypto'

export interface SignedIn {
  readonly csrfToken: string
  /** For the `cookie` header. */
  readonly cookie: string
}

interface Answer {
  csrfToken?: string
  recoveryCodes?: string[]
  totp?: { step: string; token: string; secret?: string }
}

/** Recovery codes not used yet, by email. */
const recovery = new Map<string, string[]>()

export async function signIn(origin: string, email: string, password: string): Promise<SignedIn> {
  const post = async (path: string, body: unknown) => {
    const response = await fetch(`${origin}/api/cms${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify(body),
    })
    const text = await response.text()
    let answer: Answer = {}
    try {
      answer = JSON.parse(text) as Answer
    } catch {
      // Not from the API: reported below, with its status.
    }
    return { response, text, answer }
  }
  let result = await post('/auth/login', { email, password })
  const { totp } = result.answer
  if (totp) {
    const code = totp.secret ? totpCode(totp.secret) : recovery.get(email)?.shift()
    if (!code) throw new Error(`${email} needs a code, and there is no recovery code left`)
    result = await post('/auth/totp', { token: totp.token, code })
    if (result.answer.recoveryCodes) recovery.set(email, result.answer.recoveryCodes)
  }
  const { response, text, answer } = result
  // Never the answer itself on success or in part: it has session tokens.
  if (!response.ok || !answer.csrfToken)
    throw new Error(`signing in as ${email}: ${response.status} ${response.ok ? '' : text}`)
  const cookie = response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  return { csrfToken: answer.csrfToken, cookie }
}

/** The app's code now (RFC 6238: SHA-1, 6 digits, 30 seconds). */
function totpCode(secret: string): string {
  let bits = ''
  for (const letter of secret.replace(/[\s=]/g, ''))
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const hash = createHmac('sha1', key).update(counter).digest()
  const at = (hash[19] ?? 0) & 15
  return String((hash.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
