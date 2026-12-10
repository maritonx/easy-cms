/**
 * `<ecms-audience-page>`, the admin's Audience page (ADR-0081) at `<admin>/p/audience`: where
 * readers come from and what they read on, as five cards of totals. Its state is the URL's
 * query, as on the Views page. Reads `<api>/analytics/audience/report.json`. Plain DOM; styles
 * use the admin's CSS variables.
 */

import type { AudienceReport } from './audience-report.js'
import { cardRows, type Lang, SERIES_CSS } from './format.js'

type Api = (method: string, path: string, body?: unknown) => Promise<unknown>
type Dim = 'referrer' | 'device' | 'country' | 'browser' | 'os'
type Value = { value: string; views: number; uniques: number }

const MESSAGES = {
  en: {
    sub: 'Days in {tz} · daily totals; nothing is kept about any one reader.',
    loading: 'Loading…',
    failed: "Couldn't load the numbers.",
    failedStale: "Couldn't load the new choice; these are the last numbers loaded.",
    retry: 'Try again',
    ranges: 'Range',
    r7: '7 days',
    r30: '30 days',
    r90: '90 days',
    all: 'All time',
    custom: 'Custom',
    from: 'From',
    to: 'To',
    filters: 'Filters',
    scope: 'Pages',
    site: 'Whole site',
    contentOnly: 'Content only',
    measure: 'Count',
    people: 'People',
    views: 'Views',
    collection: 'Content',
    allCollections: 'All',
    locale: 'Language',
    allLocales: 'All languages',
    export: 'Export CSV',
    readers: 'Readers (daily, added up)',
    viewsTotal: 'Views',
    entries: 'Visits',
    entriesHint: 'From outside; moving between pages of the site is not counted.',
    needsProxy: 'Needs trustProxy',
    unitPeople: 'people',
    unitVisitors: 'visitors',
    unitViews: 'views',
    unitEntries: 'visits',
    unitTimes: '',
    inApp: 'in-app',
    noneYet: 'Nothing in this range yet.',
    referrer: 'Sources',
    referrerNote: 'Counted on entering the site (the first page opened from outside).',
    referrerFoot: 'Host names are text, not links · every host is in the CSV.',
    device: 'Devices',
    country: 'Countries',
    browser: 'Browsers',
    os: 'Operating systems',
    rest: 'Others',
    otherSites: 'Other sites',
    direct: 'Direct / unknown',
    unknown: 'Unknown',
    mobile: 'Mobile',
    desktop: 'Computer',
    tablet: 'Tablet',
    noIp: "People can't be counted: the server doesn't see readers' IP addresses, so neither uniques nor countries are known. Ask whoever runs the site to set trustProxy. Showing views.",
    noCountry:
      "Readers' countries aren't known yet: the site needs a CDN that sends the country (Cloudflare, Vercel…), or set views.countryHeader.",
    emptyTitle: 'No numbers in this range yet',
    empty:
      'Counting started when the site was updated; there are no sources or devices from before.',
    seeAll: 'See all time',
    emptyFilteredTitle: 'Nothing for this choice',
    emptyFiltered: 'No views of the chosen content or language in this range.',
    clearFilters: 'Clear filters',
    how: 'How these numbers are counted',
    how1: '<b>People</b> are readers counted once a day; over several days the days are added up, so it is higher than the number of different people.',
    how2: "<b>Sources</b> are counted on entering the site: the first page opened from outside. Moving between pages is not counted again. A link's <code>utm_source</code> is used when it has one.",
    how3: 'Only the host name of the site before is kept, never the full address. Hosts with fewer than 3 visits are added up as "Other sites".',
    how4: 'Device, browser and OS are read from the user-agent when a view is counted, then the user-agent is dropped. Some iPads say they are Macs, so they count as computers.',
    how5: 'Each card is counted on its own, so they can\'t be combined, e.g. "Android readers from Thailand".',
    how6: "<b>Other pages</b> are pages that aren't content, such as the home page, a category or search. Their address is never kept, so each opening counts as a view, and they have no reading time.",
  },
  th: {
    sub: 'วันตามเขตเวลา {tz} · ยอดรวมรายวัน ไม่เก็บข้อมูลของผู้อ่านรายคน',
    loading: 'กำลังโหลด…',
    failed: 'โหลดตัวเลขไม่สำเร็จ',
    failedStale: 'โหลดตัวเลขที่เลือกใหม่ไม่สำเร็จ ที่เห็นอยู่คือตัวเลขชุดก่อน',
    retry: 'ลองใหม่',
    ranges: 'ช่วงเวลา',
    r7: '7 วัน',
    r30: '30 วัน',
    r90: '90 วัน',
    all: 'ทั้งหมด',
    custom: 'กำหนดเอง',
    from: 'ตั้งแต่',
    to: 'ถึง',
    filters: 'ตัวกรอง',
    scope: 'หน้าที่นับ',
    site: 'ทั้งเว็บ',
    contentOnly: 'เฉพาะเนื้อหา',
    measure: 'หน่วย',
    people: 'คน',
    views: 'ครั้ง',
    collection: 'ประเภทเนื้อหา',
    allCollections: 'ทั้งหมด',
    locale: 'ภาษา',
    allLocales: 'ทุกภาษา',
    export: 'ส่งออก CSV',
    readers: 'ผู้อ่าน (รวมรายวัน)',
    viewsTotal: 'ยอดวิว',
    entries: 'การเข้าเว็บ',
    entriesHint: 'จากภายนอก ไม่นับการเปลี่ยนหน้าในเว็บ',
    needsProxy: 'ต้องตั้ง trustProxy',
    unitPeople: 'คน',
    unitVisitors: 'คนที่เข้าเว็บ',
    unitViews: 'ยอดวิว',
    unitEntries: 'การเข้าเว็บ',
    unitTimes: 'ครั้ง',
    inApp: 'ในแอป',
    noneYet: 'ยังไม่มีข้อมูลในช่วงนี้',
    referrer: 'ที่มา',
    referrerNote: 'นับตอนเข้าเว็บ (หน้าแรกที่เปิดจากภายนอก)',
    referrerFoot: 'ชื่อโดเมนแสดงเป็นข้อความ ไม่ใช่ลิงก์ · รายการทั้งหมดอยู่ใน CSV',
    device: 'อุปกรณ์',
    country: 'ประเทศ',
    browser: 'Browser',
    os: 'OS',
    rest: 'อื่น ๆ',
    otherSites: 'เว็บอื่น ๆ',
    direct: 'เข้าตรง / ไม่ทราบ',
    unknown: 'ไม่ทราบ',
    mobile: 'มือถือ',
    desktop: 'คอมพิวเตอร์',
    tablet: 'แท็บเล็ต',
    noIp: 'นับเป็น "คน" ไม่ได้ เพราะเซิร์ฟเวอร์ไม่เห็น IP ของผู้อ่าน จึงไม่รู้ทั้งคนไม่ซ้ำและประเทศ แจ้งผู้ดูแลระบบให้ตั้งค่า trustProxy ตอนนี้แสดงเป็น "ครั้ง"',
    noCountry:
      'ยังไม่รู้ประเทศของผู้อ่าน: เว็บต้องอยู่หลัง CDN ที่ส่งประเทศมา (เช่น Cloudflare, Vercel) หรือตั้ง views.countryHeader',
    emptyTitle: 'ยังไม่มีข้อมูลในช่วงนี้',
    empty: 'เริ่มนับตั้งแต่วันที่อัปเดตเว็บ ก่อนหน้านั้นไม่มีข้อมูลที่มาและอุปกรณ์',
    seeAll: 'ดูตลอดช่วงเวลา',
    emptyFilteredTitle: 'ไม่มีข้อมูลตามตัวกรองที่เลือก',
    emptyFiltered: 'ช่วงนี้ไม่มียอดวิวของประเภทเนื้อหาหรือภาษาที่เลือก',
    clearFilters: 'ล้างตัวกรอง',
    how: 'ตัวเลขในหน้านี้นับอย่างไร',
    how1: '<b>คน</b> คือผู้อ่านไม่ซ้ำรายวัน ช่วงหลายวันจึงเป็นผลรวมรายวัน สูงกว่าจำนวนคนจริง',
    how2: '<b>ที่มา</b> นับตอนเข้าเว็บ คือหน้าแรกที่เปิดจากภายนอก การเปลี่ยนหน้าภายในเว็บไม่นับซ้ำ ใช้ <code>utm_source</code> แทนเมื่อลิงก์มีค่านี้',
    how3: 'เก็บแค่ชื่อโดเมนของเว็บต้นทาง ไม่เก็บ URL เต็ม โดเมนที่มีน้อยกว่า 3 ครั้งรวมอยู่ใน "เว็บอื่น ๆ"',
    how4: 'อุปกรณ์, browser และ OS แยกจาก user-agent ตอนนับ แล้วทิ้งค่าเดิม iPad บางรุ่นรายงานตัวเป็น Mac จึงนับเป็นคอมพิวเตอร์',
    how5: 'แต่ละการ์ดนับแยกกัน จึงดูไขว้ไม่ได้ เช่น "คนใช้ Android ที่มาจากไทย"',
    how6: '<b>หน้าอื่น ๆ</b> คือหน้าที่ไม่ใช่เนื้อหา เช่นหน้าแรก หน้าหมวด และหน้าค้นหา ไม่เก็บที่อยู่ของหน้า การเปิดทุกครั้งจึงนับเป็นหนึ่งวิว และไม่มีเวลาการอ่าน',
  },
} as const
type Key = keyof (typeof MESSAGES)['en']

