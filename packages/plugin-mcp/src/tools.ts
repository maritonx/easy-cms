import type {
  AuthUser,
  CollectionConfig,
  EasyCMS,
  Field,
  GlobalConfig,
  ID,
  RequestContext,
  ScheduledPublish,
  Where,
} from '@easy-cms/core'
import { EasyCMSError } from '@easy-cms/core'
import { INTERNAL_COLLECTIONS, keyAllows } from '@easy-cms/core/internal'
import { checkArguments } from './arguments.js'
import { EXAMPLE_TIME, type JsonSchema, objectSchema, prepareInput } from './schema.js'

type Data = Record<string, unknown>
type Operation = 'read' | 'create' | 'update' | 'delete' | 'publish'

/** What a client may tell the person, or ask them first, before it runs a tool. */
interface ToolAnnotations {
  /** Changes nothing. */
  readonly readOnlyHint: boolean
  /** May change what visitors see, or lose something. */
  readonly destructiveHint: boolean
  /** Talks to other systems. */
  readonly openWorldHint: boolean
}

export interface Tool {
  readonly name: string
  readonly description: string
  readonly inputSchema: JsonSchema
  readonly annotations: ToolAnnotations
  /** What it doesn't take, by path, and the tool that does it. */
  readonly elsewhere?: Readonly<Record<string, string>>
  run(args: Data): Promise<unknown>
  /** What the answer of `run` doesn't show, for the assistant; read after it. */
  note?(args: Data): Promise<string | undefined>
}

export interface ToolOptions {
  /** Collections to offer (default: all the key may use). */
  readonly collections?: readonly string[]
  /** Globals to offer (default: all the key may use). */
  readonly globals?: readonly string[]
}

/** Collections an assistant never gets, whatever a key says. */
export const NEVER: ReadonlySet<string> = new Set(['users', 'api-keys'])
const MAX_LIMIT = 100
/** Set by Easy CMS from the file, never given. */
const FILE_FIELDS = new Set(
  'filename originalName mimeType filesize width height sizes private'.split(' '),
)

const hints = (readOnlyHint: boolean, destructiveHint: boolean): ToolAnnotations => ({
  readOnlyHint,
  destructiveHint,
  openWorldHint: false,
})
const READS = hints(true, false)
/** Adds something, or changes only a draft. */
const ADDS = hints(false, false)
const CHANGES = hints(false, true)

const id = { type: ['integer', 'string'], description: 'Document id' }
const localeProp = (cms: EasyCMS, writes: boolean): JsonSchema => {
  const localization = cms.config.localization
  if (!localization) return {}
  const { locales, defaultLocale, fallback } = localization
  const each = locales.map((l) => `"${l}": …`).join(', ')
  return {
    locale: {
      type: 'string',
      enum: [...locales, 'all'],
      description: writes
        ? `Language the values are in (default ${defaultLocale}); with "all", fields that have one value per language take { ${each} }`
        : `Content language (default ${defaultLocale})${fallback ? `; a value it doesn't have comes back in ${defaultLocale}` : ''}; "all" returns every language as { ${each} }`,
    },
  }
}

/** A time without its zone would be read in the server's, which the assistant can't know. */
function checkTime(at: unknown): string {
  const text = String(at)
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:?\d{2}.*(Z|[+-]\d{2}:?\d{2})$/i.test(text))
    throw new EasyCMSError(
      `Invalid arguments: at: must be an ISO 8601 time with its time zone, e.g. ${EXAMPLE_TIME}`,
      400,
    )
  return text
}

