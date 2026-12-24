// Actions (#386): buttons that run your code on a document, from its edit page, a list row, or
// on several documents at once (through bulk operations), and over REST and `cms.runAction`.
import type { AuthUser, ID, RequestContext, Where } from './access.js'
import { evaluateAccess } from './access-control.js'
import { keyAllows } from './api-keys.js'
import type {
  ActionArgs,
  ActionPlace,
  ActionResult,
  CollectionAction,
  ListAction,
  ListActionArgs,
} from './config.js'
import { validateFields } from './document.js'
import {
  ActionError,
  EasyCMSError,
  ERROR_KIND,
  errorText,
  ForbiddenError,
  NotFoundError,
  QueryError,
  ValidationError,
} from './errors.js'
import type { EasyCMS } from './local-api.js'

/** An action whose `when` says no for this document: skipped in bulk. */
export class NotApplicableError extends ActionError {
  /** @internal */
  static override readonly [ERROR_KIND]: string = 'NotApplicableError'

  constructor() {
    super('This doesn’t apply to this document now')
    this.name = 'NotApplicableError'
  }
}

/** The prefix of an action's name in a bulk operation (`action:<name>`). */
export const ACTION_PREFIX = 'action:'
/** Where an action's button is when `on` isn't set. */
const DEFAULT_PLACES: readonly ActionPlace[] = ['document', 'row']

export const placesOf = (action: CollectionAction): readonly ActionPlace[] =>
  action.on ?? DEFAULT_PLACES

/** The collection's action by name; a 404 when there is none. */
export function actionOf(cms: EasyCMS, collection: string, name: string): CollectionAction {
  const config = cms.config.collections.find((c) => c.slug === collection)
  const action = config?.actions?.find((a) => a.name === name)
  if (!action) throw new EasyCMSError(`"${collection}" has no action "${name}"`, 404)
  return action
}

/**
 * Whether the user's role lets them press an action, before looking at a document: with roles,
 * `admins` actions are rights of their own and `editors` ones follow the right to update.
 */
export async function roleAllows(
  cms: EasyCMS,
  user: AuthUser,
  collection: string,
  action: Pick<CollectionAction | ListAction, 'name' | 'default'>,
): Promise<boolean> {
  if (!cms.roles.enabled) return true
  if ((action.default ?? 'admins') === 'editors')
    return (await cms.roles.allows(user, { collection }, 'update')) !== false
  return cms.roles.allowsAction(user, collection, action.name)
}

/** Why an action can't run on a document, or `null` when it can. */
async function refusal(
  cms: EasyCMS,
  action: CollectionAction,
  args: ActionArgs,
  context: RequestContext | undefined,
): Promise<'forbidden' | 'not-applicable' | null> {
  if (!(await roleAllows(cms, args.user, args.collection, action))) return 'forbidden'
  // An API key only narrows its user, whatever the action's own `access` says.
  if (!keyAllows(args.user, { collection: args.collection }, 'update')) return 'forbidden'
  const allowed = action.access
    ? await action.access(args)
    : (await cms.documentPermissions(args.collection as never, args.doc.id, args.user, context))
        .update
  if (!allowed) return 'forbidden'
  if (action.when && !(await action.when(args))) return 'not-applicable'
  return null
}

/** The document as its edit page shows it (the draft, when there is one); `null` if hidden. */
async function load(
  cms: EasyCMS,
  collection: string,
  id: ID,
  user: AuthUser,
  context: RequestContext | undefined,
) {
  const doc = await cms.findById(collection as never, id, {
    depth: 0,
    draft: true,
    overrideAccess: false,
    user,
    ...(context ? { context } : {}),
  })
  return (doc as (Record<string, unknown> & { id: ID }) | null) ?? null
}

/** The names of the actions the user may press on a document, for its edit page and row menu. */
export async function availableActions(
  cms: EasyCMS,
  collection: string,
  id: ID,
  user: AuthUser,
  context?: RequestContext,
): Promise<string[]> {
  return (await documentActions(cms, collection, id, user, context)).actions
}

/**
 * The actions the user may press on a document, and why some of them can't run now (`disabled`,
 * shown greyed out with the reason): for its edit page and row menu.
 */
