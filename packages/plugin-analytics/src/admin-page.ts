/**
 * `<ecms-analytics-page>`, the admin's Analytics page (ADR-0080) at `<admin>/p/analytics`: the
 * views of a range compared with the range before, a chart, every document viewed, and CSV.
 * Its state is the URL's query, so a link shares it and Back works. Reads
 * `<api>/analytics/views/report.json`. Plain DOM; styles use the admin's CSS variables.
 */

import {
  average,
  changeOf,
  duration,
  durationShort,
  FEW_TIMED,
  type Lang,
  SERIES_CSS,
  TOGGLETIP_CSS,
  toggletip,
  wireToggletips,
} from './format.js'
import type { Report, ReportRow } from './report.js'

type Api = (method: string, path: string, body?: unknown) => Promise<unknown>

const MESSAGES = {
  en: {
    sub: 'Days in {tz} · only content that counts views',
    r7: '7 days',
    r30: '30 days',
    r90: '90 days',
    custom: 'Custom',
    all: 'All time',
    ranges: 'Range',
    from: 'From',
    to: 'To',
    collection: 'Collection',
    allCollections: 'All',
    locale: 'Language',
    allLocales: 'All languages',
    export: 'Export CSV',
    exportSummary: 'One line per document',
    exportSummaryHint: 'In the range and filters chosen',
    exportDaily: 'Per day and language',
    exportDailyHint: 'For a spreadsheet or BI tool',
    views: 'Views',
    uniques: 'Unique visitors',
    uniquesSum: '(daily, added up)',
    uniquesHint: 'Counted per day: someone who comes back on another day counts again.',
    docs: 'Documents viewed',
    readTime: 'Average reading time',
    readTimeHint:
      'Time a visitor spent with the page shown and in use (scrolling, moving the mouse, typing), per opening.',
    readTimeCol: 'Avg. time',
    noTime: 'Not measured yet',
    timed: 'from {n} readings',
    timedFew: 'from {n} readings: too few to go by',
    hintLabel: 'About {label}',
    retry: 'Try again',
    failedStale:
      "Couldn't load the numbers for this choice. Those below may still be the previous ones.",
    clearFilters: 'Clear the filters',
    showAll: 'Show all time',
    vs: 'vs the {n} days before',
    noPrevious: 'Nothing in the days before',
    since: 'Since {date}',
    chartTitle: 'Views and unique visitors',
    daily: 'per day',
    weekly: 'per week',
    previousViews: 'Views, the days before',
    chartLabel: 'Chart of views and unique visitors. Left and right arrows go through the days.',
    chartTable: 'The chart as a table',
    day: 'Day',
    week: 'Week of',
    documents: 'Every document viewed',
    hiddenZero: 'Documents without views in the range are left out',
    title: 'Title',
    change: 'vs before',
    trend: 'Trend',
    new: 'New',
    gone: 'Deleted, or not yours to read',
    rows: '{from}–{to} of {n} · page {page} of {pages}',
    previous: 'Previous',
    next: 'Next',
    empty: 'No views in this range.',
    loading: 'Loading…',
    failed: "Couldn't load the numbers.",
    noIp: 'Unique visitors aren’t counted: the server can’t see visitors’ IP addresses. Ask whoever runs the site to set trustProxy.',
  },
  th: {
    readTime: 'เวลาอ่านเฉลี่ย',
    readTimeHint: 'เวลาที่หน้าแสดงอยู่และผู้อ่านยังเลื่อน ขยับเมาส์ หรือพิมพ์ เฉลี่ยต่อการเปิดหนึ่งครั้ง',
    readTimeCol: 'เวลาอ่านเฉลี่ย',
    noTime: 'ยังไม่มีข้อมูล',
    timed: 'จาก {n} ครั้ง',
    timedFew: 'จาก {n} ครั้ง: น้อยเกินกว่าจะเชื่อได้',
    hintLabel: 'คำอธิบาย {label}',
    retry: 'ลองอีกครั้ง',
    failedStale: 'โหลดตัวเลขของตัวเลือกนี้ไม่สำเร็จ ตัวเลขด้านล่างอาจยังเป็นของตัวเลือกก่อนหน้า',
    clearFilters: 'ล้างตัวกรอง',
    showAll: 'ดูตลอดช่วงเวลา',
    sub: 'วันตามเขตเวลา {tz} · นับเฉพาะเนื้อหาที่เปิดนับยอดอ่าน',
    r7: '7 วัน',
    r30: '30 วัน',
    r90: '90 วัน',
    custom: 'กำหนดเอง',
    all: 'ทั้งหมด',
    ranges: 'ช่วงเวลา',
    from: 'ตั้งแต่',
    to: 'ถึง',
    collection: 'ประเภทเนื้อหา',
    allCollections: 'ทั้งหมด',
    locale: 'ภาษา',
    allLocales: 'ทุกภาษา',
    export: 'ส่งออก CSV',
    exportSummary: 'สรุปต่อเรื่อง',
    exportSummaryHint: 'หนึ่งแถวต่อเรื่อง ตามช่วงและตัวกรองที่เลือก',
    exportDaily: 'รายวัน (ต่อภาษา)',
    exportDailyHint: 'สำหรับ Sheets หรือเครื่องมือ BI',
    views: 'ยอดวิว',
    uniques: 'ผู้อ่านไม่ซ้ำ',
    uniquesSum: '(รวมรายวัน)',
    uniquesHint: 'นับรายวัน: คนที่กลับมาอ่านในวันอื่นจะนับอีกครั้ง',
    docs: 'เรื่องที่มีคนอ่าน',
    vs: 'จาก {n} วันก่อนหน้า',
    noPrevious: 'ช่วงก่อนหน้าไม่มีข้อมูล',
    since: 'ตั้งแต่ {date}',
    chartTitle: 'ยอดวิวและผู้อ่านไม่ซ้ำ',
    daily: 'รายวัน',
    weekly: 'รายสัปดาห์',
    previousViews: 'ยอดวิว ช่วงก่อนหน้า',
    chartLabel: 'กราฟยอดวิวและผู้อ่านไม่ซ้ำ ใช้ลูกศรซ้ายขวาเพื่อดูแต่ละวัน',
    chartTable: 'ดูข้อมูลของกราฟเป็นตาราง',
    day: 'วัน',
    week: 'สัปดาห์ของ',
    documents: 'ทุกเรื่องที่มีคนอ่าน',
    hiddenZero: 'ไม่แสดงเรื่องที่ไม่มีคนอ่านในช่วงนี้',
    title: 'ชื่อเรื่อง',
    change: 'เทียบช่วงก่อน',
    trend: 'แนวโน้ม',
    new: 'ใหม่',
    gone: 'ถูกลบ หรือไม่มีสิทธิ์อ่าน',
    rows: '{from}–{to} จาก {n} เรื่อง · หน้า {page} จาก {pages}',
    previous: 'ก่อนหน้า',
    next: 'ถัดไป',
    empty: 'ไม่มียอดอ่านในช่วงและตัวกรองนี้',
    loading: 'กำลังโหลด…',
    failed: 'โหลดตัวเลขไม่สำเร็จ',
    noIp: 'นับผู้อ่านไม่ซ้ำไม่ได้ เพราะเซิร์ฟเวอร์ไม่เห็น IP ของผู้อ่าน แจ้งผู้ดูแลระบบให้ตั้งค่า trustProxy',
  },
} as const
type Key = keyof (typeof MESSAGES)['en']

