import type { AuthUser } from '../access.js'

/** What happened to an authenticator app, in `auth.emails.totp`. */
export type TotpChange = 'on' | 'off' | 'reset' | 'recovery-used'

/** What happened to an account's ways in, in `auth.emails.account`. */
export type AccountChange = 'email' | 'linked' | 'unlinked'

/** What the email functions in `auth.emails` receive. */
export interface PasswordEmailArgs {
  readonly user: AuthUser
  /** The page that sets the password; absent for `passwordChanged`. */
  readonly url?: string
  /** The admin language for the text: `en` or `th`. */
  readonly locale: string
  /** When the link stops working. */
  readonly expiresAt?: Date
  /**
   * Invitations when passwords are off (`auth.password: false`): the providers to sign in with,
   * e.g. `['Google']`; `url` is then the login page.
   */
  readonly sso?: readonly string[]
  /** `totp`: what happened to the account's authenticator app. */
  readonly change?: TotpChange
  /** `account`: what changed, and the provider that was linked or unlinked. */
  readonly account?: { readonly change: AccountChange; readonly provider?: string }
}

/** An email's content: a subject, and text and/or HTML. */
export interface PasswordEmail {
  readonly subject: string
  readonly text: string
  readonly html?: string
}

export type PasswordEmailFn = (args: PasswordEmailArgs) => PasswordEmail | Promise<PasswordEmail>

const esc = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )

