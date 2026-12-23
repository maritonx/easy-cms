import type { AuthUser, ID } from '../access.js'
import { ERROR_KIND, ForbiddenError } from '../errors.js'

/**
 * The session a user came with, on the user of a request: which one, and when they last proved who
 * they are. A symbol, so answers don't carry it; a copy of the user does.
 */
export const SESSION = Symbol.for('easy-cms.session')

export interface SessionInfo {
  readonly id: ID
  /** When they signed in, or confirmed it was them since. */
  readonly confirmedAt: string
}

export const sessionOf = (user: AuthUser | null | undefined): SessionInfo | undefined =>
  (user as { [SESSION]?: SessionInfo } | null | undefined)?.[SESSION]

/** How long signing in counts for changes to the account's ways in. */
export const RECENT_MS = 10 * 60_000

/**
 * The change needs someone who proved who they are in the last 10 minutes: `POST
 * <api>/auth/confirm` with the password (and code), or signing in again with a provider.
 */
export class ConfirmRequiredError extends ForbiddenError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'ConfirmRequiredError'

  constructor() {
    super(
      'Confirm it is you first: enter your password again, or sign in again',
      'CONFIRM_REQUIRED',
    )
    this.name = 'ConfirmRequiredError'
  }
}

/** Throws `ConfirmRequiredError` unless the user's session signed in or confirmed recently. */
export function requireRecent(user: AuthUser | null, now = Date.now()): void {
  const session = sessionOf(user)
  if (!session || now - Date.parse(session.confirmedAt) > RECENT_MS)
    throw new ConfirmRequiredError()
}