const esc = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )

/** The URL's query that the page reads; everything else stays out of its links. */
const KEYS = ['range', 'from', 'to', 'collection', 'locale', 'sort', 'dir', 'page'] as const
const RANGES = ['7', '30', '90', 'custom', 'all'] as const

const STYLE = `
  :host { display: block; container: analytics / inline-size; font: inherit; color: var(--text);
    ${SERIES_CSS} --grid: light-dark(#ececef, #222227); }
  [hidden] { display: none !important; }
  * { box-sizing: border-box; }
  a { color: var(--accent-ink, var(--accent)); text-decoration: none; }
  a:hover { text-decoration: underline; }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
  button, select, input { font: inherit; color: inherit; }
  .num { font-variant-numeric: tabular-nums; }
  .muted { color: var(--text-muted); }
  .faint { color: var(--faint); }
  .sub { margin: -0.25rem 0 1rem; color: var(--text-muted); font-size: 0.93rem; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; margin-bottom: 1rem; }
  .bar .spacer { flex: 1; }
  .custom { display: inline-flex; align-items: center; gap: 0.4rem; }
  .seg { display: inline-flex; padding: 3px; gap: 2px; background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; }
  .seg button { border: 0; background: none; height: 28px; padding: 0 0.75rem; border-radius: 7px; cursor: pointer; color: var(--text-muted); white-space: nowrap; }
  .seg button[aria-pressed="true"] { background: var(--surface); color: var(--text); font-weight: 600; box-shadow: var(--shadow-sm); }
  select, input[type="date"] { height: 34px; padding: 0 0.6rem; border: 1px solid var(--border-strong); border-radius: var(--radius-sm, 8px); background: var(--surface); }
  /* The admin's dropdown arrow (--chevron), not the browser's: same as the admin's own selects. */
  select { appearance: none; padding-right: 2.25rem; background-image: var(--chevron); background-repeat: no-repeat; background-position: right 0.7rem center; background-size: 1rem 1rem; cursor: pointer; }
  label.f { display: inline-flex; align-items: center; gap: 0.4rem; color: var(--text-muted); font-size: 0.93rem; }
  .btn { display: inline-flex; align-items: center; gap: 0.4rem; height: 34px; padding: 0 0.75rem; border: 1px solid var(--border-strong); border-radius: var(--radius-sm, 8px); background: var(--surface); cursor: pointer; color: var(--text); text-decoration: none; }
  .btn:hover { background: var(--surface-2); text-decoration: none; }
  .btn[disabled] { opacity: 0.45; cursor: default; }
  .menu-wrap { position: relative; margin-left: auto; }
  .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
  .error { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; color: var(--danger); background: var(--danger-soft, var(--surface-2)); border: 1px solid currentColor; padding: 0.5rem 0.75rem; border-radius: var(--radius-sm, 8px); font-size: 0.93rem; margin-bottom: 1rem; }
  .error .btn { color: var(--text); }
  .stale { opacity: 0.5; }
  .delta.same b { color: var(--text-muted); }
  .sample { font-size: 0.86rem; color: var(--text-muted); margin-top: 0.15rem; }
  td .sample { font-weight: 400; }
  .few { color: var(--text-muted); }
  .empty .btn { margin-top: 0.75rem; }
  th.sortable { padding: 0; }
  th.sortable button { display: flex; width: 100%; min-height: 24px; justify-content: flex-end; padding: 0.6rem 0.75rem; box-sizing: border-box; }
  th.sortable:first-child button { justify-content: flex-start; }
  td:first-child { min-width: 9rem; }
  @container analytics (max-width: 600px) { .opt { display: none; } }
  @container analytics (max-width: 480px) {
    .opt-narrow { display: none; }
    td:first-child { min-width: 7rem; }
    th, td { padding-left: 0.5rem; padding-right: 0.5rem; }
    th.sortable button { padding-left: 0.5rem; padding-right: 0.5rem; }
  }
  @media (pointer: coarse) {
    .seg button, select, input[type="date"], .btn, th.sortable button { min-height: 44px; }
    .seg button { height: auto; }
  }
${TOGGLETIP_CSS}
  .menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; min-width: 260px; padding: 6px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm, 8px); box-shadow: var(--shadow); }
  .menu a { display: block; padding: 0.5rem 0.6rem; border-radius: 6px; color: var(--text); }
  .menu a:hover, .menu a:focus-visible { background: var(--surface-2); text-decoration: none; }
  .menu small { display: block; color: var(--text-muted); }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius, 12px); box-shadow: var(--shadow-sm); }
  .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.75rem; }
  .kpi { padding: 0.9rem 1rem; }
  .kpi .label { color: var(--text-muted); font-size: 0.93rem; display: flex; align-items: center; gap: 0.4rem; }
  .kpi .value { font-size: 1.6rem; font-weight: 650; line-height: 1.2; margin-top: 0.25rem; }
  .delta { font-size: 0.86rem; margin-top: 0.25rem; display: flex; align-items: center; gap: 0.25rem; color: var(--text-muted); }
  .delta b { font-weight: 600; }
  .up b, .up.rowdelta { color: var(--ok); }
  .down b, .down.rowdelta { color: var(--danger); }
  .swatch { width: 10px; height: 10px; border-radius: 3px; display: inline-block; flex: none; }
  .swatch.line { height: 3px; border-radius: 2px; width: 14px; }
  .swatch.dash { height: 0; width: 14px; border-top: 2px dashed var(--s-prev); border-radius: 0; }
  .tag { font-size: 0.86rem; padding: 1px 7px; border-radius: 99px; border: 1px solid var(--border-strong); color: var(--text-muted); }
  .panel { margin-top: 1rem; padding: 1rem 1rem 0.75rem; }
  .panel-head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.75rem; flex-wrap: wrap; }
  h2 { margin: 0; font-size: 0.95rem; font-weight: 600; }
  .legend { display: flex; gap: 0.9rem; flex-wrap: wrap; font-size: 0.86rem; color: var(--text-muted); }
  .legend span { display: inline-flex; align-items: center; gap: 0.4rem; }
  .chart { position: relative; margin-top: 0.5rem; outline: none; }
  .chart svg { display: block; width: 100%; height: 260px; overflow: visible; }
  .chart:focus-visible { outline: 2px solid var(--focus); outline-offset: 4px; border-radius: 6px; }
  .tick { fill: var(--faint); font-size: 12px; }
  .endlabel { fill: var(--text-muted); font-size: 12px; }
  .tip { position: absolute; pointer-events: none; z-index: 5; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm, 8px); box-shadow: var(--shadow); padding: 0.5rem 0.65rem; font-size: 0.86rem; min-width: 190px; }
  .tip .t { font-weight: 600; margin-bottom: 0.25rem; }
  .tip .r { display: flex; align-items: center; gap: 0.5rem; justify-content: space-between; }
  .tip .r span:first-child { display: inline-flex; align-items: center; gap: 0.4rem; color: var(--text-muted); }
  details { margin-top: 0.5rem; font-size: 0.93rem; }
  details summary { cursor: pointer; color: var(--text-muted); }
  details .scroll { max-height: 260px; overflow: auto; margin-top: 0.5rem; border: 1px solid var(--border); border-radius: var(--radius-sm, 8px); }
  .table-wrap { overflow-x: auto; margin-top: 0.6rem; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 0.6rem 0.75rem; border-top: 1px solid var(--border); text-align: right; vertical-align: middle; white-space: nowrap; }
  th { border-top: 0; font-size: 0.86rem; font-weight: 600; color: var(--text-muted); }
  th:first-child, td:first-child { text-align: left; white-space: normal; }
  th button { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 0.25rem; }
  th button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
  th[aria-sort] { color: var(--text); }
  tbody tr:hover { background: var(--surface-2); }
  td .title { font-weight: 550; }
  td .meta { font-size: 0.86rem; color: var(--text-muted); margin-top: 2px; display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .spark { display: block; margin-left: auto; }
  .rowdelta { font-size: 0.86rem; }
  .small td, .small th { padding: 0.35rem 0.6rem; font-size: 0.86rem; }
  .pager { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; padding: 0.75rem 0.25rem 0.1rem; color: var(--text-muted); font-size: 0.93rem; flex-wrap: wrap; }
  .pager .btns { display: flex; gap: 0.4rem; }
  .empty { padding: 2.5rem 0.75rem; text-align: center; color: var(--text-muted); }
  .warn { color: var(--warning-text, var(--text)); background: var(--warning-soft, var(--surface-2)); padding: 0.6rem 0.75rem; border-radius: var(--radius-sm, 8px); font-size: 0.93rem; margin-bottom: 1rem; }
  .busy { opacity: 0.6; transition: opacity 0.15s; }
  /* By the page's own width: the admin's sidebar takes part of the window. */
  @container analytics (max-width: 960px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @container analytics (max-width: 520px) { .kpis { grid-template-columns: 1fr; } }
`

