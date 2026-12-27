import { EasyCMSError } from '@easy-cms/core'
import type { JsonSchema } from './schema.js'

type Data = Record<string, unknown>

/**
 * Refuses arguments a tool doesn't have, naming them: ignoring them would answer a call that did
 * something else, or nothing, as if it had worked. Checks names, missing arguments, and that
 * objects are objects; the values themselves are checked by Easy CMS, as for every API.
 * `elsewhere` says, by path, which tool does what an unknown argument asks for.
 */
export function checkArguments(
  schema: JsonSchema,
  args: Data,
  elsewhere: Readonly<Record<string, string>> = {},
): void {
  const problems: string[] = []
  for (const name of (schema.required as string[] | undefined) ?? [])
    if (args[name] === undefined || args[name] === null) problems.push(`${name}: is required`)
  walk(schema, args, '', problems, elsewhere)
  if (problems.length > 0) throw new EasyCMSError(`Invalid arguments: ${problems.join('; ')}`, 400)
}

function walk(
  schema: JsonSchema,
  value: unknown,
  path: string,
  problems: string[],
  elsewhere: Readonly<Record<string, string>>,
): void {
  if (value === undefined || value === null) return
  if (schema.type === 'array') {
    if (Array.isArray(value) && schema.items)
      for (const [i, item] of value.entries())
        walk(schema.items as JsonSchema, item, `${path}[${i}]`, problems, elsewhere)
    return
  }
  // A row of blocks: the schema of its kind. An unknown kind is Easy CMS's to refuse.
  if (Array.isArray(schema.anyOf)) {
    const kind = (value as Data).blockType
    const block = (schema.anyOf as JsonSchema[]).find(
      (s) => (s.properties as Record<string, JsonSchema>).blockType?.const === kind,
    )
    if (block) walk(block, value, path, problems, elsewhere)
    return
  }
  if (schema.type !== 'object') return
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push(`${path}: must be an object`)
    return
  }
  if (schema.additionalProperties !== false) return
  const known = schema.properties as Record<string, JsonSchema>
  for (const [name, item] of Object.entries(value)) {
    const at = path ? `${path}.${name}` : name
    if (Object.hasOwn(known, name)) walk(known[name] as JsonSchema, item, at, problems, elsewhere)
    else if (Object.hasOwn(elsewhere, at)) problems.push(`${at}: ${elsewhere[at]}`)
    else
      problems.push(
        `${at}: unknown (${Object.keys(known).length ? `use: ${Object.keys(known).join(', ')}` : 'there are none'})`,
      )
  }
}
