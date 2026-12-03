// Components in the posts' headers (#508), written by hand like reading-time.js:
// - <ecms-post-status-filter> above the list: All / Drafts / Published. It sends a `query` event
//   with the list's own conditions plus its own, so the user's filters stay.
// - <ecms-post-publish-now> beside Save: sets "Published at" to now with `set-field`.

const words = {
  en: {
    all: 'All',
    draft: 'Drafts',
    published: 'Published',
    show: 'Show',
    now: 'Publish date: now',
  },
  th: {
    all: 'ทั้งหมด',
    draft: 'ฉบับร่าง',
    published: 'เผยแพร่แล้ว',
    show: 'แสดง',
    now: 'วันที่เผยแพร่: ตอนนี้',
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

if (!customElements.get('ecms-post-status-filter'))
  customElements.define('ecms-post-status-filter', PostStatusFilter)
if (!customElements.get('ecms-post-publish-now'))
  customElements.define('ecms-post-publish-now', PostPublishNow)
