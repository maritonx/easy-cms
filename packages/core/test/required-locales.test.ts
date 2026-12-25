import { describe, expect, it } from 'vitest'
import type { Config, RequiredLocales } from '../src/config.js'
import { validateFields } from '../src/document.js'
import type { Field } from '../src/fields.js'
import { resolveConfig } from '../src/resolve-config.js'
import { baseConfig } from './helpers.js'

// `requiredLocales` (#587): the locales a localized `required` field is asked for.

const localization = { locales: ['en', 'th', 'ja'], defaultLocale: 'en', fallback: true }
const title = { name: 'title', type: 'text', required: true, localized: true } as const

async function check(
  fields: readonly Field[],
  data: object,
  locale: string,
  requiredLocales?: RequiredLocales,
  previous?: object,
) {
  const passed: string[] = []
  const { errors } = await validateFields(fields, data as never, {
    operation: 'update',
    root: data as never,
    localization,
    locale,
    onDefaultMissing: (path) => passed.push(path),
    ...(requiredLocales ? { requiredLocales } : {}),
    ...(previous ? { previous } : {}),
  })
  return { errors: errors.map((e) => e.field), passed }
}

describe('validateFields with `requiredLocales`', () => {
  const thai = { title: { th: 'ก' } }

  it.each([undefined, 'written'] as const)('%s asks for the written locale only', async (value) => {
    expect(await check([title], thai, 'th', value)).toEqual({ errors: [], passed: ['title'] })
    expect(await check([title], thai, 'ja', value)).toEqual({
      errors: ['title'],
      passed: ['title'],
    })
    expect(await check([title], thai, 'en', value)).toEqual({ errors: ['title'], passed: [] })
  })

  it('default asks for the default locale, whichever is written', async () => {
    expect((await check([title], thai, 'th', 'default')).errors).toEqual(['title.en'])
    expect((await check([title], thai, 'en', 'default')).errors).toEqual(['title'])
    for (const locale of localization.locales)
      expect((await check([title], { title: { en: 'A' } }, locale, 'default')).errors).toEqual([])
  })

  it('all asks for every locale', async () => {
    expect((await check([title], thai, 'th', 'all')).errors).toEqual(['title.en', 'title.ja'])
    expect(
      (await check([title], { title: { en: 'A', th: 'B', ja: 'C' } }, 'th', 'all')).errors,
    ).toEqual([])
  })

  it('goes into groups and rows, and leaves hidden fields out', async () => {
    const fields: Field[] = [
      { name: 'seo', type: 'group', fields: [title] },
      { name: 'links', type: 'array', fields: [title] },
      { ...title, name: 'hidden', admin: { condition: { field: 'show', equals: true } } } as Field,
    ]
    const data = { seo: thai, links: [thai] }
    const at = ['seo.title', 'links.0.title']
    expect((await check(fields, data, 'th', 'default')).errors).toEqual(at.map((p) => `${p}.en`))
    expect((await check(fields, data, 'th')).passed).toEqual(at)
  })

  it('lets upkeep leave what is empty already, in any locale', async () => {
    expect((await check([title], thai, 'en', 'all', thai)).errors).toEqual([])
    expect(await check([title], thai, 'th', undefined, thai)).toEqual({ errors: [], passed: [] })
    expect(
      (await check([title], thai, 'th', 'default', { title: { en: 'A', th: 'B' } })).errors,
    ).toEqual(['title.en'])
  })
})

describe('the config', () => {
  const resolve = (extra: Partial<Config>) => resolveConfig(baseConfig(extra))
  const locales = { locales: ['en', 'th'] }

  it('keeps an unset option unset, so 1.x can warn', async () => {
    expect((await resolve({ localization: locales })).localization).not.toHaveProperty(
      'requiredLocales',
    )
    expect(
      (await resolve({ localization: { ...locales, requiredLocales: 'all' } })).localization,
    ).toMatchObject({ requiredLocales: 'all' })
  })

  it('refuses another value, and the option without localization', async () => {
    await expect(
      resolve({ localization: { ...locales, requiredLocales: ['en'] as never } }),
    ).rejects.toThrow(/localization\.requiredLocales.*must be 'default', 'all' or 'written'/)
    const posts = { slug: 'posts', fields: [title], requiredLocales: 'some' as never }
    await expect(resolve({ localization: locales, collections: [posts] })).rejects.toThrow(
      /collections\[\d+\]\.requiredLocales/,
    )
    await expect(
      resolve({ globals: [{ slug: 'site', fields: [], requiredLocales: 'all' }] }),
    ).rejects.toThrow(/globals\[\d+\]\.requiredLocales.*needs `localization`/)
  })
})