/** The forms of a state machine's transitions, as one object: which field is for which. */
function transitionInput(
  transitions: Readonly<Record<string, { readonly fields?: readonly Field[] }>>,
): JsonSchema {
  const uses: Record<string, { schemas: JsonSchema[]; of: string[] }> = {}
  for (const [name, { fields = [] }] of Object.entries(transitions)) {
    const schema = objectSchema(fields, true)
    const required = new Set(schema.required as string[] | undefined)
    for (const [field, own] of Object.entries(schema.properties as Record<string, JsonSchema>)) {
      uses[field] ??= { schemas: [], of: [] }
      uses[field].schemas.push(own)
      uses[field].of.push(`${name}${required.has(field) ? ' (required)' : ''}`)
    }
  }
  if (Object.keys(uses).length === 0) return {}
  const properties = Object.fromEntries(
    Object.entries(uses).map(([field, { schemas, of }]) => {
      // Fields that differ between transitions keep only their description.
      const same = schemas.every((s) => JSON.stringify(s) === JSON.stringify(schemas[0]))
      const about = [...new Set(schemas.map((s) => s.description).filter(Boolean))].join(' / ')
      return [
        field,
        {
          ...(same ? schemas[0] : {}),
          description: `${about ? `${about}. ` : ''}For ${of.join(', ')}`,
        },
      ]
    }),
  )
  return { input: { ...obj(properties), description: "Values of the transition's form" } }
}

const obj = (properties: JsonSchema, required: string[] = []): JsonSchema => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
})

/**
 * The tools a user (normally an API key) may use: one per collection or global and operation,
 * only where the key allows it. Access rules are applied again on every call.
 */
