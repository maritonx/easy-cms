// State machines (ADR-0076): a collection's states and the transitions between them, declared in
// the config. A transition is the only way to change the state: `cms.transition()`, its action
// button in the admin, `POST <api>/<collection>/<id>/transitions/<name>`.
import type { AuthUser, ID, RequestContext } from './access.js'
import type { ActionFieldType, CollectionAction, CollectionConfig } from './config.js'
import type { Field, Label, SelectField } from './fields.js'
import type { EasyCMS } from './local-api.js'

type Data = Record<string, unknown>

/** One state. */
export interface StateConfig {
  readonly label?: Label
  /**
   * Fields that can't change while a document is in this state, except through a transition:
   * `true` for all of them, or their names. The admin shows them read-only.
   */
  readonly lock?: true | readonly string[]
  /** No transition leaves it, e.g. `refunded`. */
  readonly final?: boolean
}

/** What a transition's `access`, `guard` and `before` get. */
export interface TransitionArgs {
  /** The document before the transition. */
  readonly doc: Readonly<Data> & { readonly id: ID }
  readonly user: AuthUser | null
  /** The values of its form (`fields`), checked. */
  readonly input: Readonly<Data>
  readonly cms: EasyCMS
  readonly collection: string
}

/** A move from one state (or several) to another. */
export interface TransitionConfig {
  readonly from: string | readonly string[]
  readonly to: string
  /** The button's label. Default: the name, humanized. */
  readonly label?: Label
  /**
   * Who may make it. `false` hides its button. Default: whoever may update the document.
   */
  readonly access?: (args: TransitionArgs) => boolean | Promise<boolean>
  /**
   * Whether the document is ready for it: `true`, or the reason it isn't, shown on the button
   * (greyed out) and as the error. E.g. `doc.amount < 50000 || 'Over 50,000 needs the CFO'`.
   */
  readonly guard?: (args: TransitionArgs) => true | string | Promise<true | string>
  /** Fields that must have a value first; the error names the empty ones. */
  readonly requires?: readonly string[]
  /** A small form asked before it runs, e.g. a reason; its values are `input`. */
  readonly fields?: readonly (Field & { readonly type: ActionFieldType })[]
  /** Asked before running (a form counts as asking). `danger` makes the button red. */
  readonly confirm?: boolean | { readonly text?: Label; readonly danger?: boolean }
  /**
   * Runs in the transition's transaction, before the state is written: return values to save
   * with it (e.g. `{ approvedBy: user.id }`), or throw to stop it.
   */
  readonly before?: (args: TransitionArgs) => Data | undefined | Promise<Data | undefined>
  /**
   * Runs after the transition commits, e.g. to send an email or start a workflow. Retried (1m,
   * 5m, 30m, 2h, 12h) until it succeeds, so it may run more than once: make it idempotent.
   */
  readonly effect?: (
    args: TransitionArgs & { readonly previousState: string; readonly state: string },
  ) => unknown | Promise<unknown>
}

/**
 * A collection's states and the transitions between them (ADR-0076). Easy CMS adds the state
 * field (a select, indexed) and one action per transition.
 *
 * ```ts
 * stateMachine: {
 *   initial: 'draft',
 *   states: { draft: {}, pending: { lock: ['amount'] }, approved: { lock: true, final: true } },
 *   transitions: {
 *     submit: { from: 'draft', to: 'pending', requires: ['amount'] },
 *     approve: { from: 'pending', to: 'approved', access: ({ user }) => user?.role === 'manager' },
 *   },
 * }
 * ```
 */
export interface StateMachineConfig {
  /** The state field's name. Default `state`. */
  readonly field?: string
  /** The state of new documents. */
  readonly initial: string
  readonly states: Readonly<Record<string, StateConfig>>
  readonly transitions: Readonly<Record<string, TransitionConfig>>
}

/** Options of `cms.transition`. */
export interface TransitionOptions {
  /** Values of the transition's form (`fields`). */
  readonly input?: Readonly<Data>
  /** Who makes it: checked against `access`, unless `overrideAccess`. */
  readonly user?: AuthUser | null
  readonly context?: RequestContext
  /** Skip `access` (trusted server code). `guard` and `requires` still apply. Default true without a user. */
  readonly overrideAccess?: boolean
}

/** A row of a document's state history (`state-transitions`). */
export interface StateTransitionRecord {
  readonly id: ID
  readonly collection: string
  readonly docId: string
  readonly transition: string
  readonly from: string
  readonly to: string
  readonly user: string | null
  readonly userName: string | null
  readonly input: Data | null
  readonly createdAt: string
}

