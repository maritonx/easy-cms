// Copies Studio's templates into create-easy-cms (`--template`): each one's config, name,
// description and sample documents, and Studio's seeder. One source: studio/src/templates.
//   pnpm --filter create-easy-cms sync:templates
// test/templates.test.ts fails when src/studio-templates.json is behind Studio.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const studio = join(import.meta.dirname, '..', '..', '..', 'studio', 'src')
/** A file of Studio's, with \n line ends whatever the checkout has (CRLF on Windows). */
const studioFile = (...path: string[]) =>
  readFileSync(join(studio, ...path), 'utf8').replace(/\r\n/g, '\n')

export interface StudioTemplate {
  readonly id: string
  readonly name: string
  readonly description: string
  /** easy-cms.config.ts */
  readonly config: string
  /** Sample documents per collection (studio/src/templates/samples.ts). */
  readonly samples: Readonly<Record<string, readonly unknown[]>>
}

export interface StudioTemplates {
  /** studio/src/runtime/seed.ts: makes the sample documents. */
  readonly seeder: string
  readonly templates: readonly StudioTemplate[]
}

export async function readStudioTemplates(): Promise<StudioTemplates> {
  const index = studioFile('templates', 'index.ts')
  // `import crm from './crm.config.ts?raw'`: the file of each config.
  const files = new Map(
    [...index.matchAll(/^import (\w+) from '\.\/([\w.-]+)\?raw'$/gm)].map((m) => [m[1], m[2]]),
  )
  const { SAMPLES } = (await import(
    pathToFileURL(join(studio, 'templates', 'samples.ts')).href
  )) as { SAMPLES: Record<string, Record<string, unknown[]>> }
  const templates: StudioTemplate[] = []
  // Each entry of TEMPLATES, in the order the Templates dialog shows them.
  for (const [entry] of index.matchAll(/\{\s*id: '[^']+',[\s\S]*?code: \w+,\s*\}/g)) {
    const field = (name: string) => {
      const value = new RegExp(`${name}: (?:'([^']*)'|(\\w+))`).exec(entry)
      if (!value) throw new Error(`no ${name} in ${entry}`)
      return (value[1] ?? value[2]) as string
    }
    const id = field('id')
    const file = files.get(field('code'))
    if (!file) throw new Error(`no import for the ${id} template's code`)
    templates.push({
      id,
      name: field('name'),
      description: field('description'),
      config: studioFile('templates', file),
      samples: SAMPLES[id] ?? {},
    })
  }
  if (templates.length === 0) throw new Error('found no templates in studio/src/templates/index.ts')
  return { seeder: studioFile('runtime', 'seed.ts'), templates }
}

export const OUTPUT = join(import.meta.dirname, '..', 'src', 'studio-templates.json')

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const templates = await readStudioTemplates()
  writeFileSync(OUTPUT, `${JSON.stringify(templates, null, 2)}\n`)
  // As the repository formats JSON, so lint passes.
  execFileSync('pnpm', ['exec', 'biome', 'format', '--write', OUTPUT], { stdio: 'ignore' })
  console.log(`Wrote ${templates.templates.length} templates to ${OUTPUT}`)
}
