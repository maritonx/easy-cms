export interface ConfigIssue {
  /** Where the problem is, e.g. `collections.posts.fields.slug.from`. */
  readonly path: string
  readonly message: string
  /** How to fix it. */
  readonly hint?: string
  /** `warning`: reported, but the config is used (e.g. an option Easy CMS doesn't know). */
  readonly severity?: 'warning'
}

/**
 * What went wrong, for programs: in REST errors (`errors[].code`), GraphQL errors
 * (`extensions.code`) and on every `EasyCMSError` (`code`). New codes may be added; these keep
 * their meaning.
 */
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'BAD_USER_INPUT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'TOO_MANY_REQUESTS'
  /** Prove who you are again first (`POST <api>/auth/confirm`); comes with 403. */
  | 'CONFIRM_REQUIRED'
  /** The change would take the document out of what the user may change; comes with 403. */
  | 'OUTSIDE_ACCESS'
  | 'CONFIG_ERROR'
  | 'INTERNAL_SERVER_ERROR'

/** The code of an HTTP status, for errors that only have a status. */
export function codeOfStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return 'BAD_USER_INPUT'
    case 401:
      return 'UNAUTHORIZED'
    case 403:
      return 'FORBIDDEN'
    case 404:
      return 'NOT_FOUND'
    case 405:
      return 'METHOD_NOT_ALLOWED'
    case 413:
      return 'PAYLOAD_TOO_LARGE'
    case 415:
      return 'UNSUPPORTED_MEDIA_TYPE'
    case 429:
      return 'TOO_MANY_REQUESTS'
    default:
      return status >= 400 && status < 500 ? 'BAD_USER_INPUT' : 'INTERNAL_SERVER_ERROR'
  }
}

/** Which of core's errors a class is, the same in every copy of core. */
export const ERROR_KIND = Symbol.for('easy-cms.errorKind')

/**
 * An error that `instanceof` knows across copies of core. A bundler can put core in one server
 * more than once (Next.js: pages and route handlers), while they share one CMS (`sharedEasyCMS`):
 * an error thrown by one copy is then checked against another copy's class, which plain
 * `instanceof` says no to, and the REST API answered 500 instead of the error's own status.
 *
 * Each class names itself with `ERROR_KIND`. By a string, not `name`: minifiers rename classes.
 * A subclass without its own (an app's) is only itself, as with plain `instanceof`.
 */
export class SharedError extends Error {
  /** @internal */
  static readonly [ERROR_KIND]: string = 'SharedError'

  /** @internal */
  static override [Symbol.hasInstance](value: unknown): boolean {
    // biome-ignore lint/complexity/noThisInStatic: the class `instanceof` was asked about, often a subclass
    const asked: typeof SharedError = this
    if (Function.prototype[Symbol.hasInstance].call(asked, value)) return true
    if (typeof value !== 'object' || value === null || !Object.hasOwn(asked, ERROR_KIND))
      return false
    // The error's class and the ones it extends.
    for (let p = Object.getPrototypeOf(value); p; p = Object.getPrototypeOf(p)) {
      const type: unknown = Object.hasOwn(p, 'constructor') ? p.constructor : undefined
      if (
        typeof type === 'function' &&
        Object.hasOwn(type, ERROR_KIND) &&
        (type as unknown as typeof SharedError)[ERROR_KIND] === asked[ERROR_KIND]
      )
        return true
    }
    return false
  }
}

/** Base class for Easy CMS's errors: an HTTP status for the REST API, and a code for programs. */
export class EasyCMSError extends SharedError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'EasyCMSError'

  readonly status: number
  readonly code: ErrorCode

  constructor(message: string, status: number, code: ErrorCode = codeOfStatus(status)) {
    super(message)
    this.name = 'EasyCMSError'
    this.status = status
    this.code = code
  }
}

export class ConfigError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'ConfigError'

  readonly issues: readonly ConfigIssue[]

  constructor(issues: readonly ConfigIssue[]) {
    super(ConfigError.format(issues), 500, 'CONFIG_ERROR')
    this.name = 'ConfigError'
    this.issues = issues
  }

  static format(issues: readonly ConfigIssue[]): string {
    const lines = issues.map((issue) => {
      const hint = issue.hint ? `\n    → ${issue.hint}` : ''
      return `  • ${issue.path}: ${issue.message}${hint}`
    })
    const noun = issues.length === 1 ? 'problem' : 'problems'
    return `Invalid Easy CMS config (${issues.length} ${noun}):\n${lines.join('\n')}`
  }
}

/**
 * Which built-in check a value failed, so a client can say it in its own language (the admin
 * does). `params` holds its numbers: `min`/`max` for lengths, numbers and counts of items.
 */
export type ValidationRule =
  | 'required'
  | 'email'
  | 'number'
  | 'date'
  | 'option'
  | 'minLength'
  | 'maxLength'
  | 'min'
  | 'max'
  | 'minItems'
  | 'maxItems'
  | 'unique'

export interface FieldError {
  /** Dotted path, e.g. `links.0.url`. */
  readonly field: string
  readonly message: string
  /** The built-in check that failed; absent for a field's own `validate` and other messages. */
  readonly rule?: ValidationRule
  readonly params?: Readonly<Record<string, number>>
}

export class ValidationError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'ValidationError'

  readonly errors: readonly FieldError[]

  constructor(collection: string, errors: readonly FieldError[]) {
    const list = errors.map((e) => `${e.field}: ${e.message}`).join('; ')
    super(`Invalid data for "${collection}": ${list}`, 400, 'VALIDATION_ERROR')
    this.name = 'ValidationError'
    this.errors = errors
  }
}