/** Names of known values; any other value (a host, a campaign) is shown as it is. */
const NAMES: Record<string, string> = {
  google: 'Google',
  bing: 'Bing',
  duckduckgo: 'DuckDuckGo',
  yahoo: 'Yahoo',
  yandex: 'Yandex',
  baidu: 'Baidu',
  facebook: 'Facebook',
  instagram: 'Instagram',
  line: 'LINE',
  x: 'X (Twitter)',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
  pinterest: 'Pinterest',
  reddit: 'Reddit',
  pantip: 'Pantip',
}
const BROWSERS: Record<string, string> = {
  chrome: 'Chrome',
  safari: 'Safari',
  firefox: 'Firefox',
  edge: 'Edge',
  opera: 'Opera',
  samsung: 'Samsung Internet',
  line: 'LINE',
  facebook: 'Facebook',
  instagram: 'Instagram',
}
const IN_APP = new Set(['line', 'facebook', 'instagram'])
const SYSTEMS: Record<string, string> = {
  ios: 'iOS',
  android: 'Android',
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
}

const ICONS: Record<string, string> = {
  mobile: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  desktop: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  tablet: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M11 18h2"/>',
}
const svg = (paths: string) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`
const WARN_ICON = svg(
  '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
)
const DOWNLOAD_ICON = svg(
  '<path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
)

const esc = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )

const KEYS = ['range', 'from', 'to', 'scope', 'collection', 'locale', 'measure'] as const
/** The collection of pages that aren't content (ADR-0081). */
const PAGES = '@pages'
const RANGES = ['7', '30', '90', 'custom', 'all'] as const
const DIMS: readonly Dim[] = ['referrer', 'device', 'country', 'browser', 'os']
const STYLE = `
  :host { display: block; container: audience / inline-size; font: inherit; color: var(--text);
    ${SERIES_CSS}
    --bar: light-dark(color-mix(in srgb, var(--s-views) 24%, var(--surface)), color-mix(in srgb, var(--s-views) 32%, var(--surface))); --bar-edge: var(--s-views); }
  [hidden] { display: none !important; }
  * { box-sizing: border-box; }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
  button, select, input { font: inherit; color: inherit; }
  code { font-size: 0.95em; }
  .num { font-variant-numeric: tabular-nums; }
  .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
  .sub { margin: -0.25rem 0 1rem; color: var(--text-muted); font-size: 0.93rem; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; margin-bottom: 1rem; }
  .bar .spacer { flex: 1; }
  .selects { display: inline-flex; flex-wrap: wrap; gap: 0.6rem; }
  .seg { display: inline-flex; padding: 3px; gap: 2px; background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; }
  .seg button { border: 0; background: none; height: 28px; padding: 0 0.75rem; border-radius: 7px; cursor: pointer; color: var(--text-muted); white-space: nowrap; }
  .seg button[aria-pressed="true"] { background: var(--surface); color: var(--text); font-weight: 600; box-shadow: var(--shadow-sm); }
  .seg button[aria-disabled="true"] { opacity: 0.45; cursor: not-allowed; }
  .custom { display: inline-flex; align-items: center; gap: 0.4rem; }
  .faint { color: var(--faint); }
  select, input[type="date"] { height: 34px; padding: 0 0.6rem; border: 1px solid var(--border-strong); border-radius: var(--radius-sm, 8px); background: var(--surface); }
  /* The admin's dropdown arrow (--chevron), not the browser's: same as the admin's own selects. */
  select { appearance: none; padding-right: 2.25rem; background-image: var(--chevron); background-repeat: no-repeat; background-position: right 0.7rem center; background-size: 1rem 1rem; cursor: pointer; }
  label.f { display: inline-flex; align-items: center; gap: 0.4rem; color: var(--text-muted); font-size: 0.93rem; }
  .btn { display: inline-flex; align-items: center; gap: 0.4rem; height: 34px; padding: 0 0.75rem; border: 1px solid var(--border-strong); border-radius: var(--radius-sm, 8px); background: var(--surface); cursor: pointer; color: var(--text); text-decoration: none; }
  .btn:hover { background: var(--surface-2); }
  .btn svg { width: 16px; height: 16px; }
  @media (pointer: coarse) { .seg button, select, input[type="date"], .btn { min-height: 44px; } .seg button { height: auto; } }
  .warn { display: flex; gap: 0.6rem; align-items: flex-start; margin: 0 0 1rem; padding: 0.6rem 0.75rem; border-radius: var(--radius-sm, 8px); background: var(--warning-soft, var(--surface-2)); color: var(--warning-text, var(--text)); font-size: 0.93rem; }
  .warn svg { width: 16px; height: 16px; flex: none; margin-top: 2px; }
  .error { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; color: var(--danger); background: var(--danger-soft, var(--surface-2)); border: 1px solid currentColor; padding: 0.5rem 0.75rem; border-radius: var(--radius-sm, 8px); font-size: 0.93rem; margin-bottom: 1rem; }
  .error .btn { color: var(--text); }
  .stale { opacity: 0.5; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius, 12px); box-shadow: var(--shadow-sm); }
  .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .stat { padding: 0.75rem 1rem; }
  .stat + .stat { border-left: 1px solid var(--border); }
  .stat .label { color: var(--text-muted); font-size: 0.93rem; }
  .stat .value { font-size: 1.4rem; font-weight: 650; line-height: 1.25; margin-top: 2px; }
  .stat .value small { font-size: 0.93rem; font-weight: 500; color: var(--text-muted); }
  .stat .hint { font-size: 0.86rem; color: var(--text-muted); }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; margin-top: 0.75rem; }
  .grid .wide { grid-column: 1 / -1; }
  .dim { padding: 0.9rem 1rem 0.75rem; }
  .dim-head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.75rem; flex-wrap: wrap; }
  h2 { margin: 0; font-size: 0.95rem; font-weight: 600; }
  .dim .unit { font-size: 0.86rem; color: var(--text-muted); }
  .dim .note { margin: 2px 0 0; font-size: 0.86rem; color: var(--text-muted); }
  .rows { list-style: none; margin: 0.6rem 0 0; padding: 0; display: grid; gap: 4px; }
  .rows.two { display: block; columns: 2; column-gap: 1.25rem; }
  .rows.two .row { break-inside: avoid; margin-bottom: 4px; }
  .row { display: grid; grid-template-columns: minmax(0, 1fr) auto 3.6rem; align-items: center; gap: 0.75rem; min-height: 32px; }
  /* The bar stays inside the name column: it never runs under the numbers. */
  .row .name { position: relative; display: flex; align-items: center; gap: 0.5rem; min-width: 0; min-height: 32px; padding: 4px 8px; }
  .row .fill { position: absolute; inset: 0 auto 0 0; width: var(--w); min-width: 2px; background: var(--bar); border-left: 2px solid var(--bar-edge); border-radius: 6px; }
  .row .name > :not(.fill) { position: relative; }
  .row .name span { overflow-wrap: anywhere; }
  .row .name svg { width: 16px; height: 16px; flex: none; color: var(--text-muted); }
  .row .val { text-align: right; font-weight: 600; }
  .row .pct { text-align: right; color: var(--text-muted); font-size: 0.86rem; }
  .row.rest .name { color: var(--text-muted); }
  .row.rest .fill { border-left-color: var(--border-strong); background: color-mix(in srgb, var(--text-muted) 10%, var(--surface)); }
  .tag { font-size: 0.86rem; padding: 0 7px; border-radius: 99px; border: 1px solid var(--border-strong); color: var(--text-muted); font-weight: 500; white-space: nowrap; }
  .foot { margin: 0.5rem 0 0; font-size: 0.86rem; color: var(--text-muted); }
  .none { margin: 0.6rem 0 0; font-size: 0.93rem; color: var(--text-muted); }
  .empty { margin-top: 0.75rem; padding: 2.5rem 1rem; text-align: center; color: var(--text-muted); }
  .empty h2 { margin-bottom: 0.25rem; color: var(--text); font-size: 1rem; }
  .empty .btn { margin-top: 0.75rem; }
  details.how { margin-top: 1rem; padding: 0.75rem 1rem; font-size: 0.93rem; }
  details.how summary { cursor: pointer; font-weight: 600; }
  details.how ul { margin: 0.5rem 0 0; padding-left: 1.25rem; color: var(--text-muted); }
  details.how li + li { margin-top: 4px; }
  @container audience (max-width: 900px) { .grid { grid-template-columns: 1fr; } .rows.two { columns: 1; } }
  @container audience (max-width: 560px) {
    .stats { grid-template-columns: 1fr; }
    .stat + .stat { border-left: 0; border-top: 1px solid var(--border); }
    .bar .spacer { display: none; }
  }
  @media (forced-colors: active) {
    .row .fill { forced-color-adjust: none; background: Highlight; opacity: 0.3; }
    .card { border: 1px solid CanvasText; }
  }
