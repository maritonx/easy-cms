<script setup lang="ts">
import { Maximize2, Trash2, X } from '@lucide/vue'
import { computed, nextTick, onMounted, provide, ref, useId } from 'vue'
import FieldList from '../fields/FieldList.vue'
import { ApiError, api, type Doc, forbiddenText } from '../lib/api'
import { contentLocale, localeQuery, setContentLocale } from '../lib/content-locale'
import { focusError, splitErrorPath } from '../lib/error-target'
import { initialValues, snapshot, titleOf, toFormValues } from '../lib/fields'
import { label, singularize, t } from '../lib/i18n'
import { useLiveDocument } from '../lib/live-document'
import { useDelayedLoading } from '../lib/loading'
import { FORM, setPath } from '../lib/plugins'
import { findCollection, mayHavePassword, session } from '../lib/session'
import { notify } from '../lib/toast'
import { missingLocales, TRANSLATION } from '../lib/translation'
import ConfirmDialog from './ConfirmDialog.vue'
import DeleteDialog from './DeleteDialog.vue'
import ErrorSummary from './ErrorSummary.vue'
import FormSkeleton from './FormSkeleton.vue'
import LiveNotice from './LiveNotice.vue'
import LocaleSwitcher from './LocaleSwitcher.vue'
import PluginElement from './PluginElement.vue'

/**
 * Creates or edits one document in a panel over the page: from a list of a small collection
 * (`editIn: 'drawer'`), or from a relationship field to create what it should point to.
 */
const props = defineProps<{
  slug: string
  /** `null` creates a new document. */
  id: string | null
  /** Starting values for a new document, e.g. the title typed in a relationship field. */
  initial?: Record<string, unknown> | undefined
}>()
const emit = defineEmits<{
  saved: [doc: Doc, created: boolean]
  deleted: []
  close: []
}>()

const collection = findCollection(props.slug)
const isUsers = props.slug === 'users'
const headingId = useId()
const dialog = ref<HTMLDialogElement>()
/** A link of the error summary: the input in this drawer (the page behind may have the same ids). */
/** Goes to the field with the error; to its language first, when that is another one. */
async function goToError(errorPath: string) {
  const locales = session.schema?.localization?.locales ?? []
  const { path, locale } = splitErrorPath(collection?.fields ?? [], errorPath, locales)
  if (locale) {
    await switchLocale(locale)
    if (contentLocale() !== locale) return
    await nextTick()
  }
  if (dialog.value) focusError(dialog.value, path)
}

/** Errors in another language: the form shows none of them, as it has one language at a time. */
const otherLanguageErrors = computed(() => {
  const locales = session.schema?.localization?.locales ?? []
  return Object.fromEntries(
    Object.entries(errors.value).filter(
      ([path]) => splitErrorPath(collection?.fields ?? [], path, locales).locale,
    ),
  )
})

const form = ref<Record<string, unknown>>({})
/** Beside your own form (`admin.edit.component`): the fields of the side column. */
const sideFields = computed(() => collection?.fields.filter((f) => f.position === 'sidebar') ?? [])
const password = ref('')
const doc = ref<Doc | null>(null)
const baseline = ref('')
const loading = ref(props.id !== null)
/** A form skeleton while the document loads (only when it is slow). */
const showSkeleton = useDelayedLoading(loading)
const saving = ref(false)
const errors = ref<Record<string, string[]>>({})
const permissions = ref<{ update: boolean; delete: boolean } | null>(null)
const confirmingDelete = ref(false)

const canSave = computed(() =>
  props.id === null ? !!collection?.permissions.create : (permissions.value?.update ?? false),
)
const canDelete = computed(() => props.id !== null && (permissions.value?.delete ?? false))
// Nothing to lose while the document loads: the form isn't it yet.
const dirty = computed(
  () => !loading.value && snapshot([form.value, password.value]) !== baseline.value,
)
const singular = computed(() =>
  collection ? label(collection.labels?.singular, singularize(collection.slug)) : '',
)
const heading = computed(() =>
  props.id === null
    ? t('edit.create', { label: singular.value })
    : titleOf(collection, { ...(doc.value ?? {}), ...form.value, id: props.id }),
)
const localized = computed(
  () => !!contentLocale() && (collection?.fields.some((f) => f.localized) ?? false),
)
// Components from admin modules read the form and may set any field.
provide(FORM, {
  doc: form,
  setField: (path, value) => {
    form.value = setPath(form.value, path, value)
  },
  collection: props.slug,
  id: computed(() => props.id),
})
const fullPage = computed(() => `/collections/${props.slug}/${props.id ?? 'new'}`)

function reset(values: Record<string, unknown>) {
  form.value = values
  password.value = ''
  baseline.value = snapshot([values, ''])
}

/** The document as this drawer reads it. */
const readDoc = () =>
  api<Doc>(
    'GET',
    `/${props.slug}/${encodeURIComponent(String(props.id))}?depth=0&draft=true${localeQuery({ editing: true })}`,
  )
