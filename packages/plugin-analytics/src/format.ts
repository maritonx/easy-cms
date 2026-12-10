// What the admin's views elements share (ADR-0080): durations, changes, the series' colours and a
// toggletip. No DOM at load, so the tests can import it.

export type Lang = 'en' | 'th'

/** `134` → `2m 14s` (`2 นาที 14 วินาที`): an average reading time, in full. */
export function duration(seconds: number, lang: Lang): string {
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const [hu, mu, su] = lang === 'th' ? [' ชม.', ' นาที', ' วินาที'] : ['h', 'm', 's']
  const parts = [h ? `${h}${hu}` : '', m ? `${m}${mu}` : '', s || (!h && !m) ? `${s}${su}` : '']
  return parts.filter(Boolean).join(' ')
}

/** `134` → `2m 14s` (`2:14 นาที`): the same, short enough for a table's column. */
export function durationShort(seconds: number, lang: Lang): string {
  if (lang !== 'th') return duration(seconds, lang)
  const total = Math.round(seconds)
  if (total < 60) return `${total} วินาที`
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s} ชม.` : `${m}:${s} นาที`
}

/** The average reading time, or `null` before any. */
export const average = (r: { seconds: number; timed: number }) =>
  r.timed > 0 ? r.seconds / r.timed : null

/** Below this many timed openings an average is shown as uncertain. */
export const FEW_TIMED = 5

/**
 * The change from `previous` to `current`, as shown with `digits` decimals: `same` when that rounds
 * to 0 %, so no arrow says "up" for nothing. `null` when there is nothing to compare with.
 */
export function changeOf(
  current: number,
  previous: number | null | undefined,
  digits = 1,
): { dir: 'up' | 'down' | 'same'; text: string } | null {
  if (!previous) return null
  const pct = ((current - previous) / previous) * 100
  const text = Math.abs(pct).toFixed(digits)
  if (Number(text) === 0) return { dir: 'same', text: '0%' }
  return pct > 0 ? { dir: 'up', text: `+${text}%` } : { dir: 'down', text: `−${text}%` }
}

/** The series' colours, checked for colour blindness on both themes (ADR-0080). */
export const SERIES_CSS = `--s-views: light-dark(#00927f, #14a394); --s-uniques: light-dark(#e2601f, #e76624);
    --s-prev: light-dark(#8a8a93, #6b6b74);`

const esc = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )

/**
 * A toggletip: a button that shows `text` below it on a click or a tap, so the hint reaches touch
 * and keyboard users too. Its bubble is a live region, read out as it opens. Needs
 * `TOGGLETIP_CSS` and `wireToggletips`.
 */
export function toggletip(id: string, label: string, text: string): string {
  return `<span class="tt"><button type="button" class="tt-btn" data-k="tip-${esc(id)}" aria-expanded="false" aria-label="${esc(label)}" data-text="${esc(text)}"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 7.2v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="4.9" r="0.95" fill="currentColor"/></svg></button><span class="tt-bubble" role="status"></span></span>`
}

export const TOGGLETIP_CSS = `
  .tt { position: relative; display: inline-flex; vertical-align: middle; }
  .tt-btn { all: unset; position: relative; display: inline-grid; place-items: center; width: 24px; height: 24px; margin: -5px 0; border-radius: 50%; color: var(--text-muted); cursor: pointer; }
  .tt-btn::after { content: ''; position: absolute; inset: -10px; }
  .tt-btn:hover, .tt-btn[aria-expanded="true"] { color: var(--text); background: var(--surface-2); }
  .tt-btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .tt-bubble:empty { display: none; }
  .tt-bubble { position: absolute; z-index: 10; top: calc(100% + 8px); left: -6px; width: max-content; max-width: min(280px, calc(100vw - 48px));
    padding: 0.5rem 0.65rem; border-radius: var(--radius-sm, 8px); background: var(--surface); color: var(--text); border: 1px solid var(--border);
    box-shadow: var(--shadow, 0 4px 16px rgb(0 0 0 / 0.12)); font-size: 0.86rem; font-weight: 400; line-height: 1.45; text-transform: none; letter-spacing: 0; white-space: normal; }
`

/** Opens and closes the toggletips in `root`: a click toggles, Escape or a click elsewhere closes. */
export function wireToggletips(root: ShadowRoot) {
  const close = (except?: Element) => {
    for (const b of root.querySelectorAll<HTMLButtonElement>('.tt-btn[aria-expanded="true"]')) {
      if (b === except) continue
      b.setAttribute('aria-expanded', 'false')
      const bubble = b.nextElementSibling
      if (bubble) bubble.textContent = ''
    }
  }
  for (const b of root.querySelectorAll<HTMLButtonElement>('.tt-btn'))
    b.addEventListener('click', () => {
      const open = b.getAttribute('aria-expanded') !== 'true'
      close(b)
      b.setAttribute('aria-expanded', String(open))
      const bubble = b.nextElementSibling
      // Emptied first, then filled: the live region reads it each time.
      if (!(bubble instanceof HTMLElement)) return
      bubble.textContent = open ? (b.dataset.text ?? '') : ''
      // Kept inside the window: a button near its right edge opens the bubble leftwards.
      bubble.style.left = ''
      if (!open) return
      const rect = bubble.getBoundingClientRect()
      const over = rect.right - (document.documentElement.clientWidth - 12)
      if (over > 0) bubble.style.left = `${-6 - Math.min(over, rect.left - 12)}px`
    })
  // The root outlives each render: its listeners once.
  if (rootsWired.has(root)) return
  rootsWired.add(root)
  root.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Escape') close()
  })
  root.addEventListener('click', (e) => {
    const target = e.composedPath()[0] as Element | undefined
    if (!target?.closest?.('.tt')) close()
  })
}
const rootsWired = new WeakSet<ShadowRoot>()

/** Rows a card shows before "Others". */
export const TOP = 8

/** A card's rows: the largest `TOP`, then one row for the rest. Shares are of the card's total. */
export function cardRows(
  values: readonly { value: string; views: number; uniques: number }[],
  measure: 'views' | 'uniques',
  restValues: ReadonlySet<string>,
): { rows: { value: string; n: number; rest: boolean }[]; total: number } {
  const total = values.reduce((n, v) => n + v[measure], 0)
  const named = values
    .filter((v) => !restValues.has(v.value) && v[measure] > 0)
    .sort((a, b) => b[measure] - a[measure] || a.value.localeCompare(b.value))
    .slice(0, TOP)
    .map((v) => ({ value: v.value, n: v[measure], rest: false }))
  const rest = total - named.reduce((n, r) => n + r.n, 0)
  return { rows: rest > 0 ? [...named, { value: '', n: rest, rest: true }] : named, total }
}