export const DEFAULT_STATE_FIELD = 'state'

/** The state field's name. */
export const stateFieldOf = (machine: StateMachineConfig): string =>
  machine.field ?? DEFAULT_STATE_FIELD

export const fromStates = (transition: TransitionConfig): readonly string[] =>
  typeof transition.from === 'string' ? [transition.from] : transition.from

/** The fields a state locks: all (`true`), some, or none. */
export function lockedIn(machine: StateMachineConfig, state: unknown): true | readonly string[] {
  const lock = typeof state === 'string' ? machine.states[state]?.lock : undefined
  return lock === true ? true : (lock ?? [])
}

/** "submit" → "Submit", "send_back" → "Send back". */
const humanize = (name: string) => {
  const words = name
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0)

/** The reason a transition can't run on this document now, or `null` when it can. */
export async function transitionBlocked(
  transition: TransitionConfig,
  args: TransitionArgs,
): Promise<string | null> {
  const missing = (transition.requires ?? []).filter((name) => isEmpty(args.doc[name]))
  if (missing.length > 0) return `Fill in ${missing.join(', ')} first`
  const ok = transition.guard ? await transition.guard(args) : true
  if (ok === true) return null
  return typeof ok === 'string' && ok.trim() ? ok : 'Not possible now'
}

/** Marks a collection already given its state field and actions (configs may be resolved twice). */
const APPLIED = Symbol('easy-cms.stateMachine')

/**
 * The collection with its state field (a select of the states, indexed, read-only in the admin,
 * in the side panel) and one action per transition, which calls `cms.transition`.
 */
export function withStateMachine(collection: CollectionConfig): CollectionConfig {
  const machine = collection.stateMachine
  if (!machine || (collection as { [APPLIED]?: true })[APPLIED]) return collection
  const field = stateFieldOf(machine)
  const stateField: SelectField = {
    name: field,
    type: 'select',
    index: true,
    defaultValue: machine.initial,
    options: Object.entries(machine.states).map(([value, state]) => ({
      value,
      label: state.label ?? humanize(value),
    })),
    admin: { position: 'sidebar' },
  }
  const actions: CollectionAction[] = Object.entries(machine.transitions).map(
    ([name, transition]) => ({
      name,
      label: transition.label ?? humanize(name),
      on: ['document', 'bulk'],
      primary: true,
      // Who may press it is `access` (below): every role that may update gets the button.
      default: 'editors',
      ...(transition.fields?.length ? { fields: transition.fields } : {}),
      ...(transition.confirm !== undefined ? { confirm: transition.confirm } : {}),
      when: ({ doc }) => fromStates(transition).includes(doc[field] as string),
      ...(transition.access
        ? {
            access: ({ doc, user, cms, collection: slug }) =>
              (transition.access as NonNullable<TransitionConfig['access']>)({
                doc,
                user,
                cms,
                collection: slug,
                input: {},
              }),
          }
        : {}),
      disabled: ({ doc, user, cms, collection: slug }) =>
        transitionBlocked(transition, { doc, user, cms, collection: slug, input: {} }),
      run: async ({ doc, user, cms, collection: slug, input }) => {
        await cms.transition(slug as never, doc.id, name, { input, user, overrideAccess: true })
        return { message: `${transition.label ?? humanize(name)}: done` }
      },
      [TRANSITION]: name,
    }),
  )
  return {
    ...collection,
    fields: [...collection.fields, stateField],
    actions: [...(collection.actions ?? []), ...actions],
    [APPLIED]: true,
  } as CollectionConfig
}

/** On a generated action: the transition it makes. `Symbol.for`, as `ADMIN_FIELDS`: read across copies of core. */
export const TRANSITION = Symbol.for('easy-cms.transition')

export const transitionOfAction = (action: CollectionAction): string | undefined =>
  (action as { [TRANSITION]?: string })[TRANSITION]

/** JSON with sorted keys, so two equal values compare equal whatever their keys' order. */
function stable(value: unknown): string {
  if (value === undefined || value === null) return 'null'
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (typeof value === 'object')
    return `{${Object.keys(value as Data)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((value as Data)[k])}`)
      .join(',')}}`
  return JSON.stringify(value)
}

/** Whether two field values are the same (key order and null/undefined aside). */
export const sameValue = (a: unknown, b: unknown) => stable(a) === stable(b)