/** Loads in progress: live changes wait for them. */
const reading = ref(0)
/** Deleting it here: its own `delete` must not say "deleted" while the drawer closes. */
const deleting = ref(false)
// Other saves of this document, as on the edit page (`realtime: true`, ADR-0070).
const liveDoc = useLiveDocument({
  slug: props.slug,
  id: () => props.id,
  enabled: collection?.realtime === true,
  draft: !!collection?.drafts,
  dirty: () => dirty.value,
  busy: () => saving.value || reading.value > 0 || deleting.value,
  baseline: () => baseline.value,
  updatedAt: () => doc.value?.updatedAt,
  read: readDoc,
  snapshotOf: (loaded) =>
    collection ? snapshot([toFormValues(collection.fields, loaded), '']) : '',
  reload: () => load(),
})
const { gone: liveGone, confirmOverwrite } = liveDoc
/** Saving over a newer version: asked first. */
const overwriting = ref(false)

async function load() {
  if (!collection) return
  if (props.id === null) {
    reset(initialValues(collection.fields))
    if (props.initial) form.value = { ...form.value, ...props.initial }
    return
  }
  loading.value = true
  reading.value++
  try {
    const [loaded, access] = await Promise.all([
      readDoc(),
      api<{ update: boolean; delete: boolean }>(
        'GET',
        `/admin/ui/access/${props.slug}/${encodeURIComponent(props.id)}`,
      ),
    ])
    doc.value = loaded
    permissions.value = access
    reset(toFormValues(collection.fields, loaded))
    void refreshTranslations()
  } catch (e) {
    notify('error', t('common.error', { message: (e as Error).message }))
  } finally {
    loading.value = false
    reading.value--
  }
}

// Languages this document still needs translating into (dots on the language buttons).
const untranslated = ref<string[]>([])
/** The document in every locale: fields translate from the default one (#358). */
const allLocales = ref<Doc | null>(null)
provide(TRANSLATION, { source: allLocales })
async function refreshTranslations() {
  const localization = session.schema?.localization
  if (!localization || !localized.value || !props.id) {
    untranslated.value = []
    return
  }
  try {
    const all = await api<Doc>(
      'GET',
      `/${props.slug}/${encodeURIComponent(String(props.id))}?depth=0&draft=true&locale=all`,
    )
    allLocales.value = all
    untranslated.value = missingLocales(collection?.fields ?? [], all, localization.locales)
  } catch {
    untranslated.value = []
  }
}

async function switchLocale(next: string) {
  if (dirty.value && !window.confirm(t('locale.switchUnsaved'))) return
  setContentLocale(next)
  errors.value = {}
  await load()
}

async function save(overwrite = false) {
  if (!collection || !canSave.value || liveGone.value) return
  if (props.id !== null && confirmOverwrite.value && !overwrite) {
    overwriting.value = true
    return
  }
  overwriting.value = false
  saving.value = true
  errors.value = {}
  const body: Record<string, unknown> = { ...form.value }
  if (isUsers && password.value) body.password = password.value
  const created = props.id === null
  try {
    const saved = created
      ? await api<Doc>('POST', `/${props.slug}?depth=0${localeQuery({ editing: true })}`, body)
      : await api<Doc>(
          'PATCH',
          `/${props.slug}/${encodeURIComponent(String(props.id))}?depth=0${localeQuery({ editing: true })}`,
          body,
        )
    doc.value = saved
    reset(toFormValues(collection.fields, saved))
    liveDoc.saved()
    void refreshTranslations()
    notify('success', t(created ? 'edit.created' : 'edit.saved'))
    emit('saved', saved, created)
  } catch (e) {
    if (e instanceof ApiError) {
      errors.value = e.fieldErrors
      notify(
        'error',
        Object.keys(errors.value).length
          ? t('edit.fixErrors')
          : e.status === 403
            ? forbiddenText(e)
            : e.message,
      )
    } else {
      notify('error', String(e))
    }
  } finally {
    saving.value = false
  }
}

async function remove() {
  confirmingDelete.value = false
  deleting.value = true
  try {
    await api('DELETE', `/${props.slug}/${encodeURIComponent(String(props.id))}`)
    notify('success', t('list.deletedCount', { count: 1 }))
    baseline.value = snapshot([form.value, password.value])
    emit('deleted')
  } catch (e) {
    deleting.value = false
    notify(
      'error',
      e instanceof ApiError && e.status === 403 ? forbiddenText(e) : (e as Error).message,
    )
  }
}

/** Esc, the close button and a click outside all ask before losing changes. */
function close() {
  if (dirty.value && !window.confirm(t('edit.unsaved'))) return
  emit('close')
}
function onClick(event: MouseEvent) {
  // The dialog element itself is the backdrop; the panel is inside it.
  if (event.target === dialog.value) close()
}

onMounted(() => {
  dialog.value?.showModal()
  void load()
})
</script>