export function buildTools(
  cms: EasyCMS,
  user: AuthUser,
  options: ToolOptions = {},
  context: RequestContext = {},
): Tool[] {
  const access = { user, context, overrideAccess: false } as const
  const may = (target: { collection: string } | { global: string }, op: Operation) =>
    keyAllows(user, target, op)
  const tools: Tool[] = []
  const locale = localeProp(cms, false)
  const writeLocale = localeProp(cms, true)
  const pickLocale = (args: Data) =>
    typeof args.locale === 'string' ? { locale: args.locale } : {}

  const collections = cms.config.collections.filter(
    (c) =>
      !NEVER.has(c.slug) &&
      !INTERNAL_COLLECTIONS.has(c.slug) &&
      (!options.collections || options.collections.includes(c.slug)),
  )

  for (const c of collections) {
    const slug = c.slug
    const target = { collection: slug }
    const name = label(slug, c.labels?.plural)
    const drafts = c.drafts === true
    // The state of a state machine changes only through `transition_<slug>` (ADR-0076).
    const stateField = c.stateMachine ? (c.stateMachine.field ?? 'state') : undefined
    const writable = c.fields.filter(
      (f) => f.name !== stateField && !(slug === 'media' && FILE_FIELDS.has(f.name)),
    )

    const elsewhere = {
      ...(drafts ? { 'data.status': `can't be set here; publish_${slug} does it` } : {}),
      ...(stateField
        ? { [`data.${stateField}`]: `can't be set here; transition_${slug} does it` }
        : {}),
    }

    if (may(target, 'read')) {
      tools.push({
        name: `find_${slug}`,
        description: `List ${name}. Filter with where, e.g. { "title": { "like": "news" } } (operators: equals, not_equals, in, not_in, gt, gte, lt, lte, like, exists; combine with and/or).${drafts ? ' Includes drafts.' : ''}`,
        annotations: READS,
        inputSchema: obj({
          where: { type: 'object', description: 'Filter' },
          sort: {
            type: 'string',
            description: 'Field to sort by; prefix with - for descending, e.g. -createdAt',
          },
          limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: 'Default 10' },
          page: { type: 'integer', minimum: 1 },
          ...locale,
        }),
        run: async (args) =>
          cms.find(slug, {
            ...access,
            draft: true,
            depth: 0,
            ...(args.where ? { where: args.where as Where } : {}),
            ...(typeof args.sort === 'string' ? { sort: args.sort } : {}),
            limit: Math.min(MAX_LIMIT, Math.max(1, Number(args.limit ?? 10))),
            page: Math.max(1, Number(args.page ?? 1)),
            ...pickLocale(args),
          }),
      })
      tools.push({
        name: `get_${slug}`,
        description: `Read one ${name} document by id, with its relationships.`,
        annotations: READS,
        inputSchema: obj({ id, ...locale }, ['id']),
        run: async (args) => {
          const doc = await cms.findById(slug, args.id as ID, {
            ...access,
            draft: true,
            depth: 1,
            ...pickLocale(args),
          })
          if (!doc) throw new EasyCMSError(`No ${slug} document with id ${String(args.id)}`, 404)
          return doc
        },
      })
    }

    if (slug !== 'media' && may(target, 'create')) {
      tools.push({
        name: `create_${slug}`,
        description: `Create a ${name} document.${drafts ? ` It is saved as a draft; call publish_${slug} to put it live.` : ''}`,
        annotations: ADDS,
        inputSchema: obj({ data: objectSchema(writable, !drafts), ...writeLocale }, ['data']),
        elsewhere,
        run: async (args) =>
          cms.create(slug, asDraft(c, prepareInput(c.fields, (args.data ?? {}) as Data)), {
            ...access,
            depth: 0,
            ...pickLocale(args),
          }),
      })
    }

    if (may(target, 'update')) {
      tools.push({
        name: `update_${slug}`,
        description: `Change fields of a ${name} document; fields left out stay as they are.${drafts ? (c.versions ? ` Changes are saved as a draft and the live version stays; call publish_${slug} to put them live.` : ` Changes are saved as a draft: a published document goes off the site until you call publish_${slug}.`) : ''}`,
        annotations: drafts && c.versions ? ADDS : CHANGES,
        inputSchema: obj({ id, data: objectSchema(writable, false), ...writeLocale }, [
          'id',
          'data',
        ]),
        elsewhere,
        run: async (args) =>
          cms.update(
            slug,
            args.id as ID,
            asDraft(c, prepareInput(c.fields, (args.data ?? {}) as Data)),
            { ...access, depth: 0, ...pickLocale(args) },
          ),
        ...(drafts && c.versions
          ? {
              note: async (args) =>
                stillLive(
                  await cms.findById(slug, args.id as ID, { depth: 0, overrideAccess: true }),
                  may(target, 'publish') ? `publish_${slug}` : undefined,
                ),
            }
          : {}),
      })
    }

    // A state machine (ADR-0076): its transitions, with the same rules as the admin's buttons.
    if (c.stateMachine && may(target, 'update')) {
      const transitions = c.stateMachine.transitions
      const field = c.stateMachine.field ?? 'state'
      tools.push({
        name: `transition_${slug}`,
        description: `Move a ${name} document to another state (its \`${field}\` field changes only this way). Transitions: ${Object.entries(
          transitions,
        )
          .map(([t, def]) => {
            const from = typeof def.from === 'string' ? def.from : def.from.join(' or ')
            const asks = def.fields?.length
              ? ` (input: ${def.fields.map((f) => f.name).join(', ')})`
              : ''
            return `${t}: ${from} → ${def.to}${asks}`
          })
          .join('; ')}.`,
        annotations: CHANGES,
        inputSchema: obj(
          {
            id,
            transition: { type: 'string', enum: Object.keys(transitions) },
            ...transitionInput(transitions),
          },
          ['id', 'transition'],
        ),
        run: async (args) => {
          const name = String(args.transition)
          const fields = Object.hasOwn(transitions, name) ? transitions[name]?.fields : undefined
          const input = (args.input ?? {}) as Data
          if (Object.hasOwn(transitions, name))
            checkArguments(obj({ input: objectSchema(fields ?? [], false) }), { input })
          return cms.transition(slug, args.id as ID, name, {
            user,
            context,
            overrideAccess: false,
            ...(args.input ? { input: prepareInput(fields ?? [], input) } : {}),
          })
        },
        // The document doesn't hold the input; its history does.
        note: async (args) => {
          const input = (args.input ?? {}) as Data
          const typed = Object.keys(input).length ? ` with ${JSON.stringify(input)}` : ''
          return `The transition "${String(args.transition)}" is saved in the document's history${typed}.`
        },
      })
    }

    if (may(target, 'delete')) {
      tools.push({
        name: `delete_${slug}`,
        description: `Delete a ${name} document. This cannot be undone.`,
        annotations: CHANGES,
        inputSchema: obj({ id }, ['id']),
        run: async (args) => cms.delete(slug, args.id as ID, access),
      })
    }

    if (drafts && may(target, 'publish')) {
      tools.push({
        name: `publish_${slug}`,
        description: `Publish a ${name} document (with its latest draft), so the site shows it.`,
        annotations: CHANGES,
        inputSchema: obj({ id }, ['id']),
        run: async (args) =>
          cms.update(slug, args.id as ID, { status: 'published' }, { ...access, depth: 0 }),
      })
      tools.push({
        name: `unpublish_${slug}`,
        description: `Take a ${name} document off the site.`,
        annotations: CHANGES,
        inputSchema: obj({ id }, ['id']),
        run: async (args) => cms.unpublish(slug, args.id as ID, { ...access, depth: 0 }),
      })
      if (c.schedule) {
        tools.push({
          name: `schedule_${slug}`,
          description: `Publish or unpublish a ${name} document at a later time. Replaces the time already set for the same action. Answers with the document's id and the job's; list_schedule_${slug} shows what is set and cancel_schedule_${slug} takes it away.`,
          annotations: CHANGES,
          inputSchema: obj(
            {
              id,
              action: { type: 'string', enum: ['publish', 'unpublish'] },
              at: {
                type: 'string',
                format: 'date-time',
                description: `ISO 8601 time with its time zone, e.g. ${EXAMPLE_TIME}`,
              },
            },
            ['id', 'action', 'at'],
          ),
          run: async (args) =>
            scheduled(
              slug,
              args.id,
              await cms.schedule(
                slug,
                args.id as ID,
                { action: args.action as 'publish' | 'unpublish', at: checkTime(args.at) },
                access,
              ),
            ),
        })
        // Not `find_schedule_`: a collection named `schedule_posts` would have that tool too.
        tools.push({
          name: `list_schedule_${slug}`,
          description: `List the publish and unpublish times set for a ${name} document that haven't come yet, soonest first.`,
          annotations: READS,
          inputSchema: obj({ id }, ['id']),
          run: async (args) =>
            (await cms.findSchedule(slug, args.id as ID, access)).map((job) =>
              scheduled(slug, args.id, job),
            ),
        })
        tools.push({
          name: `cancel_schedule_${slug}`,
          description: `Cancel a publish or unpublish time set for a ${name} document. The document itself stays as it is.`,
          annotations: CHANGES,
          inputSchema: obj(
            {
              id,
              job: {
                type: ['integer', 'string'],
                description: `The job, from schedule_${slug} or list_schedule_${slug}`,
              },
            },
            ['id', 'job'],
          ),
          run: async (args) => {
            const jobs = await cms.findSchedule(slug, args.id as ID, access)
            const job = jobs.find((j) => String(j.id) === String(args.job))
            if (!job)
              throw new EasyCMSError(
                `No job ${String(args.job)} is waiting for ${slug} ${String(args.id)}; list_schedule_${slug} shows those that are`,
                404,
              )
            await cms.cancelSchedule(slug, args.id as ID, job.id, access)
            return { ...scheduled(slug, args.id, job), state: 'cancelled' }
          },
        })
      }
    }
  }

  // Uploads: the file as base64 (URLs are not fetched, so the server never calls addresses it is given).
  const mediaFields = (cms.config.collections.find((c) => c.slug === 'media')?.fields ?? []).filter(
    (f) => !FILE_FIELDS.has(f.name),
  )
  if (
    cms.config.collections.some((c) => c.slug === 'media') &&
    (!options.collections || options.collections.includes('media')) &&
    may({ collection: 'media' }, 'create')
  ) {
    tools.push({
      name: 'upload_media',
      description: `Upload a file to the media library (at most ${cms.config.upload.maxFileSize} bytes; ${acceptedTypes(cms)}). Returns the media document; use its id in upload fields.`,
      annotations: ADDS,
      inputSchema: obj(
        {
          filename: { type: 'string', description: 'e.g. cover.jpg' },
          base64: { type: 'string', description: 'The file, base64-encoded' },
          data: objectSchema(mediaFields, true),
          ...writeLocale,
        },
        ['filename', 'base64'],
      ),
      run: async (args) => {
        return cms.upload(
          { data: fromBase64(args.base64), name: String(args.filename) },
          prepareInput(mediaFields, (args.data ?? {}) as Data),
          { ...access, depth: 0, ...pickLocale(args) },
        )
      },
    })
  }

  for (const g of cms.config.globals) {
    if (options.globals && !options.globals.includes(g.slug)) continue
    const slug = g.slug
    const target = { global: slug }
    const name = label(slug, g.label)
    const drafts = g.drafts === true
    if (may(target, 'read')) {
      tools.push({
        name: `get_global_${slug}`,
        description: `Read the ${name} settings.`,
        annotations: READS,
        inputSchema: obj({ ...locale }),
        run: async (args) =>
          cms.findGlobal(slug, { ...access, draft: true, depth: 1, ...pickLocale(args) }),
      })
    }
    if (may(target, 'update')) {
      tools.push({
        name: `update_global_${slug}`,
        description: `Change the ${name} settings; fields left out stay as they are.${drafts ? (g.versions ? ` Saved as a draft and the live settings stay; call publish_global_${slug} to put it live.` : ` Saved as a draft: published settings go off the site until you call publish_global_${slug}.`) : ''}`,
        annotations: drafts && g.versions ? ADDS : CHANGES,
        inputSchema: obj({ data: objectSchema(g.fields, false), ...writeLocale }, ['data']),
        ...(drafts
          ? { elsewhere: { 'data.status': `can't be set here; publish_global_${slug} does it` } }
          : {}),
        run: async (args) =>
          cms.updateGlobal(slug, asDraft(g, prepareInput(g.fields, (args.data ?? {}) as Data)), {
            ...access,
            depth: 0,
            ...pickLocale(args),
          }),
        ...(drafts && g.versions
          ? {
              note: async () =>
                stillLive(
                  await cms.findGlobal(slug, { user, context, depth: 0, overrideAccess: true }),
                  may(target, 'publish') ? `publish_global_${slug}` : undefined,
                ),
            }
          : {}),
      })
    }
    if (drafts && may(target, 'publish')) {
      tools.push({
        name: `publish_global_${slug}`,
        description: `Publish the ${name} settings.`,
        annotations: CHANGES,
        inputSchema: obj({}),
        run: async () => cms.updateGlobal(slug, { status: 'published' }, { ...access, depth: 0 }),
      })
    }
  }
  // Every tool refuses arguments it doesn't have.
  return tools.map((tool) => ({
    ...tool,
    run: async (args) => {
      checkArguments(tool.inputSchema, args, tool.elsewhere)
      return tool.run(args)
    },
  }))
}

