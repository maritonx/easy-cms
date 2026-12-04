import { describe, expect, it } from 'vitest'
import { errorTarget, fieldInputId, focusError } from '../app/src/lib/error-target'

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
