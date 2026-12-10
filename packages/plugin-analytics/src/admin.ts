/**
 * The plugin's admin module (ADR-0079): `<ecms-views-panel>`, the `views` field of a counted
 * document (its all-time views and a chart of the last 30 days), and `<ecms-views-widget>`, the
 * dashboard panel (the site's views and the most viewed documents). Both read
 * `<api>/analytics/views/stats.json`. Plain DOM, no framework; styles use the admin's CSS variables.
 */

import { defineAnalyticsPage } from './admin-page.js'
import { defineAudiencePage } from './audience-page.js'
import {
  duration,
  FEW_TIMED,
  SERIES_CSS,
  TOGGLETIP_CSS,
  toggletip,
  wireToggletips,
} from './format.js'
import type { ViewStats } from './views.js'

type Api = (method: string, path: string, body?: unknown) => Promise<unknown>

const MESSAGES = {
  en: {
    views: 'Views',
    allTime: '{n} all time',
    range30: 'Last 30 days',
    range7: 'Last 7 days',
    rangeViews: '{n} views',
    oneView: '1 view',
    uniques: '{n} daily unique visitors',
    uniquesHint:
      'The sum of each day’s visitors: someone who comes back on another day counts again.',
    chart: 'Views per day: {n} in total',
    day: '{date}: {n}',
    locales: 'By language',
    readTime: 'Average reading time: {t}',
    timed: 'from {n} readings',
    timedFew: 'from {n} readings: too few to go by',
    hintLabel: 'About {label}',
    uniquesName: 'daily unique visitors',
    retry: 'Try again',
    chartKeys: 'Left and right arrows go through the days.',
    unsaved: 'Views are counted once the document is published.',
    loading: 'Loading…',
    failed: "Couldn't load the numbers.",
    none: 'No views yet.',
    top: 'Most viewed',
    more: 'All views',
    noIp: 'Unique visitors aren’t counted: the server can’t see visitors’ IP addresses. Ask whoever runs the site to set trustProxy.',
  },
  th: {
    views: 'ยอดอ่าน',
    allTime: 'ทั้งหมด {n} ครั้ง',
    range30: '30 วันล่าสุด',
    range7: '7 วันล่าสุด',
    rangeViews: '{n} ครั้ง',
    oneView: '1 ครั้ง',
    uniques: 'ผู้อ่านไม่ซ้ำรายวัน {n} คน',
    uniquesHint: 'ผลรวมของผู้อ่านแต่ละวัน: คนที่กลับมาอ่านในวันอื่นจะนับอีกครั้ง',
    chart: 'ยอดอ่านรายวัน รวม {n} ครั้ง',
    day: '{date}: {n}',
    locales: 'แยกตามภาษา',
    readTime: 'เวลาอ่านเฉลี่ย {t}',
    timed: 'จาก {n} ครั้ง',
    timedFew: 'จาก {n} ครั้ง: น้อยเกินกว่าจะเชื่อได้',
    hintLabel: 'คำอธิบาย {label}',
    uniquesName: 'ผู้อ่านไม่ซ้ำรายวัน',
    retry: 'ลองอีกครั้ง',
    chartKeys: 'ใช้ลูกศรซ้ายขวาเพื่อดูแต่ละวัน',
    unsaved: 'จะเริ่มนับเมื่อเผยแพร่เอกสารแล้ว',
    loading: 'กำลังโหลด…',
    failed: 'โหลดตัวเลขไม่สำเร็จ',
    none: 'ยังไม่มีคนอ่าน',
    top: 'อ่านมากที่สุด',
    more: 'ดูทั้งหมด',
    noIp: 'นับผู้อ่านไม่ซ้ำไม่ได้ เพราะเซิร์ฟเวอร์ไม่เห็น IP ของผู้อ่าน แจ้งผู้ดูแลระบบให้ตั้งค่า trustProxy',
  },
} as const
type Key = keyof (typeof MESSAGES)['en']

const esc = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )

const STYLE = `
  :host { display: block; font: inherit; color: var(--text); ${SERIES_CSS} }
  [hidden] { display: none !important; }
  a { color: var(--accent-ink, var(--accent)); text-decoration: none; }
  a:hover { text-decoration: underline; }
  a:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
  h2 { margin: 0; font-size: 1rem; font-weight: 600; }
  h3 { margin: 0 0 0.5rem; font-size: 0.86rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.02em; color: var(--text-muted); }
  p { margin: 0 0 0.5rem; font-size: 0.875rem; }
  .muted { color: var(--text-muted); }
  .hint { color: var(--text-muted); font-size: 0.86rem; }
  .warn { color: var(--warning-text, var(--text)); background: var(--warning-soft, var(--surface-2)); padding: 0.5rem; border-radius: var(--radius-sm, 8px); font-size: 0.86rem; }
  .total { margin: 0 0 0.4rem; font-size: 1.5rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  .head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.75rem; }
  .bars { display: flex; align-items: flex-end; justify-content: space-between; gap: 2px; height: 3rem; margin: 0.4rem 0 0.25rem; border-radius: 4px; cursor: crosshair; touch-action: pan-y; }
  .bars:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  .bar { flex: 1; max-width: 2rem; min-height: 2px; border-radius: 3px 3px 0 0; background: var(--s-views); opacity: 0.75; }
  .bar.zero { background: var(--border); }
  .bar.on { opacity: 1; }
  .caption { margin: 0 0 0.6rem; font-size: 0.86rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
  .link { all: unset; color: var(--accent-ink, var(--accent)); cursor: pointer; text-decoration: underline; }
  .link:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
  .few { color: var(--text-muted); }
${TOGGLETIP_CSS}
  ol, ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; justify-content: space-between; gap: 0.75rem; padding: 0.4rem 0; border-top: 1px solid var(--border); font-size: 0.875rem; }
  li span:last-child { font-variant-numeric: tabular-nums; color: var(--text-muted); }
  .more { margin: 0.6rem 0 0; }
`

/**
 * Bars per day, scaled to the highest. The line below names the day under the pointer or finger,
 * or the one chosen with the arrow keys (read out); the last day otherwise.
 */
function bars(
  counts: readonly number[],
  titles: readonly string[],
  label: string,
  keys: string,
): string {
  const max = Math.max(1, ...counts)
  const last = counts.length - 1
  const items = counts
    .map((n, i) => {
      const height = n === 0 ? 0 : Math.max(4, Math.round((n / max) * 100))
      return `<span class="bar${n === 0 ? ' zero' : ''}${i === last ? ' on' : ''}" style="height:${height}%"></span>`
    })
    .join('')
  return `<div class="bars" tabindex="0" role="group" aria-label="${esc(`${label}. ${keys}`)}" data-titles="${esc(JSON.stringify(titles))}">${items}</div>
    <p class="caption" aria-hidden="true" data-caption>${esc(titles[last] ?? '')}</p>
    <p class="sr-only" aria-live="polite" data-live></p>`
}

/** Points the chart's caption at a day, as the pointer, a finger or the arrow keys move. */
function wireBars(root: ShadowRoot) {
  const chart = root.querySelector<HTMLElement>('.bars')
  const caption = root.querySelector('[data-caption]')
  const live = root.querySelector('[data-live]')
  if (!chart || !caption) return
  const titles = JSON.parse(chart.dataset.titles ?? '[]') as string[]
  const all = [...chart.querySelectorAll('.bar')]
  const last = all.length - 1
  let at = last
  const point = (i: number, speak = false) => {
    at = Math.max(0, Math.min(last, i))
    all.forEach((b, k) => {
      b.classList.toggle('on', k === at)
    })
    caption.textContent = titles[at] ?? ''
    if (speak && live) live.textContent = titles[at] ?? ''
  }
  const fromPointer = (e: PointerEvent) => {
    const rect = chart.getBoundingClientRect()
    point(Math.floor(((e.clientX - rect.left) / rect.width) * all.length))
  }
  chart.addEventListener('pointermove', fromPointer)
  chart.addEventListener('pointerdown', fromPointer)
  chart.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') point(last)
  })
  chart.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    point(at + step, true)
  })
  chart.addEventListener('blur', () => point(last))
}