export async function documentActions(
  cms: EasyCMS,
  collection: string,
  id: ID,
  user: AuthUser,
  context?: RequestContext,
): Promise<{ actions: string[]; disabled: Record<string, string> }> {
  const actions = cms.config.collections.find((c) => c.slug === collection)?.actions ?? []
  const disabled: Record<string, string> = {}
  if (actions.length === 0) return { actions: [], disabled }
  const doc = await load(cms, collection, id, user, context)
  if (!doc) return { actions: [], disabled }
  const names: string[] = []
  for (const action of actions) {
    const places = placesOf(action)
    if (!places.includes('document') && !places.includes('row')) continue
    try {
      const args = { doc, user, cms, collection }
      if (await refusal(cms, action, args, context)) continue
      names.push(action.name)
      const why = action.disabled ? await action.disabled(args) : null
      if (typeof why === 'string' && why) disabled[action.name] = why
    } catch (error) {
      // A failing `when` or `access` hides the button.
      cms.logger.error(`Action ${collection}.${action.name}: ${errorText(error)}`, {
        error,
      })
    }
  }
  return { actions: names, disabled }
}

/** Checks a form's values against the action's `fields`; the clean values. */
export async function actionInput(
  action: Pick<CollectionAction | ListAction, 'fields'>,
  collection: string,
  input: unknown,
): Promise<Record<string, unknown>> {
  if (!action.fields?.length) return {}
  const raw =
    typeof input === 'object' && input !== null && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {}
  const { data, errors } = await validateFields(action.fields, raw, {
    operation: 'create',
    root: raw,
  })
  if (errors.length > 0) throw new ValidationError(collection, errors)
  return data
}

export interface RunActionOptions {
  user: AuthUser
  input?: unknown
  context?: RequestContext
}

/**
 * Runs an action on one document after checking who may, `when` and the form. Throws
 * `ForbiddenError`, `ActionError` (the action's own words) or a general failure.
 */
export async function runAction(
  cms: EasyCMS,
  collection: string,
  name: string,
  id: ID,
  options: RunActionOptions,
): Promise<ActionResult> {
  const action = actionOf(cms, collection, name)
  const input = await actionInput(action, collection, options.input)
  return runOn(cms, collection, action, id, input, options)
}

/** One document of `runAction` or a bulk operation, with the form already checked. */
export async function runOn(
  cms: EasyCMS,
  collection: string,
  action: CollectionAction,
  id: ID,
  input: Record<string, unknown>,
  options: { user: AuthUser; context?: RequestContext },
): Promise<ActionResult> {
  const { user, context } = options
  const doc = await load(cms, collection, id, user, context)
  if (!doc) throw new NotFoundError(collection, id)
  const args: ActionArgs = { doc, user, cms, collection }
  const why = await refusal(cms, action, args, context)
  if (why === 'forbidden') throw new ForbiddenError('You may not do this')
  if (why === 'not-applicable') throw new NotApplicableError()
  const blocked = action.disabled ? await action.disabled(args) : null
  if (typeof blocked === 'string' && blocked) throw new ActionError(blocked)
  let result: ActionResult | undefined
  try {
    result = (await action.run({ ...args, input })) ?? undefined
  } catch (error) {
    await cms.audit.record({
      action: `action.${action.name}`,
      target: collection,
      doc: id,
      user,
      detail: { input, error: (error as Error).message },
      ...(context ? { context } : {}),
    })
    if (error instanceof ActionError || error instanceof EasyCMSError) throw error
    cms.logger.error(`Action ${collection}.${action.name} on ${id}: ${errorText(error)}`, {
      error,
    })
    throw new EasyCMSError('The action failed: see the server log', 500)
  }
  const out: ActionResult = {
    ...(typeof result?.message === 'string' ? { message: result.message } : {}),
    ...(typeof result?.open === 'string' ? { open: result.open } : {}),
  }
  await cms.audit.record({
    action: `action.${action.name}`,
    target: collection,
    doc: id,
    user,
    detail: { input, ...out },
    ...(context ? { context } : {}),
  })
  return out
}

