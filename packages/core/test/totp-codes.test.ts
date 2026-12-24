import { describe, expect, it } from 'vitest'
import {
  matchRecovery,
  matchTotp,
  newRecoveryCodes,
  newTotpSecret,
  readCode,
  totpCode,
  totpStep,
  totpURI,
} from '../src/auth/totp-codes.js'

/** "12345678901234567890", the secret of RFC 6238's test values. */
const RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

describe('codes from an authenticator app (#165)', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])("gives RFC 6238's value at %i seconds", (seconds, code) => {
    expect(totpCode(RFC, totpStep(seconds * 1000))).toBe(code)
  })

  it('takes the step before and after now, each once', () => {
    const now = 1_800_000_000_000
    const step = totpStep(now)
    for (const near of [step - 1, step, step + 1])
      expect(matchTotp(RFC, totpCode(RFC, near), 0, now)).toBe(near)
    for (const far of [step - 2, step + 2])
      expect(matchTotp(RFC, totpCode(RFC, far), 0, now)).toBeNull()
    // Used up: that code, and those before it.
    expect(matchTotp(RFC, totpCode(RFC, step), step, now)).toBeNull()
    expect(matchTotp(RFC, totpCode(RFC, step - 1), step, now)).toBeNull()
    expect(matchTotp(RFC, totpCode(RFC, step + 1), step, now)).toBe(step + 1)
  })

  it('makes secrets and addresses apps read', () => {
    const secret = newTotpSecret()
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)
    expect(totpURI(secret, 'Acme & Co', 'a+b@x.test')).toBe(
      `otpauth://totp/Acme%20%26%20Co:a%2Bb%40x.test?secret=${secret}&issuer=Acme%20%26%20Co`,
    )
  })

  it('reads codes as people type them', () => {
    expect(readCode(' 123 456 ')).toEqual({ totp: '123456' })
    expect(readCode('abcde-fghjk')).toEqual({ recovery: 'ABCDEFGHJK' })
    // O for 0, and I or L for 1.
    expect(readCode('OIL00-00000')).toEqual({ recovery: '0110000000' })
    for (const bad of ['', '12345', '1234567', 'abcde-fghj', 'UUUUU-UUUUU', null, {}])
      expect(readCode(bad)).toBeNull()
  })

  it('makes ten different recovery codes, kept only as hashes', async () => {
    const { codes, salt, hashes } = await newRecoveryCodes()
    expect(new Set(codes).size).toBe(10)
    for (const code of codes) {
      expect(code).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}$/)
      expect(JSON.stringify(hashes)).not.toContain(code.replace('-', ''))
    }
    const read = readCode(codes[3]) as { recovery: string }
    expect(await matchRecovery(read.recovery, salt, hashes)).toBe(3)
    expect(await matchRecovery('0000000000', salt, hashes)).toBe(-1)
  })
})
