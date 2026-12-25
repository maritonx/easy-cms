import type { AdminField } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import {
  errorTarget,
  fieldInputId,
  focusError,
  inEditedLocale,
  splitErrorPath,
} from '../app/src/lib/error-target'

describe('where an error summary link goes (#390)', () => {
  it('names a field input by its path', () => {
    expect(fieldInputId('email')).toBe('field-email')
    expect(fieldInputId('meta.title')).toBe('field-meta-title')
    expect(fieldInputId('items.0.name')).toBe('field-items-0-name')
  })

  it('goes to the heading input for the title on the edit page', () => {
    document.body.innerHTML = '<input id="doc-title"><input id="field-body">'
    expect(errorTarget(document, 'name', 'name')?.id).toBe('doc-title')
    expect(errorTarget(document, 'body', 'name')?.id).toBe('field-body')
  })

  it('goes to field-<path> for the title in a form of your own, which has no heading input', () => {
    // A collection with `useAsTitle: 'name'` and `edit.component`: the form draws Name itself.
    document.body.innerHTML = '<form><input id="field-name"><input id="field-email"></form>'
    expect(errorTarget(document, 'name', 'name')?.id).toBe('field-name')
    expect(errorTarget(document, 'name')?.id).toBe('field-name')
    expect(focusError(document, 'name', 'name')).toBe(true)
    expect(document.activeElement?.id).toBe('field-name')
    expect(focusError(document, 'missing')).toBe(false)
  })

  it('looks only inside the root it is given, e.g. a drawer over a page with the same ids', () => {
    document.body.innerHTML =
      '<input id="field-name" data-page><dialog><input id="field-name" data-drawer></dialog>'
    const dialog = document.querySelector('dialog') as HTMLDialogElement
    expect(errorTarget(dialog, 'name')?.hasAttribute('data-drawer')).toBe(true)
  })
})

describe('an error in another content language (#587)', () => {
  const title = { name: 'title', type: 'text', localized: true } as AdminField
  const fields = [
    title,
    { name: 'seo', type: 'group', fields: [title] },
    { name: 'links', type: 'array', fields: [title] },
    { name: 'body', type: 'blocks', blocks: [{ slug: 'hero', fields: [title] }] },
    { name: 'list', type: 'array', localized: true, fields: [{ name: 'th', type: 'text' }] },
    { name: 'map', type: 'group', fields: [{ name: 'th', type: 'text' }] },
  ] as AdminField[]
  it.each([
    ['title.th', 'title', 'th'],
    ['seo.title.th', 'seo.title', 'th'],
    ['links.0.title.th', 'links.0.title', 'th'],
    ['body.1.title.th', 'body.1.title', 'th'],
    ['list.en.0.th', 'list.0.th', 'en'],
    // The language being edited has no locale in its path; nor has a field named like one.
    ['title', 'title', null],
    ['list.0.th', 'list.0.th', null],
    ['map.th', 'map.th', null],
  ])('%s', (error, path, locale) => {
    expect(splitErrorPath(fields, error, ['en', 'th'])).toEqual({ path, locale })
  })
})

describe('what a scheduled document lacks, while another language is edited', () => {
  const title = { name: 'title', type: 'text', localized: true } as AdminField
  const fields = [
    title,
    { name: 'sku', type: 'text' },
    { name: 'links', type: 'array', fields: [title] },
  ] as AdminField[]
  const seen = (path: string, to: string) => inEditedLocale(fields, path, ['en', 'th'], 'en', to)
  it.each([
    ['title', 'title.en'],
    ['title.th', 'title'],
    ['links.0.title', 'links.0.title.en'],
    ['sku', 'sku'],
  ])('%s is %s in Thai, and itself in English', (path, thai) => {
    expect(seen(path, 'th')).toBe(thai)
    expect(seen(path, 'en')).toBe(path)
  })
})
