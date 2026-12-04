import type { AdminField } from '@easy-cms/core'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { computed, defineComponent, h, provide, ref } from 'vue'
import PluginElement from '../app/src/components/PluginElement.vue'
import FieldRenderer from '../app/src/fields/FieldRenderer.vue'
import { API_VERSION, FORM, setPath } from '../app/src/lib/plugins'
import { settings } from '../app/src/lib/settings'

describe('setPath', () => {
  it('replaces nested values without touching the original', () => {
    const data = { title: 'a', meta: { title: 'm' }, links: [{ url: 'x' }, { url: 'y' }] }
    const next = setPath(data, 'meta.title', 'n')
    expect(next).toEqual({ ...data, meta: { title: 'n' } })
    expect(data.meta.title).toBe('m')
    expect(setPath(data, 'links.1.url', 'z').links).toEqual([{ url: 'x' }, { url: 'z' }])
    expect(setPath({}, 'meta.image', 5)).toEqual({ meta: { image: 5 } })
    expect(setPath(data, 'title', null).title).toBeNull()
  })
})

/** A test element that records what the admin sets and can send events back. */
class TestElement extends HTMLElement {
  declare value: unknown
  declare doc: Record<string, unknown>
  declare options: Record<string, unknown>
  declare apiVersion: number
  declare path: string
}
customElements.define('ecms-test', TestElement)

/** Mounts `inner` inside an edit page that provides the form context. */
function withForm(inner: () => ReturnType<typeof h>, initial: Record<string, unknown>) {
  const form = ref(initial)
  const Page = defineComponent({
    setup() {
      provide(FORM, {
        doc: form,
        setField: (path, value) => {
          form.value = setPath(form.value, path, value)
        },
        collection: 'posts',
        id: computed(() => 1),
      })
      return inner
    },
  })
  return { wrapper: mount(Page, { attachTo: document.body }), form }
}