abstract class ViewsElement extends HTMLElement {
  props: Record<string, unknown> = {}
  stats: ViewStats | null = null
  failed = false
  #loadedFor = ''

  constructor() {
    super()
    this.attachShadow({ mode: 'open' })
  }

  connectedCallback() {
    this.update()
  }

  protected get settings(): { collection?: string; adminPath?: string } {
    return (this.props.options ?? {}) as { collection?: string; adminPath?: string }
  }
  protected get uiLang(): 'en' | 'th' {
    return this.props.uiLocale === 'th' ? 'th' : 'en'
  }
  protected t(key: Key, values: Record<string, string | number> = {}): string {
    return MESSAGES[this.uiLang][key].replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''))
  }
  protected number(n: number): string {
    return new Intl.NumberFormat(this.uiLang === 'th' ? 'th-TH' : 'en-GB').format(n)
  }
  protected date(day: string): string {
    return new Intl.DateTimeFormat(this.uiLang === 'th' ? 'th-TH' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${day}T00:00:00Z`))
  }
  protected viewsText(n: number): string {
    return n === 1 ? this.t('oneView') : this.t('rangeViews', { n: this.number(n) })
  }
  protected chart(stats: ViewStats): string {
    const total = stats.views.reduce((a, b) => a + b, 0)
    const titles = stats.dates.map((d, i) =>
      this.t('day', { date: this.date(d), n: this.number(stats.views[i] ?? 0) }),
    )
    return bars(
      stats.views,
      titles,
      this.t('chart', { n: this.number(total) }),
      this.t('chartKeys'),
    )
  }

  /** After a render: the chart, the hints and the retry button. */
  protected wire(root: ShadowRoot) {
    wireBars(root)
    wireToggletips(root)
    root.querySelector('[data-retry]')?.addEventListener('click', () => {
      this.#loadedFor = ''
      this.failed = false
      this.update()
    })
  }
  protected failedText(): string {
    return `<p class="muted">${esc(this.t('failed'))} <button type="button" class="link" data-retry>${esc(this.t('retry'))}</button></p>`
  }

  /** Loads the numbers once per query. */
  protected async load(query: string) {
    const api = this.props.api as Api | undefined
    if (!api || query === this.#loadedFor) return
    this.#loadedFor = query
    try {
      const stats = (await api('GET', `/analytics/views/stats.json?${query}`)) as ViewStats
      if (query !== this.#loadedFor) return
      this.stats = stats
      this.failed = false
    } catch {
      this.failed = true
    }
    this.update()
  }

  abstract update(): void
}

for (const name of [
  'options',
  'uiLocale',
  'api',
  'route',
  'user',
  'apiVersion',
  'doc',
  'id',
  'collection',
  'value',
  'path',
  'global',
  'locale',
  'readOnly',
  'field',
  'label',
]) {
  Object.defineProperty(ViewsElement.prototype, name, {
    get(this: ViewsElement) {
      return this.props[name]
    },
    set(this: ViewsElement, value: unknown) {
      this.props[name] = value
      this.update()
    },
  })
}

/** The `views` field on a document's edit page. */
class ViewsPanel extends ViewsElement {
  update() {
    const root = this.shadowRoot
    if (!root) return
    const id = this.props.id
    const collection = this.settings.collection ?? (this.props.collection as string | undefined)
    let body: string
    if (id === null || id === undefined || !collection) {
      body = `<p class="hint">${esc(this.t('unsaved'))}</p>`
    } else {
      void this.load(
        `days=30&collection=${encodeURIComponent(collection)}&id=${encodeURIComponent(String(id))}`,
      )
      const stats = this.stats
      if (this.failed) body = this.failedText()
      else if (!stats) body = `<p class="muted">${esc(this.t('loading'))}</p>`
      else {
        const inRange = stats.views.reduce((a, b) => a + b, 0)
        const uniques = stats.uniques.reduce((a, b) => a + b, 0)
        const locales = Object.entries(stats.locales ?? {}).sort((a, b) => b[1] - a[1])
        body = `
          <p class="total">${esc(this.number(stats.total ?? 0))}</p>
          <p class="muted">${esc(this.t('range30'))}: ${esc(this.viewsText(inRange))}</p>
          ${this.chart(stats)}
          <p>${esc(this.t('uniques', { n: this.number(uniques) }))}</p>
          <p class="hint">${esc(this.t('uniquesHint'))}</p>
          ${
            stats.timed
              ? `<p${stats.timed < FEW_TIMED ? ' class="few"' : ''}>${esc(this.t('readTime', { t: duration((stats.seconds ?? 0) / stats.timed, this.uiLang) }))} <span class="muted">(${esc(this.t(stats.timed < FEW_TIMED ? 'timedFew' : 'timed', { n: this.number(stats.timed) }))})</span></p>`
              : ''
          }
          ${
            locales.length > 1
              ? `<h3>${esc(this.t('locales'))}</h3><ul>${locales.map(([l, n]) => `<li><span>${esc(l)}</span><span>${esc(this.number(n))}</span></li>`).join('')}</ul>`
              : ''
          }
          ${stats.ipUnknown ? `<p class="warn">${esc(this.t('noIp'))}</p>` : ''}`
      }
    }
    // The admin shows the field's label above it.
    root.innerHTML = `<style>${STYLE}</style><section aria-label="${esc(this.t('views'))}">${body}</section>`
    this.wire(root)
  }
}

/** The dashboard panel. */
class ViewsWidget extends ViewsElement {
  update() {
    const root = this.shadowRoot
    if (!root) return
    void this.load('days=7')
    const stats = this.stats
    let body: string
    if (this.failed) body = this.failedText()
    else if (!stats) body = `<p class="muted">${esc(this.t('loading'))}</p>`
    else {
      const total = stats.views.reduce((a, b) => a + b, 0)
      const uniques = stats.uniques.reduce((a, b) => a + b, 0)
      const top = stats.top ?? []
      const adminPath = this.settings.adminPath ?? '/admin'
      body = `
        <p class="total">${esc(this.viewsText(total))}</p>
        <p class="muted">${esc(this.t('uniques', { n: this.number(uniques) }))} ${toggletip('uniques', this.t('hintLabel', { label: this.t('uniquesName') }), this.t('uniquesHint'))}</p>
        ${this.chart(stats)}
        ${
          top.length
            ? `<h3>${esc(this.t('top'))}</h3><ol>${top
                .map((d) => {
                  const to = `/collections/${encodeURIComponent(d.collection)}/${encodeURIComponent(d.id)}`
                  return `<li><a href="${esc(adminPath + to)}" data-to="${esc(to)}">${esc(d.title)}</a><span>${esc(this.number(d.views))}</span></li>`
                })
                .join('')}</ol>`
            : `<p class="muted">${esc(this.t('none'))}</p>`
        }
        ${stats.ipUnknown ? `<p class="warn">${esc(this.t('noIp'))}</p>` : ''}`
    }
    root.innerHTML = `<style>${STYLE}</style>
      <section aria-labelledby="title">
        <div class="head"><h2 id="title">${esc(this.t('views'))}</h2><span class="muted">${esc(this.t('range7'))}</span></div>
        ${body}
        <p class="more"><a href="${esc(`${this.settings.adminPath ?? '/admin'}/p/analytics`)}" data-to="/p/analytics">${esc(this.t('more'))} →</a></p>
      </section>`
    this.wire(root)
    // Links open in the admin without reloading.
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a[data-to]')) {
      a.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
          return
        event.preventDefault()
        this.dispatchEvent(new CustomEvent('navigate', { detail: a.dataset.to ?? '/' }))
      })
    }
  }
}

if (!customElements.get('ecms-views-panel')) customElements.define('ecms-views-panel', ViewsPanel)
if (!customElements.get('ecms-views-widget'))
  customElements.define('ecms-views-widget', ViewsWidget)
defineAnalyticsPage()
defineAudiencePage()
