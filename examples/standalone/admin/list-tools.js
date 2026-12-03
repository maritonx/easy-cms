// Components in the posts' headers (#508), written by hand like reading-time.js:
// - <ecms-post-status-filter> above the list: All / Drafts / Published. It sends a `query` event
//   with the list's own conditions plus its own, so the user's filters stay.
// - <ecms-post-publish-now> beside Save: sets "Published at" to now with `set-field`.
// And a layout of the posts' list (#387), beside the table and the calendar:
// - <ecms-post-cards>: the posts as cards. It gets `docs`, `page`, `totalPages`, `selection` and
//   `loading`, and sends `open` (a post's id), `select` (the ids chosen) and `query` (a page).

const words = {
  en: {
    all: 'All',
    draft: 'Drafts',
    published: 'Published',
    show: 'Show',
    now: 'Publish date: now',
    isDraft: 'Draft',
    isPublished: 'Published',
    select: 'Select',
    previous: 'Previous',
    next: 'Next',
    page: 'Page',
    of: 'of',
    untitled: 'Untitled',
  },
  th: {
    all: 'ทั้งหมด',
    draft: 'ฉบับร่าง',
    published: 'เผยแพร่แล้ว',
    show: 'แสดง',
    now: 'วันที่เผยแพร่: ตอนนี้',
    isDraft: 'ฉบับร่าง',
    isPublished: 'เผยแพร่แล้ว',
    select: 'เลือก',
    previous: 'ก่อนหน้า',
    next: 'ถัดไป',
    page: 'หน้า',
    of: 'จาก',
    untitled: 'ไม่มีชื่อ',
  },
}
const say = (element, key) => (words[element._locale] ?? words.en)[key]

class PostStatusFilter extends HTMLElement {
  set query(value) {
    this._query = value
    this.render()
  }
  set uiLocale(value) {
    this._locale = value
    this.render()
  }
  /** The list's conditions without ours (on `status`). */
  others() {
    return (this._query?.where?.and ?? []).filter((c) => !('status' in c))
  }
  current() {
    const mine = (this._query?.where?.and ?? []).find((c) => 'status' in c)
    return mine?.status?.equals ?? ''
  }
  render() {
    const current = this.current()
    this.replaceChildren()
    const group = document.createElement('div')
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', say(this, 'show'))
    group.style.display = 'flex'
    group.style.gap = '0.35rem'
    for (const status of ['', 'draft', 'published']) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = `btn btn-sm${current === status ? ' btn-primary' : ''}`
      button.setAttribute('aria-pressed', String(current === status))
      button.textContent = say(this, status || 'all')
      button.addEventListener('click', () => {
        const and = [...this.others(), ...(status ? [{ status: { equals: status } }] : [])]
        this.dispatchEvent(new CustomEvent('query', { detail: { where: { and } } }))
      })
      group.append(button)
    }
    this.append(group)
  }
}

class PostPublishNow extends HTMLElement {
  set uiLocale(value) {
    this._locale = value
    this.render()
  }
  set readOnly(value) {
    this._readOnly = value
    this.render()
  }
  render() {
    this.replaceChildren()
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'btn'
    button.disabled = this._readOnly === true
    button.textContent = say(this, 'now')
    button.addEventListener('click', () =>
      this.dispatchEvent(
        new CustomEvent('set-field', {
          detail: { path: 'publishedAt', value: new Date().toISOString() },
        }),
      ),
    )
    this.append(button)
  }
}

class PostCards extends HTMLElement {
  // The admin sets each property; draw once they are all set (in the same task).
  set docs(value) {
    this._docs = value
    this.later()
  }
  set selection(value) {
    this._selection = value
    this.later()
  }
  set page(value) {
    this._page = value
    this.later()
  }
  set totalPages(value) {
    this._totalPages = value
    this.later()
  }
  set loading(value) {
    this._loading = value
    this.later()
  }
  set uiLocale(value) {
    this._locale = value
    this.later()
  }
  later() {
    if (this._pending) return
    this._pending = true
    queueMicrotask(() => {
      this._pending = false
      this.render()
    })
  }
  send(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }))
  }
  render() {
    const docs = this._docs ?? []
    const chosen = new Set((this._selection ?? []).map(String))
    this.replaceChildren()
    this.setAttribute('aria-busy', String(this._loading === true))
    const list = document.createElement('ul')
    list.style.cssText =
      'list-style:none;margin:0;padding:0;display:grid;gap:0.75rem;' +
      'grid-template-columns:repeat(auto-fill,minmax(14rem,1fr))'
    for (const doc of docs) {
      const title = doc.title || say(this, 'untitled')
      const card = document.createElement('li')
      card.className = 'card'
      card.dataset.id = String(doc.id)
      card.style.cssText = 'padding:0.9rem;display:grid;gap:0.4rem;align-content:start'
      const check = document.createElement('input')
      check.type = 'checkbox'
      // As large as the table's boxes, and easy to hit on a phone.
      check.style.cssText = 'justify-self:start;width:1.125rem;height:1.125rem;margin:0'
      check.checked = chosen.has(String(doc.id))
      check.setAttribute('aria-label', `${say(this, 'select')} ${title}`)
      check.addEventListener('change', () => {
        const next = new Set(chosen)
        if (check.checked) next.add(String(doc.id))
        else next.delete(String(doc.id))
        this.send('select', [...next])
      })
      const open = document.createElement('button')
      open.type = 'button'
      open.style.cssText =
        'background:none;border:0;padding:0;font:inherit;font-weight:600;' +
        'color:var(--text);text-align:start;cursor:pointer'
      open.textContent = title
      open.addEventListener('click', () => this.send('open', doc.id))
      // A badge as the table shows it, with the admin's colors (they follow its theme).
      const published = doc.status === 'published'
      const status = document.createElement('span')
      status.style.cssText =
        'justify-self:start;padding:0.1rem 0.6rem;border-radius:999px;font-size:0.8rem;' +
        'font-weight:500;' +
        (published
          ? 'background:var(--success-soft);color:var(--ok)'
          : 'background:var(--surface-2);color:var(--text-muted)')
      status.textContent = say(this, published ? 'isPublished' : 'isDraft')
      card.append(check, open, status)
      list.append(card)
    }
    this.append(list)
    // Pages: a `query` event with the page; the list loads it and the URL follows.
    const page = this._page ?? 1
    const last = this._totalPages
    if (page > 1 || (last ?? 1) > page) {
      const pager = document.createElement('nav')
      pager.style.cssText = 'display:flex;gap:0.5rem;align-items:center;margin-top:0.75rem'
      const button = (key, to, disabled) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'btn'
        b.textContent = say(this, key)
        b.disabled = disabled
        b.addEventListener('click', () => this.send('query', { page: to }))
        return b
      }
      const where = document.createElement('span')
      where.style.color = 'var(--text-muted)'
      where.textContent = `${say(this, 'page')} ${page}${last ? ` ${say(this, 'of')} ${last}` : ''}`
      pager.append(
        button('previous', page - 1, page <= 1),
        where,
        button('next', page + 1, !!last && page >= last),
      )
      this.append(pager)
    }
  }
}

if (!customElements.get('ecms-post-status-filter'))
  customElements.define('ecms-post-status-filter', PostStatusFilter)
if (!customElements.get('ecms-post-publish-now'))
  customElements.define('ecms-post-publish-now', PostPublishNow)
if (!customElements.get('ecms-post-cards')) customElements.define('ecms-post-cards', PostCards)
