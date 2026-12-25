import { describe, expect, it } from 'vitest'
import { validateFields } from '../src/document.js'
import type { Field } from '../src/fields.js'

// `previous` (upkeep of a published document): what is empty already may stay empty.

const text = { name: 'title', type: 'text', required: true } as const
const localization = { locales: ['en', 'th'], defaultLocale: 'en', fallback: true }

const missing = async (fields: readonly Field[], data: object, previous?: object) =>
  (
    await validateFields(fields, data as never, {
      operation: 'update',
      root: data as never,
      localization,
      ...(previous ? { previous } : {}),
    })
  ).errors.map((e) => e.field)

describe('validateFields with `previous`', () => {
  it('lets a required field stay empty, not become empty', async () => {
    expect(await missing([text], { title: null })).toEqual(['title'])
    expect(await missing([text], { title: null }, { title: null })).toEqual([])
    // Added to the config after the document was saved.
    expect(await missing([text], {}, { id: 1 })).toEqual([])
    expect(await missing([text], { title: '' }, { title: 'A' })).toEqual(['title'])
  })

  it('looks at the written locale of a localized field', async () => {
    const fields = [{ ...text, localized: true }]
    const thai = { title: { en: null, th: 'ก' } }
    expect(await missing(fields, thai)).toEqual(['title'])
    expect(await missing(fields, thai, thai)).toEqual([])
    expect(await missing(fields, thai, { title: { en: 'A', th: 'ก' } })).toEqual(['title'])
  })

  it('goes into groups', async () => {
    const fields: Field[] = [{ name: 'seo', type: 'group', fields: [text] }]
    expect(await missing(fields, { seo: {} }, { seo: null })).toEqual([])
    expect(await missing(fields, { seo: {} }, { seo: { title: 'A' } })).toEqual(['seo.title'])
  })

  it.each([
    ['array', { type: 'array', fields: [text] }, {}],
    ['blocks', { type: 'blocks', blocks: [{ slug: 'b', fields: [text] }] }, { blockType: 'b' }],
  ])('finds the rows of %s by id, and asks new rows for everything', async (_, type, extra) => {
    const fields = [{ name: 'rows', ...type }] as unknown as Field[]
    const row = (id: string | undefined, title: string | null) => ({ id, title, ...extra })
    const before = { rows: [row('a', 'A'), row('b', null)] }
    expect(await missing(fields, { rows: [row('b', null), row('a', 'A')] }, before)).toEqual([])
    expect(await missing(fields, { rows: [row('b', null), row('a', null)] }, before)).toEqual([
      'rows.1.title',
    ])
    expect(await missing(fields, { rows: [...before.rows, row(undefined, null)] }, before)).toEqual(
      ['rows.2.title'],
    )
  })

  it('finds blocks inside rich text by id', async () => {
    const fields = [
      { name: 'body', type: 'richText', blocks: [{ slug: 'b', fields: [text] }] },
    ] as unknown as Field[]
    const body = (title: string | null) => ({
      body: {
        type: 'doc',
        content: [{ type: 'block', attrs: { id: 'x', blockType: 'b', fields: { title } } }],
      },
    })
    expect(await missing(fields, body(null))).toEqual(['body.x.title'])
    expect(await missing(fields, body(null), body(null))).toEqual([])
    expect(await missing(fields, body(null), body('A'))).toEqual(['body.x.title'])
  })

  it('treats an empty list short of `minRows` the same', async () => {
    const fields: Field[] = [{ name: 'rows', type: 'array', minRows: 1, fields: [] }]
    expect(await missing(fields, { rows: [] })).toEqual(['rows'])
    expect(await missing(fields, { rows: [] }, { rows: [] })).toEqual([])
    expect(await missing(fields, { rows: [] }, { rows: [{ id: 'a' }] })).toEqual(['rows'])
  })
})
