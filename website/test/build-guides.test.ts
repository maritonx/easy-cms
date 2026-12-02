// The "Build a system" guides end with a template's whole config: it must be the template's file
// as it is (studio/src/templates), in both languages, so the guide never drifts from Studio.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const GUIDES = [
  ['build-a-crm', 'crm'],
  ['build-a-booking-system', 'booking'],
] as const

describe('"Build a system" guides', () => {
  for (const [page, template] of GUIDES)
    for (const lang of ['', 'th/'])
      it(`${lang}${page} ends with the ${template} template's config`, () => {
        // Windows checkouts may have \r\n line ends: compare the lines.
        const lines = (text: string) => text.replace(/\r\n/g, '\n')
        const markdown = lines(readFileSync(join(ROOT, `${lang}guide/${page}.md`), 'utf8'))
        const shown = new RegExp(
          `<!-- template: ${template} -->\\n\`\`\`ts\\n([\\s\\S]*?)\\n\`\`\``,
        ).exec(markdown)?.[1]
        assert.ok(shown, `no <!-- template: ${template} --> block`)
        const file = lines(
          readFileSync(join(ROOT, `../studio/src/templates/${template}.config.ts`), 'utf8'),
        )
        assert.equal(shown, file.trimEnd())
      })
})