`

class AudiencePage extends HTMLElement {
  // The admin sets its props (api, route, uiLocale, label…) on the element: no member of the same
  // name.
  props: Record<string, unknown> = {}
  report: AudienceReport | null = null
  failed = false
  busy = false
  #loadedFor: string | null = null
  #howOpen = false
  #dateTimer: ReturnType<typeof setTimeout> | undefined

  constructor() {
    super()
    this.attachShadow({ mode: 'open' })
  }
  connectedCallback() {
    this.update()
  }

  get uiLang(): Lang {
    return this.props.uiLocale === 'th' ? 'th' : 'en'
  }
  t(key: Key, values: Record<string, string> = {}): string {
    return MESSAGES[this.uiLang][key].replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '')
  }
  number(n: number): string {
    return new Intl.NumberFormat(this.uiLang === 'th' ? 'th-TH' : 'en-GB').format(n)
  }
  percent(n: number): string {
    return new Intl.NumberFormat(this.uiLang === 'th' ? 'th-TH' : 'en-GB', {
      style: 'percent',
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(n)
  }
  get settings(): { apiPath?: string } {
    return (this.props.options ?? {}) as { apiPath?: string }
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
    if (q.range === 'custom' && !(q.from && q.to)) q.range = '30'
    if (q.range !== 'custom') {
      delete q.from
      delete q.to
    }
    if (q.scope !== 'content') delete q.scope
    if (q.measure !== 'views') delete q.measure
    return q
  }
  /** What the server needs: the measure only changes the drawing. */
  serverQuery(q: Record<string, string>): string {
    const p = new URLSearchParams()
    for (const k of ['range', 'from', 'to', 'scope', 'collection', 'locale'] as const)
      if (q[k] && !(k === 'range' && q[k] === '30')) p.set(k, q[k] as string)
    if (q.range !== 'custom') {
      p.delete('from')
      p.delete('to')
    }
    return p.toString()
  }
  go(changes: Record<string, string | undefined>) {
    const q: Record<string, string> = { ...this.state }
    for (const [k, v] of Object.entries(changes)) {
      if (v) q[k] = v
      else delete q[k]
    }
    const p = new URLSearchParams(this.serverQuery(q))
    if (q.measure === 'views') p.set('measure', 'views')
    const qs = p.toString()
    this.dispatchEvent(new CustomEvent('navigate', { detail: `/p/audience${qs ? `?${qs}` : ''}` }))
  }

  async load(qs: string) {
    const api = this.props.api as Api | undefined
    if (!api || qs === this.#loadedFor) return
    this.#loadedFor = qs
    this.busy = true
    try {
      const report = (await api(
        'GET',
        `/analytics/audience/report.json${qs ? `?${qs}` : ''}`,
      )) as AudienceReport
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
  retry() {
    this.#loadedFor = null
    this.update()
  }
  update() {
    if (!this.shadowRoot) return
    const qs = this.serverQuery(this.state)
    if (qs !== this.#loadedFor) {
      void this.load(qs)
      this.busy = true
    }
    this.render()
  }

  // ---------- Drawing ----------

  valueName(dim: Dim, value: string): string {
    if (dim === 'referrer') {
      if (value === 'direct') return this.t('direct')
      if (value === '*other') return this.t('otherSites')
      return NAMES[value] ?? value
    }
    if (dim === 'device') return value in ICONS ? this.t(value as Key) : value
    if (dim === 'country') {
      if (!/^[A-Z]{2}$/.test(value)) return this.t('unknown')
      try {
        return new Intl.DisplayNames([this.uiLang], { type: 'region' }).of(value) ?? value
      } catch {
        return value
      }
    }
    if (dim === 'browser') return BROWSERS[value] ?? this.t('rest')
    return SYSTEMS[value] ?? this.t('rest')
  }

  card(r: AudienceReport, dim: Dim, measure: 'views' | 'uniques'): string {
    const values = r.dimensions[dim] as readonly Value[]
    // Values that are already "the rest": they join the card's "Others" row.
    const restValues = new Set(dim === 'referrer' ? ['*other'] : ['other'])
    const top = cardRows(values, measure, restValues)
    const total = top.total
    // "Unknown" is not a country: it goes last, before "Others".
    const unknown = (row: { value: string; rest?: boolean }) =>
      dim === 'country' && !row.rest && !/^[A-Z]{2}$/.test(row.value)
    const rows = [
      ...top.rows.filter((row) => !row.rest && !unknown(row)),
      ...top.rows.filter(unknown),
      ...top.rows.filter((row) => row.rest),
    ]
    const unit =
      measure === 'uniques'
        ? this.t(dim === 'referrer' ? 'unitVisitors' : 'unitPeople')
        : this.t(dim === 'referrer' ? 'unitEntries' : 'unitViews')
    const items = rows
      .map((row) => {
        const share = total ? row.n / total : 0
        const name = row.rest
          ? this.t(dim === 'referrer' ? 'otherSites' : 'rest')
          : this.valueName(dim, row.value)
        const inApp =
          dim === 'browser' && IN_APP.has(row.value)
            ? ` <span class="tag">${esc(this.t('inApp'))}</span>`
            : ''
        const icon = dim === 'device' && ICONS[row.value] ? svg(ICONS[row.value] as string) : ''
        return `<li class="row${row.rest ? ' rest' : ''}">
          <span class="name"><span class="fill" style="--w:${(share * 100).toFixed(1)}%" aria-hidden="true"></span>${icon}<span>${esc(name)}${inApp}</span></span>
          <span class="val num">${this.number(row.n)}<span class="sr-only"> ${esc(unit)}</span></span>
          <span class="pct num">${this.percent(share)}</span>
        </li>`
      })
      .join('')
    const wide = dim === 'referrer'
    return `<section class="card dim${wide ? ' wide' : ''}" aria-labelledby="h-${dim}">
      <div class="dim-head"><h2 id="h-${dim}">${esc(this.t(dim))}</h2><span class="unit">${esc(unit)} · <span class="num">${this.number(total)}</span></span></div>
      ${wide ? `<p class="note">${esc(this.t('referrerNote'))}</p>` : ''}
      ${items ? `<ul class="rows${wide ? ' two' : ''}">${items}</ul>` : `<p class="none">${esc(this.t('noneYet'))}</p>`}
      ${wide && items ? `<p class="foot">${esc(this.t('referrerFoot'))}</p>` : ''}
    </section>`
  }

  body(r: AudienceReport): string {
    const q = this.state
    const apiPath = this.settings.apiPath ?? '/api/cms'
    const qs = this.serverQuery(q)
    const csv = `${apiPath}/analytics/audience/export.csv${qs ? `?${qs}` : ''}`
    const people = !r.ipUnknown && q.measure !== 'views'
    const measure = people ? 'uniques' : 'views'
    const name = (l: unknown) =>
      typeof l === 'string'
        ? l
        : ((l as Record<string, string>)[this.uiLang] ?? Object.values(l as object)[0] ?? '')
    const ranges = RANGES.map(
      (x) =>
        `<button type="button" data-range="${x}" data-k="range-${x}" aria-pressed="${q.range === x}">${esc(this.t(x === 'custom' || x === 'all' ? x : (`r${x}` as Key)))}</button>`,
    ).join('')
    const measures = (['people', 'views'] as const)
      .map(
        (m) =>
          `<button type="button" data-measure="${m}" data-k="measure-${m}" aria-pressed="${(m === 'people') === people}"${m === 'people' && r.ipUnknown ? ` aria-disabled="true" aria-describedby="no-ip" title="${esc(this.t('needsProxy'))}"` : ''}>${esc(this.t(m))}</button>`,
      )
      .join('')
    // Content only: no "Other pages" to choose, unless it is the choice.
    const choices = r.collections.filter(
      (c) => c.slug !== PAGES || r.scope === 'site' || q.collection === PAGES,
    )
    const scopes = r.pages
      ? `<div class="seg" role="group" aria-label="${esc(this.t('scope'))}">${(
          ['site', 'content'] as const
        )
          .map(
            (x) =>
              `<button type="button" data-scope="${x}" data-k="scope-${x}" aria-pressed="${r.scope === x}">${esc(this.t(x === 'site' ? 'site' : 'contentOnly'))}</button>`,
          )
          .join('')}</div>`
      : ''
    const collections =
      choices.length > 1
        ? `<label class="f">${esc(this.t('collection'))}<select data-k="collection" data-filter="collection">
            <option value="">${esc(this.t('allCollections'))}</option>
            ${choices.map((c) => `<option value="${esc(c.slug)}"${q.collection === c.slug ? ' selected' : ''}>${esc(name(c.label))}</option>`).join('')}
          </select></label>`
        : ''
    const locales =
      r.locales.length > 1
        ? `<label class="f">${esc(this.t('locale'))}<select data-k="locale" data-filter="locale">
            <option value="">${esc(this.t('allLocales'))}</option>
            ${r.locales.map((l) => `<option value="${esc(l)}"${q.locale === l ? ' selected' : ''}>${esc(l)}</option>`).join('')}
          </select></label>`
        : ''
    const empty = r.totals.views === 0 && r.totals.entries === 0
    const filtered = Boolean(q.collection || q.locale)
    const times = this.t('unitTimes') ? ` <small>${esc(this.t('unitTimes'))}</small>` : ''
    const stats = `<div class="card stats">
      <div class="stat"><div class="label">${esc(this.t('readers'))}</div><div class="value num">${r.ipUnknown ? '—' : this.number(r.totals.uniques)} <small>${esc(this.t('unitPeople'))}</small></div>${r.ipUnknown ? `<div class="hint">${esc(this.t('needsProxy'))}</div>` : ''}</div>
      <div class="stat"><div class="label">${esc(this.t('viewsTotal'))}</div><div class="value num">${this.number(r.totals.views)}${times}</div></div>
      <div class="stat"><div class="label">${esc(this.t('entries'))}</div><div class="value num">${this.number(r.totals.entries)}${times}</div><div class="hint">${esc(this.t('entriesHint'))}</div></div>
    </div>`
    const content = empty
      ? filtered
        ? `<div class="card empty" role="status"><h2>${esc(this.t('emptyFilteredTitle'))}</h2><p>${esc(this.t('emptyFiltered'))}</p><button type="button" class="btn" data-clear data-k="clear">${esc(this.t('clearFilters'))}</button></div>`
        : `<div class="card empty" role="status"><h2>${esc(this.t('emptyTitle'))}</h2><p>${esc(this.t('empty'))}</p>${q.range !== 'all' ? `<button type="button" class="btn" data-range="all" data-k="see-all">${esc(this.t('seeAll'))}</button>` : ''}</div>`
      : `${stats}<div class="grid">${DIMS.map((d) => this.card(r, d, measure)).join('')}</div>`
    return `
      <p class="sub">${esc(this.t('sub', { tz: r.timeZone }))}</p>
      ${this.failed && !this.busy ? `<div class="error" role="alert"><span>${esc(this.t('failedStale'))}</span><button type="button" class="btn" data-retry data-k="retry">${esc(this.t('retry'))}</button></div>` : ''}
      <div class="bar" role="group" aria-label="${esc(this.t('filters'))}">
        <div class="seg" role="group" aria-label="${esc(this.t('ranges'))}">${ranges}</div>
        <span class="custom"${q.range === 'custom' ? '' : ' hidden'}>
          <input type="date" data-k="from" data-date="from" aria-label="${esc(this.t('from'))}" value="${esc(r.from)}" min="2000-01-01" max="${esc(r.to)}">
          <span class="faint" aria-hidden="true">–</span>
          <input type="date" data-k="to" data-date="to" aria-label="${esc(this.t('to'))}" value="${esc(r.to)}" min="${esc(r.from)}" max="${esc(r.today)}">
        </span>
        ${scopes}
        <div class="seg" role="group" aria-label="${esc(this.t('measure'))}">${measures}</div>
        <span class="spacer"></span>
        <span class="selects">${collections}${locales}</span>
        <a class="btn" href="${esc(csv)}" download data-k="export">${DOWNLOAD_ICON}${esc(this.t('export'))}</a>
      </div>
      ${r.ipUnknown ? `<p class="warn" id="no-ip">${WARN_ICON}<span>${esc(this.t('noIp'))}</span></p>` : ''}
      ${r.countryMissing ? `<p class="warn">${WARN_ICON}<span>${esc(this.t('noCountry'))}</span></p>` : ''}
      <div class="${this.busy ? 'stale' : ''}" aria-busy="${this.busy}">${content}</div>
      <details class="card how"${this.#howOpen ? ' open' : ''}>
        <summary data-k="how">${esc(this.t('how'))}</summary>
        <ul>${(['how1', 'how2', 'how3', 'how4', 'how5', ...(r.pages ? (['how6'] as const) : [])] as const).map((k) => `<li>${this.t(k)}</li>`).join('')}</ul>
      </details>`
  }

  render() {
    const root = this.shadowRoot
    if (!root) return
    const focused = (root.activeElement as HTMLElement | null)?.dataset?.k
    const r = this.report
    let body: string
    if (!r && this.failed && !this.busy)
      body = `<div class="error" role="alert"><span>${esc(this.t('failed'))}</span><button type="button" class="btn" data-retry data-k="retry">${esc(this.t('retry'))}</button></div>`
    else if (!r) body = `<p class="sub">${esc(this.t('loading'))}</p>`
    else body = this.body(r)
    root.innerHTML = `<style>${STYLE}</style>${body}`
    for (const b of root.querySelectorAll<HTMLElement>('[data-retry]'))
      b.addEventListener('click', () => this.retry())
    for (const b of root.querySelectorAll<HTMLElement>('[data-range]'))
      b.addEventListener('click', () => {
        const range = b.dataset.range
        this.go(range === 'custom' && r ? { range, from: r.from, to: r.to } : { range })
      })
    for (const b of root.querySelectorAll<HTMLElement>('[data-clear]'))
      b.addEventListener('click', () => this.go({ collection: undefined, locale: undefined }))
    // Choosing what to count starts again from every content type.
    for (const b of root.querySelectorAll<HTMLElement>('[data-scope]'))
      b.addEventListener('click', () =>
        this.go({
          scope: b.dataset.scope === 'content' ? 'content' : undefined,
          collection: undefined,
        }),
      )
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-measure]'))
      b.addEventListener('click', () => {
        if (b.getAttribute('aria-disabled') !== 'true')
          this.go({ measure: b.dataset.measure === 'views' ? 'views' : undefined })
      })
    root.querySelector<HTMLDetailsElement>('details.how')?.addEventListener('toggle', (e) => {
      this.#howOpen = (e.currentTarget as HTMLDetailsElement).open
    })
    if (r) this.wireDates(r)
    for (const s of root.querySelectorAll<HTMLSelectElement>('[data-filter]'))
      s.addEventListener('change', () =>
        this.go({ [s.dataset.filter as string]: s.value || undefined }),
      )
    if (focused) root.querySelector<HTMLElement>(`[data-k="${focused}"]`)?.focus()
  }
  /** Dates: applied a moment after the last change, or at Enter, so typing a year loads once. */
  wireDates(r: AudienceReport) {
    const root = this.shadowRoot
    const fromInput = root?.querySelector<HTMLInputElement>('[data-date="from"]')
    const toInput = root?.querySelector<HTMLInputElement>('[data-date="to"]')
    if (!fromInput || !toInput) return
    const apply = () => {
      clearTimeout(this.#dateTimer)
      const from = fromInput.value
      const to = toInput.value
      if (!from || !to || !fromInput.checkValidity() || !toInput.checkValidity()) return
      if (from !== r.from || to !== r.to || this.state.range !== 'custom')
        this.go({ range: 'custom', from, to })
    }
    for (const input of [fromInput, toInput]) {
      input.addEventListener('change', () => {
        toInput.min = fromInput.value
        fromInput.max = toInput.value
        clearTimeout(this.#dateTimer)
        this.#dateTimer = setTimeout(apply, 800)
      })
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') apply()
      })
    }
  }
}

for (const name of ['options', 'uiLocale', 'api', 'route', 'user', 'apiVersion']) {
  Object.defineProperty(AudiencePage.prototype, name, {
    get(this: AudiencePage) {
      return this.props[name]
    },
    set(this: AudiencePage, value: unknown) {
      this.props[name] = value
      this.update()
    },
  })
}

/** Called by the admin module: the package has no side effects to the bundler. */
export function defineAudiencePage() {
  if (!customElements.get('ecms-audience-page'))
    customElements.define('ecms-audience-page', AudiencePage)
}