/** A bulk operation's action name for an action, after checking it may run in bulk. */
export function bulkActionName(cms: EasyCMS, collection: string, name: string): string {
  const action = actionOf(cms, collection, name)
  if (!placesOf(action).includes('bulk'))
    throw new QueryError(`The action "${name}" doesn't run on several documents`)
  return `${ACTION_PREFIX}${name}`
}

/** The collection's list action by name; a 404 when there is none. */
export function listActionOf(cms: EasyCMS, collection: string, name: string): ListAction {
  const config = cms.config.collections.find((c) => c.slug === collection)
  const action = config?.listActions?.find((a) => a.name === name)
  if (!action) throw new EasyCMSError(`"${collection}" has no list action "${name}"`, 404)
  return action
}

/** Why a list action can't run for this user, or `null` when it can. */
async function listRefusal(
  cms: EasyCMS,
  action: ListAction,
  args: ListActionArgs,
  context: RequestContext | undefined,
): Promise<'forbidden' | 'not-applicable' | null> {
  if (!(await roleAllows(cms, args.user, args.collection, action))) return 'forbidden'
  if (action.access) {
    if (!(await action.access(args))) return 'forbidden'
  } else {
    // The collection's update access without a document: a `where` means some documents.
    const config = cms.config.collections.find((c) => c.slug === args.collection)
    const update = await evaluateAccess(config?.access?.update, {
      user: args.user,
      ...(context ? { context } : {}),
    })
    if (update === false) return 'forbidden'
    if ((await cms.roles.allows(args.user, { collection: args.collection }, 'update')) === false)
      return 'forbidden'
  }
  if (action.when && !(await action.when(args))) return 'not-applicable'
  return null
}

/** The list actions the user may press now, for the list's header. */
export async function availableListActions(
  cms: EasyCMS,
  collection: string,
  user: AuthUser,
  context?: RequestContext,
): Promise<ListAction[]> {
  const actions = cms.config.collections.find((c) => c.slug === collection)?.listActions ?? []
  const out: ListAction[] = []
  for (const action of actions) {
    try {
      if (!(await listRefusal(cms, action, { user, cms, collection }, context))) out.push(action)
    } catch (error) {
      // A failing `when` or `access` hides the button.
      cms.logger.error(`List action ${collection}.${action.name}: ${errorText(error)}`, {
        error,
      })
    }
  }
  return out
}

export interface RunListActionOptions {
  user: AuthUser
  /** The list's filter when it was pressed. Default `{}`. */
  where?: Where
  input?: unknown
  context?: RequestContext
}

/**
 * Runs a list action once after checking who may, `when` and the form. Throws `ForbiddenError`,
 * `ActionError` (the action's own words) or a general failure.
 */
export async function runListAction(
  cms: EasyCMS,
  collection: string,
  name: string,
  options: RunListActionOptions,
): Promise<ActionResult> {
  const action = listActionOf(cms, collection, name)
  const { user, context } = options
  const where = options.where ?? {}
  if (typeof where !== 'object' || where === null || Array.isArray(where))
    throw new QueryError('where must be an object')
  const args: ListActionArgs = { user, cms, collection }
  const why = await listRefusal(cms, action, args, context)
  if (why === 'forbidden') throw new ForbiddenError('You may not do this')
  if (why === 'not-applicable') throw new ActionError('This doesn’t apply now')
  const input = await actionInput(action, collection, options.input)
  let result: ActionResult | undefined
  try {
    result = (await action.run({ ...args, where, input })) ?? undefined
  } catch (error) {
    await cms.audit.record({
      action: `action.${action.name}`,
      target: collection,
      user,
      detail: { where, input, error: (error as Error).message },
      ...(context ? { context } : {}),
    })
    if (error instanceof ActionError || error instanceof EasyCMSError) throw error
    cms.logger.error(`List action ${collection}.${action.name}: ${errorText(error)}`, {
      error,
    })
    throw new EasyCMSError('The action failed: see the server log', 500)
  }
  const out: ActionResult = {
    ...(typeof result?.message === 'string' ? { message: result.message } : {}),
    ...(typeof result?.open === 'string' ? { open: result.open } : {}),
  }
  await cms.audit.record({
    action: `action.${action.name}`,
    target: collection,
    user,
    detail: { where, input, ...out },
    ...(context ? { context } : {}),
  })
  return out
}
