/**
 * Studio's templates for `--template`: the config of each, and an `easy-cms/seed.ts` with its
 * sample documents. studio-templates.json is copied from Studio (scripts/sync-studio-templates.ts).
 */
import data from './studio-templates.json' with { type: 'json' }

export interface Template {
  /** As in Studio's links: `?template=crm`. */
  readonly id: string
  readonly name: string
  readonly description: string
  /** easy-cms.config.ts */
  readonly config: string
  readonly samples: Readonly<Record<string, readonly unknown[]>>
}

export const TEMPLATES: readonly Template[] = data.templates

export function findTemplate(id: string): Template | undefined {
  return TEMPLATES.find((template) => template.id === id)
}

/** For `--template` with no or an unknown id: one line each. */
export function templateList(): string {
  const width = Math.max(...TEMPLATES.map((t) => t.id.length))
  return TEMPLATES.map((t) => `  ${t.id.padEnd(width)}  ${t.description}`).join('\n')
}

/** Studio's seeder, without the import that the seed file has at its top. */
const SEEDER_IMPORT = "import type { Field } from '@easy-cms/core'\n"

/**
 * `easy-cms/seed.ts` for a template, which `easy-cms seed` runs: a user for each role that has
 * none, then the template's sample documents in the collections that are empty.
 */
export function seedFile(template: Template): string {
  if (!data.seeder.includes(SEEDER_IMPORT))
    throw new Error(`Studio's seeder no longer starts with ${SEEDER_IMPORT}`)
  const seeder = data.seeder.replace(SEEDER_IMPORT, '').trimStart()
  return `// The sample data of Easy CMS Studio's ${template.name} template: \`easy-cms seed\` runs it.
// Collections that have documents already are left as they are, so running it again adds nothing.
// It adds a user for each role in auth.roles that has none: <role>@example.com, with the password
// in EASY_CMS_ADMIN_PASSWORD, else a new one it prints.
import { randomBytes } from 'node:crypto'
import type { EasyCMS, Field } from '@easy-cms/core'

const SAMPLES: Samples = ${JSON.stringify(template.samples, null, 2)}

export default async (cms: EasyCMS) => {
  const password = process.env.EASY_CMS_ADMIN_PASSWORD || randomBytes(12).toString('base64url')
  const users: string[] = []
  for (const role of cms.config.auth.roles) {
    if ((await cms.count('users', { where: { role: { equals: role } } })) > 0) continue
    const email = \`\${role}@example.com\`
    await cms.create('users', { email, password, role })
    users.push(email)
  }
  if (users.length > 0)
    console.log(
      \`Sign in as \${users.join(', ')} with \${process.env.EASY_CMS_ADMIN_PASSWORD ? 'the password in EASY_CMS_ADMIN_PASSWORD' : \`the password \${password}\`}\`,
    )
  const collections = cms.config.collections.filter((c) => c.slug in SAMPLES)
  const { created, problems } = await seed(cms as never, collections, SAMPLES)
  console.log(\`Added \${created} sample documents.\`)
  for (const problem of problems) console.warn(\`Sample documents: \${problem}\`)
}

// What follows is Studio's seeder (studio/src/runtime/seed.ts in the Easy CMS repository).

${seeder}`
}