describe('PluginElement', () => {
  it('passes the context as properties and applies set-field', async () => {
    const { wrapper, form } = withForm(
      () =>
        h(PluginElement, { component: { tag: 'ecms-test', props: { max: 60 } }, readOnly: false }),
      { title: 'Hello', meta: { title: '' } },
    )
    await flushPromises()
    const element = wrapper.element.querySelector('ecms-test') as TestElement
    expect(element).toBeTruthy()
    expect(element.apiVersion).toBe(API_VERSION)
    expect(element.options).toEqual({ max: 60 })
    expect(element.doc).toEqual({ title: 'Hello', meta: { title: '' } })

    element.dispatchEvent(
      new CustomEvent('set-field', { detail: { path: 'meta.title', value: 'Hi' } }),
    )
    await flushPromises()
    expect(form.value).toEqual({ title: 'Hello', meta: { title: 'Hi' } })
    // The element sees the new form.
    expect(element.doc.meta).toEqual({ title: 'Hi' })
    wrapper.unmount()
  })

  it('shows a hint when no module defines the tag', async () => {
    const wrapper = mount(PluginElement, { props: { component: { tag: 'ecms-nowhere' } } })
    await flushPromises()
    expect(wrapper.text()).toContain('ecms-nowhere')
  })

  it('in Studio, says the component shows once the project is exported', async () => {
    settings.studio = { origin: 'https://studio.test' }
    try {
      const wrapper = mount(PluginElement, { props: { component: { tag: 'ecms-elsewhere' } } })
      await flushPromises()
      expect(wrapper.text()).toContain('shows once the project is exported')
    } finally {
      delete settings.studio
    }
  })

  it('above a list: gives the collection and query, and passes query events on (#508)', async () => {
    const query = {
      where: { and: [{ status: { equals: 'new' } }] },
      sort: '-updatedAt',
      search: '',
      page: 1,
      limit: 25,
    }
    const wrapper = mount(PluginElement, {
      props: { component: { tag: 'ecms-test' }, collection: 'orders', query },
      attachTo: document.body,
    })
    await flushPromises()
    const element = wrapper.element.querySelector('ecms-test') as TestElement & {
      collection: string
      query: typeof query
    }
    expect(element.collection).toBe('orders')
    expect(element.query).toEqual(query)
    // A copy: changing it doesn't change the list's.
    element.query.where.and.push({ title: { like: 'x' } })
    expect(query.where.and).toHaveLength(1)
    element.dispatchEvent(new CustomEvent('query', { detail: { where: {}, page: 2 } }))
    // Bubbling native events and details that aren't objects are ignored.
    element.dispatchEvent(new CustomEvent('query', { detail: 'nope' }))
    expect(wrapper.emitted('query')).toEqual([[{ where: {}, page: 2 }]])
    await wrapper.setProps({ query: { ...query, page: 3 } })
    expect(element.query.page).toBe(3)
    wrapper.unmount()
  })

  it('in a list’s layout: gives its documents and state, and passes select and open on (#387)', async () => {
    const query = { where: {}, sort: '-updatedAt', search: '', page: 2, limit: 24 }
    const list = {
      docs: [
        { id: 1, title: 'A' },
        { id: 2, title: 'B' },
      ],
      total: 30,
      totalMore: false,
      page: 2,
      totalPages: 2,
      selection: [2],
      loading: false,
    }
    const wrapper = mount(PluginElement, {
      props: { component: { tag: 'ecms-test' }, collection: 'orders', query, list },
      attachTo: document.body,
    })
    await flushPromises()
    const element = wrapper.element.querySelector('ecms-test') as TestElement &
      Omit<typeof list, 'docs'> & { docs: { id: number; title: string }[] }
    expect(element.docs).toEqual(list.docs)
    expect([element.total, element.totalPages, element.page]).toEqual([30, 2, 2])
    expect(element.selection).toEqual([2])
    expect(element.loading).toBe(false)
    // Copies: changing them doesn't change the list.
    const [first] = element.docs
    if (first) first.title = 'changed'
    expect(list.docs[0]?.title).toBe('A')
    element.dispatchEvent(new CustomEvent('select', { detail: [1, '2', null] }))
    element.dispatchEvent(new CustomEvent('select', { detail: 'nope' }))
    element.dispatchEvent(new CustomEvent('open', { detail: 1 }))
    element.dispatchEvent(new CustomEvent('open', { detail: '' }))
    expect(wrapper.emitted('select')).toEqual([[[1, '2']]])
    expect(wrapper.emitted('open')).toEqual([[1]])
    await wrapper.setProps({ list: { ...list, loading: true } })
    expect(element.loading).toBe(true)
    wrapper.unmount()
  })

  it('ignores select and open outside a layout, and leaves its properties undefined', async () => {
    const wrapper = mount(PluginElement, {
      props: { component: { tag: 'ecms-test' } },
      attachTo: document.body,
    })
    await flushPromises()
    const element = wrapper.element.querySelector('ecms-test') as TestElement & { docs?: unknown }
    expect(element.docs).toBeUndefined()
    element.dispatchEvent(new CustomEvent('select', { detail: [1] }))
    element.dispatchEvent(new CustomEvent('open', { detail: 1 }))
    expect(wrapper.emitted('select')).toBeUndefined()
    expect(wrapper.emitted('open')).toBeUndefined()
    wrapper.unmount()
  })

  it('in place of the form: gives the save’s errors by path, one message each (#390)', async () => {
    const wrapper = mount(PluginElement, {
      props: {
        component: { tag: 'ecms-test' },
        errors: { title: ['Required', 'Too short'], 'meta.title': ['Too long'], empty: [] },
      },
      attachTo: document.body,
    })
    await flushPromises()
    const element = wrapper.element.querySelector('ecms-test') as TestElement & {
      errors: Record<string, string>
    }
    expect(element.errors).toEqual({ title: 'Required Too short', 'meta.title': 'Too long' })
    await wrapper.setProps({ errors: {} })
    expect(element.errors).toEqual({})
    wrapper.unmount()
  })

  it('leaves errors undefined for other components', async () => {
    const wrapper = mount(PluginElement, {
      props: { component: { tag: 'ecms-test' } },
      attachTo: document.body,
    })
    await flushPromises()
    const element = wrapper.element.querySelector('ecms-test') as TestElement & { errors?: unknown }
    expect(element.errors).toBeUndefined()
    wrapper.unmount()
  })

  it('ignores query events outside a list', async () => {
    const wrapper = mount(PluginElement, {
      props: { component: { tag: 'ecms-test' } },
      attachTo: document.body,
    })
    await flushPromises()
    const element = wrapper.element.querySelector('ecms-test') as TestElement
    element.dispatchEvent(new CustomEvent('query', { detail: { page: 2 } }))
    expect(wrapper.emitted('query')).toBeUndefined()
    wrapper.unmount()
  })
})

describe('FieldRenderer with components', () => {
  it('uses a component instead of the input and emits its change events', async () => {
    const field: AdminField = {
      name: 'color',
      type: 'text',
      admin: { component: { tag: 'ecms-test' }, after: [{ tag: 'ecms-test' }] },
    }
    const wrapper = mount(FieldRenderer, {
      props: { field, modelValue: '#fff', path: 'color', errors: {}, readOnly: false },
      attachTo: document.body,
    })
    await flushPromises()
    expect(wrapper.find('input').exists()).toBe(false)
    const [input, after] = wrapper.element.querySelectorAll('ecms-test') as unknown as TestElement[]
    expect(input?.value).toBe('#fff')
    expect(after?.path).toBe('color')

    // A native change event from inside the element is not a value.
    input?.dispatchEvent(new Event('change', { bubbles: true }))
    input?.dispatchEvent(new CustomEvent('change', { detail: '#000' }))
    expect(wrapper.emitted('update:modelValue')).toEqual([['#000']])
    wrapper.unmount()
  })
})