export class NotFoundError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'NotFoundError'

  constructor(collection: string, id: unknown) {
    super(`No document with id ${JSON.stringify(id)} in "${collection}"`, 404)
    this.name = 'NotFoundError'
  }
}

/** A bad `where`, `sort` or unknown collection/global. */
export class QueryError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'QueryError'

  constructor(message: string) {
    super(message, 400)
    this.name = 'QueryError'
  }
}

/** The database schema does not match the config (pending or missing migrations). */
export class SchemaError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'SchemaError'

  constructor(message: string) {
    super(message, 500)
    this.name = 'SchemaError'
  }
}

/** Not logged in, or the session is invalid. */
export class UnauthorizedError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'UnauthorizedError'

  constructor(message = 'You must be logged in') {
    super(message, 401)
    this.name = 'UnauthorizedError'
  }
}

/**
 * An action's refusal, shown to the user as it is (#386): `throw new ActionError('Too late to
 * cancel')`. Other errors in an action are logged and shown as a general failure.
 */
export class ActionError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'ActionError'

  constructor(message: string) {
    super(message, 400)
    this.name = 'ActionError'
  }
}

/** Logged in, but not allowed to do this. */
export class ForbiddenError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'ForbiddenError'

  constructor(message = 'You are not allowed to do this', code?: ErrorCode) {
    super(message, 403, code)
    this.name = 'ForbiddenError'
  }
}

/**
 * A change that would leave the document outside `access.checkAfterUpdate`. Says nothing about the
 * rule. A database adapter throws it when a write doesn't match `after`.
 */
export class OutsideAccessError extends ForbiddenError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'OutsideAccessError'

  constructor() {
    super(
      'This change would take the document out of what you are allowed to change',
      'OUTSIDE_ACCESS',
    )
    this.name = 'OutsideAccessError'
  }
}

export class TooManyRequestsError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'TooManyRequestsError'

  /** When to try again, in seconds (the REST API sends it as `Retry-After`). */
  readonly retryAfter: number | undefined

  constructor(message: string, retryAfter?: number) {
    super(message, 429)
    this.name = 'TooManyRequestsError'
    this.retryAfter = retryAfter
  }
}

export class PayloadTooLargeError extends EasyCMSError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'PayloadTooLargeError'

  constructor(message: string) {
    super(message, 413)
    this.name = 'PayloadTooLargeError'
  }
}

const SEPARATOR = ' → '

/**
 * A database driver's `Failed query: <SQL>` message without its `params:`, the values of the
 * query: password hashes, emails and whatever else was being saved don't belong in a log.
 */
export function withoutParams(message: string): string {
  if (!message.includes('Failed query')) return message
  const at = message.search(/\r?\nparams:/)
  return at < 0 ? message : message.slice(0, at)
}

/** An error's stack, its message without the values of a failed query. */
export function safeStack(error: Error): string | undefined {
  const safe = withoutParams(error.message)
  return safe === error.message ? error.stack : error.stack?.replace(error.message, () => safe)
}

/**
 * An error's message with the messages of its causes, e.g. `Failed query: … → fetch failed`: a
 * database driver's own error is often only in `cause`. At most `max` characters; when it's
 * longer, the first message is shortened, so the reason at the end stays.
 */
export function errorText(error: unknown, max = 500): string {
  const parts: string[] = []
  let current: unknown = error
  for (let depth = 0; current && depth < 5; depth++) {
    const message =
      current instanceof Error
        ? withoutParams(current.message)
        : typeof current === 'string'
          ? withoutParams(current)
          : ''
    // Easy CMS's own `code` (`VALIDATION_ERROR`, …) is a kind of error, not its reason: the
    // message says it, and a stored or shown error doesn't need it.
    const code = current instanceof EasyCMSError ? undefined : (current as { code?: unknown }).code
    const text = [message, typeof code === 'string' && !message.includes(code) ? code : '']
      .filter(Boolean)
      .join(' ')
    if (text && !parts.some((p) => p.includes(text))) parts.push(text)
    current = (current as { cause?: unknown }).cause
  }
  const text = parts.join(SEPARATOR) || withoutParams(String(error))
  if (text.length <= max) return text
  const reason = parts.slice(1).join(SEPARATOR)
  const room = max - reason.length - SEPARATOR.length - 1
  if (!reason || room < 20) return `${text.slice(0, max - 1)}…`
  return `${(parts[0] as string).slice(0, room)}…${SEPARATOR}${reason}`
}

const PASSING =
  /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|EAI_AGAIN|ENOTFOUND|fetch failed|socket hang up|network|timed? ?out|SQLITE_BUSY|database is locked|too many (clients|connections)|connection (terminated|closed|reset|refused)|server closed|stream (expired|not found)|\b50[234]\b/i

/**
 * Whether an error is one that passes (the database or the network didn't answer), so trying
 * again a moment later may work: not a validation or access error.
 */
export function isPassingError(error: unknown): boolean {
  if (error instanceof EasyCMSError) return false
  let current: unknown = error
  for (let depth = 0; current && depth < 5; depth++) {
    const message = current instanceof Error ? current.message : String(current)
    const code = (current as { code?: unknown }).code
    // A driver's "Failed query: <SQL> params: …" holds the data, not the reason: its cause does.
    const checked = message.startsWith('Failed query') ? '' : message
    if (PASSING.test(checked) || (typeof code === 'string' && PASSING.test(code))) return true
    current = (current as { cause?: unknown }).cause
  }
  return false
}