interface Bucket {
  from: string
  to: string
  size: number
  views: number
  uniques: number
  previous: number
}

const niceStep = (x: number) => {
  const p = 10 ** Math.floor(Math.log10(x || 1))
  const f = x / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p
}

class AnalyticsPage extends HTMLElement {
  // The admin sets its props (api, route, uiLocale…) on the element: no member of the same name.
  props: Record<string, unknown> = {}
  report: Report | null = null
  failed = false
  busy = false
  #loadedFor: string | null = null
  #dateTimer: ReturnType<typeof setTimeout> | undefined
  #rootWired = false
  #buckets: Bucket[] = []
  #hover = -1
  #geo: { x: (i: number) => number; y: (v: number) => number; width: number } | null = null
  #resize: ResizeObserver | null = null

  constructor() {
    super()
    this.attachShadow({ mode: 'open' })
  }
  connectedCallback() {
    this.update()
  }
  disconnectedCallback() {
    this.#resize?.disconnect()
  }

  get uiLang(): Lang {
    return this.props.uiLocale === 'th' ? 'th' : 'en'
  }
  t(key: Key, values: Record<string, string | number> = {}): string {
    return MESSAGES[this.uiLang][key].replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''))
  }
  number(n: number): string {
    return new Intl.NumberFormat(this.uiLang === 'th' ? 'th-TH' : 'en-GB').format(n)
  }
  date(day: string, year = false): string {
    return new Intl.DateTimeFormat(this.uiLang === 'th' ? 'th-TH' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      ...(year ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    }).format(new Date(`${day}T00:00:00Z`))
  }
  get settings(): { adminPath?: string; apiPath?: string } {
    return (this.props.options ?? {}) as { adminPath?: string; apiPath?: string }
  }

  /** The page's state: the URL's query. */
  get state(): Record<string, string> {
    const route = this.props.route as { query?: Record<string, string> } | undefined
    const q: Record<string, string> = {}
    for (const k of KEYS) {
      const v = route?.query?.[k]
      if (v) q[k] = v
    }
    if (!(RANGES as readonly string[]).includes(q.range ?? '')) q.range = '30'
    return q
  }
  queryString(q: Record<string, string>): string {
    const p = new URLSearchParams()
    for (const k of KEYS) if (q[k] && !(k === 'range' && q[k] === '30')) p.set(k, q[k] as string)
    if (q.range !== 'custom') {
      p.delete('from')
      p.delete('to')
    }
    return p.toString()
  }
  /** Changes the URL; the admin hands the new route back, which loads. */
  go(changes: Record<string, string | undefined>, keepPage = false) {
    const q: Record<string, string> = { ...this.state }
    for (const [k, v] of Object.entries(changes)) {
      if (v) q[k] = v
      else delete q[k]
    }
    if (!keepPage) delete q.page
    const qs = this.queryString(q)
    this.dispatchEvent(new CustomEvent('navigate', { detail: `/p/analytics${qs ? `?${qs}` : ''}` }))
  }

  async load(qs: string) {
    const api = this.props.api as Api | undefined
    if (!api || qs === this.#loadedFor) return
    this.#loadedFor = qs
    this.busy = true
    const titleLocale = this.state.locale ?? (this.props.uiLocale as string | undefined) ?? ''
    try {
      const sep = qs ? '&' : ''
      const report = (await api(
        'GET',
        `/analytics/views/report.json?${qs}${sep}titleLocale=${encodeURIComponent(titleLocale)}`,
      )) as Report
      if (qs !== this.#loadedFor) return
      this.report = report
      this.failed = false
    } catch {
      if (qs !== this.#loadedFor) return
      this.failed = true
    }
    this.busy = false
    this.render()
  }

  /** Loads the same choice again, after a failure. */
  retry() {
    this.#loadedFor = null
    this.update()
  }

  update() {
    if (!this.shadowRoot) return
    const qs = this.queryString(this.state)
    if (qs !== this.#loadedFor) {
      void this.load(qs)
      this.busy = true
    }
    this.render()
  }

  // ---------- Drawing ----------

  render() {
    const root = this.shadowRoot
    if (!root) return
    const focused = (root.activeElement as HTMLElement | null)?.dataset?.k
    const r = this.report
    let body: string
    if (!r && this.failed && !this.busy)
      body = `<div class="error" role="alert"><span>${esc(this.t('failed'))}</span><button type="button" class="btn" data-retry data-k="retry">${esc(this.t('retry'))}</button></div>`
    else if (!r) body = `<p class="muted">${esc(this.t('loading'))}</p>`
    else body = this.body(r)
    root.innerHTML = `<style>${STYLE}</style>${body}`
    this.wireOnce()
    root.querySelector('[data-retry]')?.addEventListener('click', () => this.retry())
    wireToggletips(root)
    if (r) this.wire(r)
    if (focused) root.querySelector<HTMLElement>(`[data-k="${focused}"]`)?.focus()
  }

  body(r: Report): string {
    const q = this.state
    const apiPath = this.settings.apiPath ?? '/api/cms'
    const qs = this.queryString(q)
    const csv = (kind: string) =>
      `${apiPath}/analytics/views/export.csv?${qs}${qs ? '&' : ''}kind=${kind}&titleLocale=${encodeURIComponent(q.locale ?? (this.props.uiLocale as string) ?? '')}`
    const label = (l: unknown) =>
      typeof l === 'string'
        ? l
        : ((l as Record<string, string>)[this.uiLang] ?? Object.values(l as object)[0] ?? '')
    const ranges = RANGES.map(
      (x) =>
        `<button type="button" data-range="${x}" data-k="range-${x}" aria-pressed="${q.range === x}">${esc(this.t(x === 'custom' ? 'custom' : x === 'all' ? 'all' : (`r${x}` as Key)))}</button>`,
    ).join('')
    const collections =
      r.collections.length > 1
        ? `<label class="f">${esc(this.t('collection'))}<select data-k="collection" data-filter="collection">
            <option value="">${esc(this.t('allCollections'))}</option>
            ${r.collections.map((c) => `<option value="${esc(c.slug)}"${q.collection === c.slug ? ' selected' : ''}>${esc(label(c.label))}</option>`).join('')}
          </select></label>`
        : ''
    const locales =
      r.locales.length > 1
        ? `<label class="f">${esc(this.t('locale'))}<select data-k="locale" data-filter="locale">
            <option value="">${esc(this.t('allLocales'))}</option>
            ${r.locales.map((l) => `<option value="${esc(l)}"${q.locale === l ? ' selected' : ''}>${esc(l)}</option>`).join('')}
          </select></label>`
        : ''
    return `
      <p class="sub">${esc(this.t('sub', { tz: r.timeZone }))}</p>
      ${r.ipUnknown ? `<p class="warn">${esc(this.t('noIp'))}</p>` : ''}
      ${this.failed && !this.busy ? `<div class="error" role="alert"><span>${esc(this.t('failedStale'))}</span><button type="button" class="btn" data-retry data-k="retry">${esc(this.t('retry'))}</button></div>` : ''}
      <div class="bar">
        <div class="seg" role="group" aria-label="${esc(this.t('ranges'))}">${ranges}</div>
        <span class="custom"${q.range === 'custom' ? '' : ' hidden'}>
          <input type="date" data-k="from" data-date="from" aria-label="${esc(this.t('from'))}" value="${esc(r.from)}" min="2000-01-01" max="${esc(r.to)}">
          <span class="faint" aria-hidden="true">–</span>
          <input type="date" data-k="to" data-date="to" aria-label="${esc(this.t('to'))}" value="${esc(r.to)}" min="${esc(r.from)}" max="${esc(r.today)}">
        </span>
        <span class="spacer"></span>
        ${collections}${locales}
        <div class="menu-wrap">
          <button type="button" class="btn" data-k="export" aria-controls="export-menu" aria-expanded="false">${esc(this.t('export'))}</button>
          <div class="menu" id="export-menu" hidden>
            <a href="${esc(csv('summary'))}" download>${esc(this.t('exportSummary'))}<small>${esc(this.t('exportSummaryHint'))}</small></a>
            <a href="${esc(csv('daily'))}" download>${esc(this.t('exportDaily'))}<small>${esc(this.t('exportDailyHint'))}</small></a>
          </div>
        </div>
      </div>
      <div class="${this.busy ? 'busy' : this.failed ? 'stale' : ''}" aria-busy="${this.busy}">
        ${this.kpis(r)}
        ${this.chartPanel(r)}
        ${this.table(r)}
      </div>`
  }

  delta(cur: number, prev: number | undefined, r: Report): string {
    if (!r.previous)
      return `<div class="delta">${esc(this.t('since', { date: this.date(r.from, true) }))}</div>`
    const c = changeOf(cur, prev)
    if (!c) return `<div class="delta">${esc(this.t('noPrevious'))}</div>`
    const arrow = c.dir === 'up' ? '▲' : c.dir === 'down' ? '▼' : ''
    return `<div class="delta ${c.dir}">${arrow ? `<span aria-hidden="true">${arrow}</span>` : ''}<b>${c.text}</b><span>${esc(this.t('vs', { n: this.number(r.dates.length) }))}</span></div>`
  }

  kpis(r: Report): string {
    const p = r.previousTotals
    return `<section class="kpis">
      <div class="card kpi"><div class="label"><span class="swatch" style="background:var(--s-views)"></span>${esc(this.t('views'))}</div>
        <div class="value num">${esc(this.number(r.totals.views))}</div>${this.delta(r.totals.views, p?.views, r)}</div>
      <div class="card kpi"><div class="label"><span class="swatch" style="background:var(--s-uniques)"></span>${esc(this.t('uniques'))} <span class="faint">${esc(this.t('uniquesSum'))}</span>${toggletip('uniques', this.t('hintLabel', { label: this.t('uniques') }), this.t('uniquesHint'))}</div>
        <div class="value num">${esc(this.number(r.totals.uniques))}</div>${this.delta(r.totals.uniques, p?.uniques, r)}</div>
      <div class="card kpi"><div class="label">${esc(this.t('docs'))}</div>
        <div class="value num">${esc(this.number(r.totals.docs))}</div>${this.delta(r.totals.docs, p?.docs, r)}</div>
      ${this.timeKpi(r)}
    </section>`
  }

  timeKpi(r: Report): string {
    const now = average(r.totals)
    const before = r.previousTotals ? average(r.previousTotals) : null
    const label = `<div class="label">${esc(this.t('readTime'))}${toggletip('time', this.t('hintLabel', { label: this.t('readTime') }), this.t('readTimeHint'))}</div>`
    if (now === null)
      return `<div class="card kpi">${label}<div class="value faint">—</div><div class="delta">${esc(this.t('noTime'))}</div></div>`
    const few = r.totals.timed < FEW_TIMED
    return `<div class="card kpi">${label}<div class="value num${few ? ' few' : ''}">${esc(duration(now, this.uiLang))}</div>${this.delta(now, before ?? undefined, r)}<div class="sample">${esc(this.t(few ? 'timedFew' : 'timed', { n: this.number(r.totals.timed) }))}</div></div>`
  }

  /** Long ranges: one point a week, the last ending on the range's last day. */
  buckets(r: Report): Bucket[] {
    const n = r.dates.length
    const size = n > 120 ? 7 : 1
    const out: Bucket[] = []
    for (let j = (n % size) - size; j < n; j += size) {
      const start = Math.max(0, j)
      const end = j + size
      if (end <= 0) continue
      const b: Bucket = {
        from: r.dates[start] as string,
        to: r.dates[end - 1] as string,
        size: end - start,
        views: 0,
        uniques: 0,
        previous: 0,
      }
      for (let k = start; k < end; k++) {
        b.views += r.views[k] ?? 0
        b.uniques += r.uniques[k] ?? 0
        b.previous += r.previousViews?.[k] ?? 0
      }
      out.push(b)
    }
    return out
  }

  chartPanel(r: Report): string {
    this.#buckets = this.buckets(r)
    const weekly = (this.#buckets[0]?.size ?? 1) > 1 || this.#buckets.length < r.dates.length
    const prev = r.previousViews !== null
    const rows = [...this.#buckets]
      .reverse()
      .map(
        (b) =>
          `<tr><td>${esc(this.date(b.from, true))}</td><td class="num">${esc(this.number(b.views))}</td><td class="num">${esc(this.number(b.uniques))}</td>${prev ? `<td class="num">${esc(this.number(b.previous))}</td>` : ''}</tr>`,
      )
      .join('')
    return `<section class="card panel" aria-labelledby="chart-title">
      <div class="panel-head">
        <h2 id="chart-title">${esc(this.t('chartTitle'))} <span class="muted" style="font-weight:400">· ${esc(this.t(weekly ? 'weekly' : 'daily'))}</span></h2>
        <div class="legend">
          <span><i class="swatch line" style="background:var(--s-views)"></i>${esc(this.t('views'))}</span>
          <span><i class="swatch line" style="background:var(--s-uniques)"></i>${esc(this.t('uniques'))}</span>
          ${prev ? `<span><i class="swatch dash"></i>${esc(this.t('previousViews'))}</span>` : ''}
        </div>
      </div>
      <div class="chart" tabindex="0" data-k="chart" role="group" aria-label="${esc(this.t('chartLabel'))}">
        <svg aria-hidden="true"></svg>
        <div class="tip" aria-hidden="true" hidden></div>
      </div>
      <p class="sr-only" aria-live="polite" data-live></p>
      <details><summary>${esc(this.t('chartTable'))}</summary><div class="scroll"><table class="small">
        <thead><tr><th scope="col">${esc(this.t(weekly ? 'week' : 'day'))}</th><th scope="col">${esc(this.t('views'))}</th><th scope="col">${esc(this.t('uniques'))}</th>${prev ? `<th scope="col">${esc(this.t('previousViews'))}</th>` : ''}</tr></thead>
        <tbody>${rows}</tbody></table></div></details>
    </section>`
  }

  drawChart() {
    const root = this.shadowRoot
    const svg = root?.querySelector('.chart svg')
    if (!root || !svg) return
    const buckets = this.#buckets
    const n = buckets.length
    if (n === 0) return
    const prev = this.report?.previousViews !== null
    const W = svg.clientWidth || 800
    const H = 260
    const m = { l: 48, r: 104, t: 10, b: 26 }
    const w = Math.max(10, W - m.l - m.r)
    const h = H - m.t - m.b
    const max = Math.max(
      1,
      ...buckets.map((b) => Math.max(b.views, b.uniques, prev ? b.previous : 0)),
    )
    const step = niceStep(max / 4)
    const top = Math.ceil(max / step) * step
    const x = (i: number) => m.l + (n === 1 ? w / 2 : (i / (n - 1)) * w)
    const y = (v: number) => m.t + h - (v / top) * h
    this.#geo = { x, y, width: W }
    const line = (key: 'views' | 'uniques' | 'previous') =>
      buckets.map((b, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(b[key]).toFixed(1)}`).join('')
    let s = ''
    for (let v = 0; v <= top + step / 2; v += step) {
      s += `<line x1="${m.l}" x2="${m.l + w}" y1="${y(v)}" y2="${y(v)}" stroke="${v ? 'var(--grid)' : 'var(--border-strong)'}"/>`
      s += `<text class="tick" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${esc(this.number(v))}</text>`
    }
    const ticks = Math.min(n, Math.max(2, Math.floor(w / 110)))
    for (let k = 0; k < ticks; k++) {
      const i = Math.round((k / (ticks - 1 || 1)) * (n - 1))
      const anchor = k === 0 ? 'start' : k === ticks - 1 ? 'end' : 'middle'
      s += `<text class="tick" x="${x(i)}" y="${H - 6}" text-anchor="${anchor}">${esc(this.date((buckets[i] as Bucket).from))}</text>`
    }
    s += `<path d="${line('views')}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z" fill="var(--s-views)" opacity=".08"/>`
    if (prev)
      s += `<path d="${line('previous')}" fill="none" stroke="var(--s-prev)" stroke-width="1.5" stroke-dasharray="4 4" stroke-linejoin="round"/>`
    s += `<path d="${line('uniques')}" fill="none" stroke="var(--s-uniques)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
    s += `<path d="${line('views')}" fill="none" stroke="var(--s-views)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
    // End labels, pushed apart when they would touch.
    const last = buckets[n - 1] as Bucket
    let yv = y(last.views)
    let yu = y(last.uniques)
    if (Math.abs(yv - yu) < 16) {
      const mid = (yv + yu) / 2
      ;[yv, yu] = last.uniques > last.views ? [mid + 8, mid - 8] : [mid - 8, mid + 8]
    }
    s += `<text class="endlabel" x="${m.l + w + 8}" y="${yv + 4}">${esc(this.t('views'))}</text>`
    s += `<text class="endlabel" x="${m.l + w + 8}" y="${yu + 4}">${esc(this.t('uniques'))}</text>`
    s += `<g class="cross" visibility="hidden"><line class="cl" y1="${m.t}" y2="${m.t + h}" stroke="var(--border-strong)"/>`
    s += `<circle class="dv" r="4.5" fill="var(--s-views)" stroke="var(--surface)" stroke-width="2"/>`
    s += `<circle class="du" r="4.5" fill="var(--s-uniques)" stroke="var(--surface)" stroke-width="2"/></g>`
    s += `<rect class="hit" x="${m.l - 10}" y="0" width="${w + 20}" height="${H}" fill="transparent"/>`
    svg.innerHTML = s
    const hit = svg.querySelector('.hit')
    hit?.addEventListener('pointermove', (e) => {
      const rect = svg.getBoundingClientRect()
      const px = (e as PointerEvent).clientX - rect.left
      this.show(Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / w) * (n - 1)))))
    })
    hit?.addEventListener('pointerleave', () => this.hide())
    if (this.#hover >= 0) this.show(Math.min(this.#hover, n - 1))
  }

  show(i: number) {
    const root = this.shadowRoot
    const geo = this.#geo
    const b = this.#buckets[i]
    if (!root || !geo || !b) return
    this.#hover = i
    const { x, y, width } = geo
    root.querySelector('.cross')?.setAttribute('visibility', 'visible')
    for (const [sel, attr, val] of [
      ['.cl', 'x1', x(i)],
      ['.cl', 'x2', x(i)],
      ['.dv', 'cx', x(i)],
      ['.dv', 'cy', y(b.views)],
      ['.du', 'cx', x(i)],
      ['.du', 'cy', y(b.uniques)],
    ] as const)
      root.querySelector(sel)?.setAttribute(attr, String(val))
    const tip = root.querySelector<HTMLElement>('.tip')
    if (!tip) return
    const when =
      b.size === 1 ? this.date(b.from, true) : `${this.date(b.from)} – ${this.date(b.to, true)}`
    const row = (swatch: string, label: string, value: number, strong = true) =>
      `<div class="r"><span>${swatch}${esc(label)}</span>${strong ? '<b class="num">' : '<span class="num">'}${esc(this.number(value))}${strong ? '</b>' : '</span>'}</div>`
    tip.innerHTML = `<div class="t">${esc(when)}</div>
      ${row('<i class="swatch" style="background:var(--s-views)"></i>', this.t('views'), b.views)}
      ${row('<i class="swatch" style="background:var(--s-uniques)"></i>', this.t('uniques'), b.uniques)}
      ${this.report?.previousViews ? row('<i class="swatch dash"></i>', this.t('previousViews'), b.previous, false) : ''}`
    tip.hidden = false
    let left = x(i) + 14
    if (left + tip.offsetWidth > width) left = x(i) - tip.offsetWidth - 14
    tip.style.left = `${left}px`
    tip.style.top = `${Math.max(0, Math.min(y(b.views) - 30, 150))}px`
  }

  /** Reads the point out, for a keyboard move through the chart. */
  announce(i: number) {
    const b = this.#buckets[i]
    const live = this.shadowRoot?.querySelector('[data-live]')
    if (!b || !live) return
    const when =
      b.size === 1 ? this.date(b.from, true) : `${this.date(b.from)} – ${this.date(b.to, true)}`
    const prev = this.report?.previousViews
      ? `, ${this.t('previousViews')} ${this.number(b.previous)}`
      : ''
    live.textContent = `${when}: ${this.t('views')} ${this.number(b.views)}, ${this.t('uniques')} ${this.number(b.uniques)}${prev}`
  }

  hide() {
    this.#hover = -1
    const root = this.shadowRoot
    root?.querySelector('.cross')?.setAttribute('visibility', 'hidden')
    const tip = root?.querySelector<HTMLElement>('.tip')
    if (tip) tip.hidden = true
  }

  spark(points: readonly number[]): string {
    const max = Math.max(1, ...points)
    const W = 96
    const H = 24
    const d = points
      .map(
        (v, i) =>
          `${i ? 'L' : 'M'}${(points.length === 1 ? W / 2 : (i / (points.length - 1)) * W).toFixed(1)},${(H - 2 - (v / max) * (H - 4)).toFixed(1)}`,
      )
      .join('')
    return `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${d}" fill="none" stroke="var(--s-views)" stroke-width="1.5" stroke-linejoin="round"/></svg>`
  }

  row(r: ReportRow, showLocales: boolean, collectionLabel: string): string {
    const to = `/collections/${encodeURIComponent(r.collection)}/${encodeURIComponent(r.id)}`
    const adminPath = this.settings.adminPath ?? '/admin'
    const title =
      r.title === null
        ? `<span class="muted">${esc(r.id)}</span> <span class="tag">${esc(this.t('gone'))}</span>`
        : `<a class="title" href="${esc(adminPath + to)}" data-to="${esc(to)}">${esc(r.title)}</a>`
    const locales = showLocales
      ? Object.entries(r.locales)
          .sort((a, b) => b[1] - a[1])
          .map(([l, n]) => `${esc(l)} ${esc(this.number(n))}`)
          .join(' · ')
      : ''
    const time = average(r)
    let change = '<span class="faint">—</span>'
    if (r.previous === 0) change = `<span class="tag">${esc(this.t('new'))}</span>`
    else if (r.previous !== null) {
      const c = changeOf(r.views, r.previous, 0)
      if (c)
        change = `<span class="rowdelta ${c.dir}">${c.dir === 'same' ? '' : `<span aria-hidden="true">${c.dir === 'up' ? '▲' : '▼'}</span> `}${c.text}</span>`
    }
    const few = r.timed < FEW_TIMED
    const timeCell =
      time === null
        ? '<span class="faint">—</span>'
        : `<span class="${few ? 'few' : ''}">${esc(durationShort(time, this.uiLang))}</span><div class="sample">${esc(this.t(few ? 'timedFew' : 'timed', { n: this.number(r.timed) }))}</div>`
    return `<tr>
      <td>${title}<div class="meta"><span>${esc(collectionLabel)}</span>${locales ? `<span class="faint">${locales}</span>` : ''}</div></td>
      <td class="num">${esc(this.number(r.views))}</td>
      <td class="num opt-narrow">${esc(this.number(r.uniques))}</td>
      <td class="num">${timeCell}</td>
      <td class="opt">${change}</td>
      <td class="opt">${this.spark(r.spark)}</td>
    </tr>`
  }

  /** What to do about an empty table: clear the filters, or look at all time. */
  emptyAction(q: Record<string, string>): string {
    if (q.collection || q.locale)
      return `<div><button type="button" class="btn" data-reset="filters" data-k="reset">${esc(this.t('clearFilters'))}</button></div>`
    if (q.range !== 'all')
      return `<div><button type="button" class="btn" data-reset="range" data-k="reset">${esc(this.t('showAll'))}</button></div>`
    return ''
  }

  table(r: Report): string {
    const q = this.state
    const sort = q.sort ?? 'views'
    const dir = q.dir ?? (sort === 'title' ? 'asc' : 'desc')
    const head = (key: string, label: string) => {
      const on = sort === key
      return `<th scope="col" class="sortable${key === 'change' ? ' opt' : key === 'uniques' ? ' opt-narrow' : ''}"${on ? ` aria-sort="${dir === 'asc' ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${key}" data-k="sort-${key}">${esc(label)}<span aria-hidden="true">${on ? (dir === 'asc' ? '↑' : '↓') : ''}</span></button></th>`
    }
    const labels = new Map(
      r.collections.map((c) => [
        c.slug,
        typeof c.label === 'string'
          ? c.label
          : (c.label[this.uiLang] ?? Object.values(c.label)[0] ?? c.slug),
      ]),
    )
    const showLocales = r.locales.length > 1 && !q.locale
    const body = r.rows.length
      ? r.rows
          .map((row) => this.row(row, showLocales, labels.get(row.collection) ?? row.collection))
          .join('')
      : `<tr><td colspan="6" class="empty">${esc(this.t('empty'))}${this.emptyAction(q)}</td></tr>`
    const from = r.rowCount ? (r.page - 1) * 50 + 1 : 0
    return `<section class="card panel" aria-labelledby="docs-title">
      <div class="panel-head"><h2 id="docs-title">${esc(this.t('documents'))}</h2><span class="muted" style="font-size:0.86rem">${esc(this.t('hiddenZero'))}</span></div>
      <div class="table-wrap"><table>
        <thead><tr>${head('title', this.t('title'))}${head('views', this.t('views'))}${head('uniques', this.t('uniques'))}${head('time', this.t('readTimeCol'))}${r.previous ? head('change', this.t('change')) : `<th scope="col" class="opt">${esc(this.t('change'))}</th>`}<th scope="col" class="opt">${esc(this.t('trend'))}</th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>
      <div class="pager">
        <span>${esc(this.t('rows', { from: this.number(from), to: this.number(Math.min(r.rowCount, r.page * 50)), n: this.number(r.rowCount), page: this.number(r.page), pages: this.number(r.pages) }))}</span>
        <span class="btns">
          <button type="button" class="btn" data-page="${r.page - 1}" data-k="prev"${r.page <= 1 ? ' disabled' : ''}>${esc(this.t('previous'))}</button>
          <button type="button" class="btn" data-page="${r.page + 1}" data-k="next"${r.page >= r.pages ? ' disabled' : ''}>${esc(this.t('next'))}</button>
        </span>
      </div>
    </section>`
  }

  // ---------- Events ----------

  /** The shadow root's own listeners: it outlives each render, so they're added once. */
  wireOnce() {
    const root = this.shadowRoot
    if (!root || this.#rootWired) return
    this.#rootWired = true
    const close = () => {
      const menu = root.querySelector<HTMLElement>('.menu')
      if (menu) menu.hidden = true
      root.querySelector('[data-k="export"]')?.setAttribute('aria-expanded', 'false')
    }
    root.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Escape') close()
    })
    root.addEventListener('focusout', (e) => {
      const next = (e as FocusEvent).relatedTarget as Node | null
      if (!next || !root.querySelector('.menu-wrap')?.contains(next)) close()
    })
  }

  wire(r: Report) {
    const root = this.shadowRoot
    if (!root) return
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-range]'))
      b.addEventListener('click', () => {
        const range = b.dataset.range as string
        this.go(range === 'custom' ? { range, from: r.from, to: r.to } : { range })
      })
    // Dates: applied a moment after the last change, or at Enter, so typing a year digit by digit
    // loads once, not at each digit.
    const fromInput = root.querySelector<HTMLInputElement>('[data-date="from"]')
    const toInput = root.querySelector<HTMLInputElement>('[data-date="to"]')
    const apply = () => {
      clearTimeout(this.#dateTimer)
      const from = fromInput?.value
      const to = toInput?.value
      if (!from || !to || !fromInput?.checkValidity() || !toInput?.checkValidity()) return
      if (from !== r.from || to !== r.to || this.state.range !== 'custom')
        this.go({ range: 'custom', from, to })
    }
    for (const input of [fromInput, toInput]) {
      input?.addEventListener('change', () => {
        if (fromInput && toInput) {
          toInput.min = fromInput.value
          fromInput.max = toInput.value
        }
        clearTimeout(this.#dateTimer)
        this.#dateTimer = setTimeout(apply, 800)
      })
      input?.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter') apply()
      })
    }
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-reset]'))
      b.addEventListener('click', () =>
        this.go(
          b.dataset.reset === 'filters'
            ? { collection: undefined, locale: undefined }
            : { range: 'all' },
        ),
      )
    for (const select of root.querySelectorAll<HTMLSelectElement>('[data-filter]'))
      select.addEventListener('change', () =>
        this.go({ [select.dataset.filter as string]: select.value }),
      )
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-sort]'))
      b.addEventListener('click', () => {
        const key = b.dataset.sort as string
        const q = this.state
        const current = q.sort ?? 'views'
        const dir = q.dir ?? (current === 'title' ? 'asc' : 'desc')
        const next =
          current === key ? (dir === 'asc' ? 'desc' : 'asc') : key === 'title' ? 'asc' : 'desc'
        this.go({
          sort: key === 'views' && next === 'desc' ? undefined : key,
          dir: next === (key === 'title' ? 'asc' : 'desc') ? undefined : next,
        })
      })
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-page]'))
      b.addEventListener('click', () =>
        this.go({ page: b.dataset.page === '1' ? undefined : b.dataset.page }, true),
      )
    // Links open in the admin without reloading.
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a[data-to]'))
      a.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
          return
        event.preventDefault()
        this.dispatchEvent(new CustomEvent('navigate', { detail: a.dataset.to ?? '/' }))
      })

    // The export menu.
    const button = root.querySelector<HTMLButtonElement>('[data-k="export"]')
    const menu = root.querySelector<HTMLElement>('.menu')
    const close = () => {
      if (menu) menu.hidden = true
      button?.setAttribute('aria-expanded', 'false')
    }
    button?.addEventListener('click', () => {
      if (!menu) return
      const open = menu.hidden
      menu.hidden = !open
      button.setAttribute('aria-expanded', String(open))
      if (open) menu.querySelector('a')?.focus()
    })
    menu?.addEventListener('click', close)

    // The chart: drawn at its width, redrawn when that changes; arrows move through the days.
    const chart = root.querySelector<HTMLElement>('.chart')
    if (chart) {
      this.#resize?.disconnect()
      this.#resize = new ResizeObserver(() => this.drawChart())
      this.#resize.observe(chart)
      this.drawChart()
      chart.addEventListener('keydown', (e) => {
        const key = (e as KeyboardEvent).key
        if (key !== 'ArrowLeft' && key !== 'ArrowRight') return
        e.preventDefault()
        const n = this.#buckets.length
        const i = Math.max(
          0,
          Math.min(n - 1, this.#hover < 0 ? n - 1 : this.#hover + (key === 'ArrowRight' ? 1 : -1)),
        )
        this.show(i)
        this.announce(i)
      })
      chart.addEventListener('blur', () => this.hide())
    }
  }
}

for (const name of ['options', 'uiLocale', 'api', 'route', 'user', 'apiVersion']) {
  Object.defineProperty(AnalyticsPage.prototype, name, {
    get(this: AnalyticsPage) {
      return this.props[name]
    },
    set(this: AnalyticsPage, value: unknown) {
      this.props[name] = value
      this.update()
    },
  })
}

/** Called by the admin module: the package has no side effects to the bundler. */
export function defineAnalyticsPage() {
  if (!customElements.get('ecms-analytics-page'))
    customElements.define('ecms-analytics-page', AnalyticsPage)
}
