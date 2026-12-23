import { beforeAll, describe, expect, it, vi } from 'vitest'
import { NotApplicableError } from '../src/actions.js'
import { AiProviderError } from '../src/ai.js'
import { ConfirmRequiredError } from '../src/auth/recent.js'
import { TotpRequiredError } from '../src/auth/totp.js'
import * as errors from '../src/errors.js'
import { StreamLimitError } from '../src/realtime.js'
import { NonRetryableError } from '../src/task-queue.js'
import { StepFailedError } from '../src/workflows.js'

// A bundler can put core in a server more than once (Next.js: pages and route handlers), while
// the CMS instance is shared: an error made by one copy is checked with `instanceof` in another.

/** Every error class callers check, by name, with one made from it. */
const made = (e: typeof errors) => ({
  EasyCMSError: new e.EasyCMSError('no', 418),
  ConfigError: new e.ConfigError([{ path: 'db', message: 'is required' }]),
  ValidationError: new e.ValidationError('posts', [{ field: 'title', message: 'is required' }]),
  NotFoundError: new e.NotFoundError('posts', 1),
  QueryError: new e.QueryError('no'),
  SchemaError: new e.SchemaError('no'),
  UnauthorizedError: new e.UnauthorizedError(),
  ActionError: new e.ActionError('no'),
  ForbiddenError: new e.ForbiddenError(),
  TooManyRequestsError: new e.TooManyRequestsError('no', 5),
  PayloadTooLargeError: new e.PayloadTooLargeError('no'),
})

let copy: typeof errors
let others: Record<string, { ours: new (...args: never[]) => Error; theirs: Error }>

beforeAll(async () => {
  vi.resetModules()
  copy = await import('../src/errors.js')
  others = {
    NotApplicableError: {
      ours: NotApplicableError,
      theirs: new (await import('../src/actions.js')).NotApplicableError(),
    },
    TotpRequiredError: {
      ours: TotpRequiredError,
      theirs: new (await import('../src/auth/totp.js')).TotpRequiredError({
        step: 'code',
      } as never),
    },
    ConfirmRequiredError: {
      ours: ConfirmRequiredError,
      theirs: new (await import('../src/auth/recent.js')).ConfirmRequiredError(),
    },
    AiProviderError: {
      ours: AiProviderError,
      theirs: new (await import('../src/ai.js')).AiProviderError('no', 429),
    },
    StreamLimitError: {
      ours: StreamLimitError,
      theirs: new (await import('../src/realtime.js')).StreamLimitError(429, 'no'),
    },
    NonRetryableError: {
      ours: NonRetryableError,
      theirs: new (await import('../src/task-queue.js')).NonRetryableError('no'),
    },
    StepFailedError: {
      ours: StepFailedError,
      theirs: new (await import('../src/workflows.js')).StepFailedError('pay', 'no'),
    },
  }
})

describe('errors of another copy of core', () => {
  it('are of the same class, and of no other', () => {
    expect(copy.EasyCMSError).not.toBe(errors.EasyCMSError)
    const ours = made(errors)
    const theirs = made(copy)
    const classes: Record<string, unknown> = { ...errors }
    const is = (error: Error, name: string) => error instanceof (classes[name] as typeof Error)
    // Each class accepts the other copy's errors exactly as it accepts its own.
    for (const name of Object.keys(ours) as (keyof typeof ours)[])
      for (const other of Object.keys(ours) as (keyof typeof ours)[])
        expect([name, other, is(theirs[other], name)]).toEqual([name, other, is(ours[other], name)])
  })

  it('include those defined outside errors.ts', () => {
    for (const [name, { ours, theirs }] of Object.entries(others)) {
      expect(theirs.constructor, name).not.toBe(ours)
      expect(theirs instanceof ours, name).toBe(true)
    }
    const { NotApplicableError, TotpRequiredError, ConfirmRequiredError, StreamLimitError } = others as Record<
      string,
      { theirs: Error }
    >
    expect(NotApplicableError?.theirs).toBeInstanceOf(errors.ActionError)
    expect(TotpRequiredError?.theirs).toBeInstanceOf(errors.UnauthorizedError)
    expect(ConfirmRequiredError?.theirs).toBeInstanceOf(errors.ForbiddenError)
    expect(StreamLimitError?.theirs).not.toBeInstanceOf(errors.EasyCMSError)
  })

  it('include an app’s own subclass, which is only itself', () => {
    class Theirs extends copy.ValidationError {}
    class Ours extends errors.ValidationError {}
    const theirs = new Theirs('posts', [])
    expect(theirs).toBeInstanceOf(errors.ValidationError)
    expect(theirs).toBeInstanceOf(errors.EasyCMSError)
    expect(theirs).not.toBeInstanceOf(Ours)
    expect(new errors.ValidationError('posts', [])).not.toBeInstanceOf(Ours)
    expect(new Ours('posts', [])).toBeInstanceOf(Ours)
  })

  it('leave everything else as it was', () => {
    for (const value of [
      null,
      undefined,
      'no',
      42,
      {},
      Object.create(null),
      new Error('no'),
      // Looks like one, e.g. parsed from JSON.
      { name: 'ValidationError', status: 400, code: 'VALIDATION_ERROR', errors: [] },
    ])
      expect(value instanceof errors.EasyCMSError).toBe(false)
  })
})
