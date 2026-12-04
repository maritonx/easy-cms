// Where an error summary's link goes (#390): the input of the field with the error.

/** A field's input id: `field-<path>`, dots and other marks as `-` (`meta.title` → `field-meta-title`). */
export function fieldInputId(path: string): string {
  return `field-${path.replace(/[^\w-]/g, '-')}`
}

/**
 * The input in `root` that a summary's link to `path` focuses. The edit page draws the title
 * (`useAsTitle`) as its big heading input, `doc-title`; a form of your own (`edit.component`)
 * draws it as any other field, `field-<path>`, so that is where the link goes when there is no
 * heading input.
 */
export function errorTarget(
  root: ParentNode,
  path: string,
  titleField?: string,
): HTMLElement | null {
  const ids = path === titleField ? ['doc-title', fieldInputId(path)] : [fieldInputId(path)]
  for (const id of ids) {
    // Ids are word characters and `-`: safe in a selector.
    const found = root.querySelector<HTMLElement>(`[id="${id}"]`)
    if (found) return found
  }
  return null
}

/** Scrolls to the input of the field with the error and focuses it. */
export function focusError(root: ParentNode, path: string, titleField?: string): boolean {
  const target = errorTarget(root, path, titleField)
  if (!target) return false
  target.scrollIntoView({ block: 'center' })
  target.focus({ preventScroll: true })
  return true
}