<template>
  <!-- At the end of <body>: never inside the page's own form (a relationship field's drawer). -->
  <Teleport to="body">
  <dialog ref="dialog" class="drawer" :aria-labelledby="headingId" @cancel.prevent="close" @click="onClick">
    <form class="panel" novalidate @submit.prevent.stop="save()">
      <header class="panel-header">
        <h2 :id="headingId">{{ heading }}</h2>
        <div class="header-actions">
          <RouterLink :to="fullPage" class="btn btn-ghost btn-sm btn-icon" :aria-label="t('drawer.openPage')" :title="t('drawer.openPage')">
            <Maximize2 :size="16" aria-hidden="true" />
          </RouterLink>
          <button type="button" class="btn btn-ghost btn-sm btn-icon" :aria-label="t('drawer.close')" @click="close">
            <X :size="18" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div class="panel-body">
        <LiveNotice v-if="collection?.realtime && id !== null" :live="liveDoc" />
        <LocaleSwitcher v-if="localized" :missing="untranslated" @change="switchLocale" />
        <FormSkeleton v-if="showSkeleton" :fields="collection?.fields ?? []" />
        <template v-else-if="loading" />
        <template v-else-if="collection">
          <p v-if="!canSave" class="notice notice-warning">{{ t('edit.readOnly') }}</p>
          <!-- Your own form (`admin.edit.component`, #390), then the side column's fields. -->
          <template v-if="collection.editComponent">
            <ErrorSummary :errors="errors" :fields="collection.fields" @go="goToError" />
            <PluginElement :component="collection.editComponent" :errors="errors" :read-only="!canSave" data-ecms="edit-component" />
            <FieldList v-model="form" :fields="sideFields" :errors="errors" :read-only="!canSave" />
          </template>
          <template v-else>
            <ErrorSummary :errors="otherLanguageErrors" :fields="collection.fields" @go="goToError" />
            <FieldList v-model="form" :fields="collection.fields" :errors="errors" :read-only="!canSave" />
          </template>
          <PluginElement v-for="(panel, i) in collection.sidebar ?? []" :key="`${i}-${panel.tag}`" :component="panel" :read-only="!canSave" />
          <label v-if="isUsers && canSave && mayHavePassword(form.email)" class="field">
            <span class="field-label">
              {{ id ? t('edit.newPassword') : t('edit.password') }}<span v-if="!id" class="field-required" aria-hidden="true">*</span>
            </span>
            <input v-model="password" class="input" type="password" autocomplete="new-password" :aria-invalid="!!errors.password" />
            <span v-for="m in errors.password" :key="m" class="field-error">{{ m }}</span>
          </label>
        </template>
      </div>

      <footer class="panel-footer">
        <button v-if="canDelete && !liveGone" type="button" class="btn btn-ghost danger" @click="confirmingDelete = true">
          <Trash2 :size="15" aria-hidden="true" />
          {{ t('edit.delete') }}
        </button>
        <span class="spacer" />
        <div v-if="collection?.editHeader?.length" class="edit-header" data-ecms="edit-header">
          <PluginElement v-for="component in collection.editHeader" :key="component.tag" :component="component" :read-only="!canSave" />
        </div>
        <button type="button" class="btn" @click="close">{{ t('common.cancel') }}</button>
        <button v-if="canSave" type="submit" class="btn btn-primary" :disabled="saving || loading || !!liveGone">{{ t('edit.save') }}</button>
      </footer>
    </form>
    <ConfirmDialog
      :open="overwriting"
      :message="t('live.confirmOverwrite')"
      :confirm-label="t('live.overwrite')"
      @confirm="save(true)"
      @cancel="overwriting = false"
    />
    <DeleteDialog
      :open="confirmingDelete"
      :collection="collection"
      :doc="id !== null ? { id, title: titleOf(collection, { ...(doc ?? {}), id }) } : null"
      :message="t('edit.confirmDelete')"
      @confirm="remove"
      @cancel="confirmingDelete = false"
    />
  </dialog>
  </Teleport>
</template>

<style scoped>
/* A modal dialog shown as a panel on the right; the dialog element is the backdrop. */
.drawer {
  position: fixed;
  inset: 0;
  width: 100vw;
  max-width: none;
  height: 100dvh;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
}
.drawer::backdrop {
  background: rgb(0 0 0 / 35%);
}
.panel {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: min(30rem, 100vw);
  background: var(--bg);
  box-shadow: var(--shadow);
  animation: slide-in 0.2s ease;
}
@keyframes slide-in {
  from {
    transform: translateX(2rem);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .panel {
    animation: none;
  }
}
.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.85rem 1rem 0.85rem 1.4rem;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}
.panel-header h2 {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 1.1rem;
  font-weight: 600;
}
.header-actions {
  display: flex;
  gap: 0.15rem;
}
.panel-body {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  flex-grow: 1;
  overflow-y: auto;
  padding: 1.4rem;
}
.panel-footer {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 1.4rem;
  background: var(--surface);
  border-top: 1px solid var(--border);
}
.edit-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.spacer {
  flex-grow: 1;
}
.danger {
  color: var(--danger);
}
</style>