/** A short email with one button: text and HTML from the same lines. */
function email(subject: string, lines: string[], button?: { label: string; url: string }) {
  const text = [...lines, ...(button ? ['', button.url] : [])].join('\n')
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#1f2328">${lines
    .map((line) => `<p>${esc(line)}</p>`)
    .join('')}${
    button
      ? `<p><a href="${esc(button.url)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#2f6f5e;color:#fff;text-decoration:none;font-weight:600">${esc(button.label)}</a></p><p style="font-size:13px;color:#656d76">${esc(button.url)}</p>`
      : ''
  }</div>`
  return { subject, text, html }
}

const hours = (expiresAt: Date | undefined) =>
  Math.max(1, Math.round(((expiresAt?.getTime() ?? Date.now()) - Date.now()) / 3_600_000))
const days = (expiresAt: Date | undefined) => Math.max(1, Math.round(hours(expiresAt) / 24))

const TOTP_TEXT: Record<'en' | 'th', Record<TotpChange, [subject: string, line: string]>> = {
  en: {
    on: [
      'An authenticator app was turned on',
      'Your account now asks for a code from an authenticator app when you sign in with your password.',
    ],
    off: [
      'Your authenticator app was turned off',
      'Your account no longer asks for a code when you sign in with your password.',
    ],
    reset: [
      'Your authenticator app was reset',
      'An administrator removed the authenticator app from your account and signed you out everywhere.',
    ],
    'recovery-used': [
      'A recovery code was used',
      'Someone signed in to your account with your password and one of your recovery codes.',
    ],
  },
  th: {
    on: ['เปิดใช้แอปยืนยันตัวตนแล้ว', 'ต่อไปนี้บัญชีของคุณจะขอรหัสจากแอปยืนยันตัวตนเมื่อเข้าสู่ระบบด้วยรหัสผ่าน'],
    off: ['ปิดแอปยืนยันตัวตนแล้ว', 'บัญชีของคุณจะไม่ขอรหัสจากแอปอีกเมื่อเข้าสู่ระบบด้วยรหัสผ่าน'],
    reset: [
      'แอปยืนยันตัวตนของคุณถูกรีเซ็ต',
      'ผู้ดูแลระบบนำแอปยืนยันตัวตนออกจากบัญชีของคุณ และให้ทุกเครื่องออกจากระบบแล้ว',
    ],
    'recovery-used': ['มีการใช้รหัสกู้คืน', 'มีคนเข้าสู่ระบบด้วยรหัสผ่านและรหัสกู้คืนของบัญชีคุณ'],
  },
}

/** The default emails, in English and Thai. */
export const DEFAULT_PASSWORD_EMAILS: {
  resetPassword: PasswordEmailFn
  invite: PasswordEmailFn
  passwordChanged: PasswordEmailFn
  verifyEmail: PasswordEmailFn
  totp: PasswordEmailFn
  account: PasswordEmailFn
} = {
  account: ({ locale, account }) => {
    const provider = account?.provider ?? ''
    const th = locale === 'th'
    const [subject, line] = {
      email: th
        ? ['อีเมลของบัญชีคุณถูกเปลี่ยน', 'บัญชีของคุณเปลี่ยนไปใช้อีเมลอื่นแล้ว ที่อยู่นี้จะใช้เข้าสู่ระบบไม่ได้อีก']
        : [
            'The email of your account was changed',
            'Your account now uses another email. This address no longer signs in to it.',
          ],
      linked: th
        ? ['มีการเชื่อมบัญชีสำหรับเข้าสู่ระบบ', `ต่อไปนี้เข้าสู่ระบบบัญชีของคุณด้วย ${provider} ได้`]
        : ['A way to sign in was added', `Your account can now be signed in to with ${provider}.`],
      unlinked: th
        ? ['มีการยกเลิกการเชื่อมบัญชี', `เข้าสู่ระบบบัญชีของคุณด้วย ${provider} ไม่ได้แล้ว`]
        : [
            'A way to sign in was removed',
            `Your account can no longer be signed in to with ${provider}.`,
          ],
    }[account?.change ?? 'email'] as [string, string]
    return email(subject, [
      line,
      th ? 'ถ้าไม่ใช่คุณ ให้แจ้งผู้ดูแลระบบทันที' : "If it wasn't you, tell your administrator now.",
    ])
  },
  totp: ({ locale, change = 'on' }) => {
    const [subject, line] = TOTP_TEXT[locale === 'th' ? 'th' : 'en'][change]
    return email(subject, [
      line,
      locale === 'th'
        ? 'ถ้าไม่ใช่คุณ ให้เปลี่ยนรหัสผ่านทันทีและแจ้งผู้ดูแลระบบ'
        : "If it wasn't you, change your password now and tell your administrator.",
    ])
  },
  verifyEmail: ({ url = '', locale, expiresAt }) =>
    locale === 'th'
      ? email(
          'ยืนยันอีเมลของคุณ',
          [
            'ขอบคุณที่สมัครสมาชิก กดปุ่มด้านล่างเพื่อยืนยันอีเมลและเข้าสู่ระบบ',
            `ลิงก์นี้ใช้ได้ภายใน ${days(expiresAt)} วัน ถ้าคุณไม่ได้สมัคร ไม่ต้องทำอะไร`,
          ],
          { label: 'ยืนยันอีเมล', url },
        )
      : email(
          'Confirm your email',
          [
            'Thanks for signing up. Confirm your email to sign in.',
            `The link works within ${days(expiresAt)} day(s). If you didn't sign up, ignore this email.`,
          ],
          { label: 'Confirm email', url },
        ),
  resetPassword: ({ url = '', locale, expiresAt }) =>
    locale === 'th'
      ? email(
          'ตั้งรหัสผ่านใหม่',
          [
            'มีคำขอตั้งรหัสผ่านใหม่สำหรับบัญชีของคุณ',
            `ลิงก์นี้ใช้ได้ครั้งเดียวภายใน ${hours(expiresAt)} ชั่วโมง ถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้`,
          ],
          { label: 'ตั้งรหัสผ่านใหม่', url },
        )
      : email(
          'Reset your password',
          [
            'Someone asked to reset the password of your account.',
            `The link works once, within ${hours(expiresAt)} hour(s). If it wasn't you, ignore this email: your password stays the same.`,
          ],
          { label: 'Set a new password', url },
        ),
  invite: ({ url = '', locale, expiresAt, user, sso }) =>
    sso
      ? locale === 'th'
        ? email(
            'คุณได้รับเชิญให้ใช้งานระบบจัดการเนื้อหา',
            [`มีบัญชีสำหรับ ${user.email} รอคุณอยู่ เข้าสู่ระบบด้วย ${sso.join(' หรือ ')} เพื่อเริ่มใช้งาน`],
            { label: 'เข้าสู่ระบบ', url },
          )
        : email(
            "You're invited to the content admin",
            [
              `An account for ${user.email} is waiting for you. Sign in with ${sso.join(' or ')} to start.`,
            ],
            { label: 'Sign in', url },
          )
      : locale === 'th'
        ? email(
            'คุณได้รับเชิญให้ใช้งานระบบจัดการเนื้อหา',
            [
              `มีบัญชีสำหรับ ${user.email} รอคุณอยู่ ตั้งรหัสผ่านเพื่อเริ่มใช้งาน`,
              `ลิงก์นี้ใช้ได้ภายใน ${days(expiresAt)} วัน`,
            ],
            { label: 'ตั้งรหัสผ่าน', url },
          )
        : email(
            "You're invited to the content admin",
            [
              `An account for ${user.email} is waiting for you. Set a password to start.`,
              `The link works within ${days(expiresAt)} day(s).`,
            ],
            { label: 'Set your password', url },
          ),
  passwordChanged: ({ locale }) =>
    locale === 'th'
      ? email('รหัสผ่านของคุณถูกเปลี่ยนแล้ว', [
          'รหัสผ่านของบัญชีคุณเพิ่งถูกเปลี่ยน และทุกเครื่องที่ login อยู่ถูกออกจากระบบแล้ว',
          'ถ้าคุณไม่ได้เปลี่ยนเอง ให้ขอตั้งรหัสผ่านใหม่ทันทีและแจ้งผู้ดูแลระบบ',
        ])
      : email('Your password was changed', [
          'The password of your account was just changed, and every device that was logged in has been signed out.',
          "If it wasn't you, reset your password now and tell your administrator.",
        ]),
}