/**
 * An update answers with the draft it saved, `status: "draft"`, which reads as if a published page
 * went off the site. `live` is what visitors get.
 */
function stillLive(live: unknown, publish: string | undefined): string | undefined {
  if ((live as Data | null)?.status !== 'published') return undefined
  return `Saved as a draft. The published version is still on the site, without these changes; ${
    publish ? `${publish} puts them live` : 'someone who may publish has to put them live'
  }.`
}

/** A job with `id` for the document, as in every tool, and its own as `job`. */
function scheduled(collection: string, doc: unknown, { id: job, ...rest }: ScheduledPublish) {
  return { collection, id: doc, job, ...rest }
}

/** The file types `upload_media` takes. `image/*` leaves out SVG, which can carry scripts. */
function acceptedTypes(cms: EasyCMS): string {
  const types = cms.config.upload.mimeTypes
  const svg = types.includes('image/*') && !types.includes('image/svg+xml') ? ', but not SVG' : ''
  return `${types.join(', ')}${svg}`
}

/** The bytes of a file. `Buffer.from` skips what isn't base64, which stores a broken file. */
function fromBase64(value: unknown): Uint8Array {
  const text = typeof value === 'string' ? value.replace(/\s+/g, '') : ''
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(text))
    throw new EasyCMSError(
      'Invalid arguments: base64: must be the file as base64, without a "data:" prefix',
      400,
    )
  return new Uint8Array(Buffer.from(text, 'base64'))
}

/** Collections with drafts are always saved as drafts; publishing is its own tool. */
function asDraft(container: CollectionConfig | GlobalConfig, data: Data): Data {
  if (!container.drafts) return data
  const { status: _status, ...rest } = data
  return { ...rest, status: 'draft' }
}

/** How tools name a collection or global, e.g. `Posts (posts)`. */
function label(slug: string, value: unknown): string {
  const text = typeof value === 'string' ? value : (value as { en?: string } | undefined)?.en
  return text ? `${text} (${slug})` : `"${slug}"`
}
