// The Contact global's own form (#390, `admin.edit.component`), written by hand like
// list-tools.js. It draws the fields in place of the admin's form: the admin passes `doc` (the
// form as edited), `errors` (a field's path → its message after a save) and `readOnly`, and the
// element changes fields with `set-field`. The note in the side column stays the admin's.

const words = {
  en: {
    intro: 'How visitors reach you. Shown in the site’s footer.',
    email: 'Email',
    phone: 'Phone',
    hours: 'Opening hours',
    hoursHint: 'One line per day, e.g. Mon–Fri 9:00–18:00',
  },
  th: {
    intro: 'ช่องทางที่ผู้เข้าชมติดต่อคุณได้ แสดงที่ท้ายเว็บไซต์',
    email: 'อีเมล',
    phone: 'โทรศัพท์',
    hours: 'เวลาทำการ',
    hoursHint: 'วันละหนึ่งบรรทัด เช่น จ.–ศ. 9:00–18:00',
  },
}
const FIELDS = [
  { name: 'email', type: 'email', autocomplete: 'email' },
  { name: 'phone', type: 'tel', autocomplete: 'tel' },
  { name: 'hours', multiline: true, hint: 'hoursHint' },
]

class ContactForm extends HTMLElement {
  set doc(value) {
    this._doc = value
    this.update()
  }
  set errors(value) {
    this._errors = value
    this.update()
  }
  set readOnly(value) {
    this._readOnly = value
    this.update()
  }
  set uiLocale(value) {
    if (value === this._locale) return
    this._locale = value
    this._inputs = undefined
    this.update()
  }
  say(key) {
    return (words[this._locale] ?? words.en)[key]
  }
  /** Draws the inputs once (again only when the language changes), so typing keeps its focus. */
  build() {
    this.replaceChildren()
    this._inputs = {}
    this._errorsOf = {}
    const intro = document.createElement('p')
    intro.className = 'field-hint'
    intro.textContent = this.say('intro')
    const card = document.createElement('div')
    card.className = 'card'
    card.style.cssText = 'padding:1.25rem;display:grid;gap:1rem'
    card.append(intro)
    for (const field of FIELDS) {
      // `field-<path>`: the admin's error summary links to it and focuses it.
      const id = `field-${field.name}`
      const wrap = document.createElement('div')
      wrap.className = 'field'
      const label = document.createElement('label')
      label.className = 'field-label'
      label.htmlFor = id
      label.textContent = this.say(field.name)
      const input = document.createElement(field.multiline ? 'textarea' : 'input')
      input.id = id
      input.className = 'input'
      if (field.multiline) input.rows = 4
      else input.type = field.type
      if (field.autocomplete) input.autocomplete = field.autocomplete
      input.addEventListener('input', () =>
        this.dispatchEvent(
          new CustomEvent('set-field', { detail: { path: field.name, value: input.value } }),
        ),
      )
      const error = document.createElement('p')
      error.className = 'field-error'
      error.id = `${id}-error`
      wrap.append(label, input)
      if (field.hint) {
        const hint = document.createElement('p')
        hint.className = 'field-hint'
        hint.textContent = this.say(field.hint)
        wrap.append(hint)
      }
      wrap.append(error)
      card.append(wrap)
      this._inputs[field.name] = input
      this._errorsOf[field.name] = error
    }
    this.append(card)
  }
  update() {
    if (!this._inputs) this.build()
    for (const field of FIELDS) {
      const input = this._inputs[field.name]
      const value = this._doc?.[field.name] ?? ''
      // Not while typing in it: the form follows the input, not the other way round.
      if (input !== document.activeElement && input.value !== value) input.value = value
      input.readOnly = this._readOnly === true
      const message = this._errors?.[field.name] ?? ''
      this._errorsOf[field.name].textContent = message
      this._errorsOf[field.name].hidden = !message
      input.setAttribute('aria-invalid', String(!!message))
      if (message) input.setAttribute('aria-describedby', this._errorsOf[field.name].id)
      else input.removeAttribute('aria-describedby')
    }
  }
}

if (!customElements.get('ecms-contact-form'))
  customElements.define('ecms-contact-form', ContactForm)
