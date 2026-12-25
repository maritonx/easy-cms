<script setup lang="ts">
import type { AdminAction, ScheduledPublish } from '@easy-cms/core'
import {
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  Ellipsis,
  Eye,
  EyeOff,
  Link2,
  Trash2,
} from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import ActionDialog from '../components/ActionDialog.vue'
import ActivityPanel from '../components/ActivityPanel.vue'
import AiButton from '../components/AiButton.vue'
import ApiKeyCreated from '../components/ApiKeyCreated.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import DeleteDialog from '../components/DeleteDialog.vue'
import ErrorSummary from '../components/ErrorSummary.vue'
import FormSkeleton from '../components/FormSkeleton.vue'
import IdentitiesPanel from '../components/IdentitiesPanel.vue'
import LiveNotice from '../components/LiveNotice.vue'
import LivePreview from '../components/LivePreview.vue'
import LocaleSwitcher from '../components/LocaleSwitcher.vue'
import MediaPreview from '../components/MediaPreview.vue'
import PluginElement from '../components/PluginElement.vue'
import ScheduleControl from '../components/ScheduleControl.vue'
import StateDiagram from '../components/StateDiagram.vue'
import StateHistory from '../components/StateHistory.vue'
import StatusBadges from '../components/StatusBadges.vue'
import TotpPanel from '../components/TotpPanel.vue'
import TransferDialog from '../components/TransferDialog.vue'
import VersionHistory from '../components/VersionHistory.vue'
import FieldLayout from '../fields/FieldLayout.vue'
import FieldList from '../fields/FieldList.vue'
import { actionLabel, pageActions, useActions } from '../lib/actions'
import { aiFeature, loadAiStatus } from '../lib/ai'
import { ApiError, api, type Doc } from '../lib/api'
import { useComputedFields } from '../lib/computed'
import { contentLocale, localeQuery, setContentLocale } from '../lib/content-locale'
import { focusError, splitErrorPath } from '../lib/error-target'
import { initialValues, snapshot, titleOf, toFormValues } from '../lib/fields'
import { formatBytes, formatDate, label, singularize, t } from '../lib/i18n'
import { listPath } from '../lib/list-memory'
import { useLiveDocument } from '../lib/live-document'
import { useDelayedLoading } from '../lib/loading'
import { useLocalDraft } from '../lib/local-draft'
import { FORM, setPath } from '../lib/plugins'
import { remember } from '../lib/recent'
import {
  findCollection,
  isSystemAdmin,
  loadSession,
  mayHavePassword,
  session,
  setFlash,
  takeFlash,
} from '../lib/session'
import { PUBLISH_EVENT, SAVE_EVENT } from '../lib/shortcuts'
import { type Job, shownStatus } from '../lib/status'
import { notify, showMessages } from '../lib/toast'
import { hasText, missingLocales, TRANSLATION, valueIn } from '../lib/translation'

const route = useRoute()
const router = useRouter()
const slug = String(route.params.slug)
const id = route.params.id === undefined ? undefined : String(route.params.id)
const collection = findCollection(slug)
const isUsers = slug === 'users'
/** A password field: users, unless their account signs in with single sign-on only. */
const passwordField = computed(() => isUsers && canSave.value && mayHavePassword(form.value.email))
const isMedia = slug === 'media'
const published = computed(() => doc.value?.status === 'published')
// With versions and drafts, a draft of a published document is saved separately and the
// published version stays live until it is published again.
const separateDrafts = !!collection?.drafts && !!collection?.versions
const live = ref(false)
const pendingChanges = computed(() => separateDrafts && live.value && !published.value)
// What visitors see: with separate drafts the live version, otherwise the document's status.
const liveStatus = computed(() =>
  separateDrafts ? (live.value ? 'published' : 'draft') : (doc.value?.status ?? 'draft'),
)
const historyKey = ref(0)
const confirmingDiscard = ref(false)
const previewing = ref(false)
const scheduler = ref<InstanceType<typeof ScheduleControl>>()
/** Its pending scheduled publishes and unpublishes, for the status (#303). */
const jobs = ref<ScheduledPublish[]>([])
const shown = computed(() =>
  shownStatus(liveStatus.value === 'published', pendingChanges.value, jobs.value as Job[]),
)
// Side panel: live preview when open, otherwise history (both need edit rights).
const side = computed(() =>
  !collection || !canSave.value
    ? null
    : previewing.value
      ? 'preview'
      : collection.versions && id
        ? 'history'
        : null,
)

// The right-hand column: publishing and actions for a saved document, and its history.
const hasSidebar = computed(
  () =>
    !!doc.value ||
    side.value === 'history' ||
    sideFields.value.length > 0 ||
    (collection?.sidebar?.length ?? 0) > 0,
)

const form = ref<Record<string, unknown>>(collection ? initialValues(collection.fields) : {})
const password = ref('')
// Admins can email a link to set the password instead (needs email in the CMS config).
const canSendLink = computed(
  () => isUsers && session.schema?.passwordLinks === true && isSystemAdmin(session.user),
)
const sendingLink = ref(false)
/** Emails the user a link to set their password: an invitation, or a reset link. */
async function sendPasswordLink(
  userId: string | number,
  email: string,
): Promise<'invite' | 'reset' | null> {
  sendingLink.value = true
  try {
    const { sent } = await api<{ sent: 'invite' | 'reset' }>(
      'POST',
      `/users/${encodeURIComponent(String(userId))}/password-link`,
      { locale: session.schema?.locale },
    )
    notify('success', t(sent === 'invite' ? 'users.inviteSent' : 'users.resetSent', { email }))
    return sent
  } catch (e) {
    notify('error', (e as Error).message)
    return null
  } finally {
    sendingLink.value = false
  }
}
const doc = ref<Doc | null>(null)
const baseline = ref('')
const loading = ref(id !== undefined)
/** A form skeleton while the document loads (only when it is slow). */
const showSkeleton = useDelayedLoading(loading)
const saving = ref(false)
const errors = ref<Record<string, string[]>>({})
const message = ref<{ kind: 'success' | 'error'; text: string } | null>(null)
const notFound = ref(false)
const confirmingDelete = ref(false)
const flash = takeFlash()
if (flash) message.value = { kind: 'success', text: flash }
// Messages show as a toast (one at a time).
showMessages(message)

// Collection-level permissions say what is possible at all; for an existing document the
// server resolves document-level rules (e.g. "only your own") into exact answers.
const docPermissions = ref<{
  update: boolean
  delete: boolean
  actions?: string[]
  /** Why an action can't run now: shown greyed out with the reason. */
  disabled?: Record<string, string>
  /** Fields the document's state locks (ADR-0076). */
  locked?: true | string[]
} | null>(null)
const canSave = computed(
  () =>
    !!collection && (id ? (docPermissions.value?.update ?? false) : collection.permissions.create),
)
const canDelete = computed(() => !!id && (docPermissions.value?.delete ?? false))
/** Publishing (and unpublishing, scheduling) may be left out of a role (Settings → Roles). */
const canPublish = computed(() => !!collection && collection.permissions.publish !== false)
/** Without publishing, the main button saves a draft. */
const draftOnly = computed(() => !!collection?.drafts && !canPublish.value)
const readOnly = computed(() => !canSave.value)
// Media file metadata is shown above; only editable fields go in the form.
const mediaFields = computed(() => collection?.fields.filter((f) => !f.readOnly) ?? [])
/** The provider whose groups give this user their role. */
const roleFrom = ref<string>()
/** The fields, read-only where the document's state locks them (ADR-0076). */
const formFields = computed(() => {
  // A role that comes from groups at a provider is changed there (`auth.providerRoles`).
  const from = roleFrom.value
  const all = (collection?.fields ?? []).map((f) =>
    from && f.name === 'role'
      ? { ...f, readOnly: true, description: t('users.roleFromGroups', { name: from }) }
      : f,
  )
  const locked = docPermissions.value?.locked
  if (!locked || (Array.isArray(locked) && locked.length === 0)) return all
  return all.map((f) =>
    (locked === true ? f.name !== 'status' : locked.includes(f.name))
      ? { ...f, readOnly: true }
      : f,
  )
})

// The title field is the page's big heading input, and a slug made from it sits right below.
const titleField = computed(() => {
  const field = formFields.value.find((f) => f.name === collection?.useAsTitle)
  return !isMedia && field?.type === 'text' && !field.readOnly ? field : undefined
})
const slugField = computed(() =>
  titleField.value
    ? collection?.fields.find((f) => f.type === 'slug' && f.from === titleField.value?.name)
    : undefined,
)
/** Fields in the side panel (`position: 'sidebar'`). */
const sideFields = computed(() => formFields.value.filter((f) => f.position === 'sidebar'))
/** Everything else, in the main form. */
const mainFields = computed(() =>
  (isMedia ? mediaFields.value : formFields.value).filter(
    (f) => f !== titleField.value && f !== slugField.value && f.position !== 'sidebar',
  ),
)
/** Reads of the document so far: a join's list reads again with each (after an action). */
const loads = ref(0)
// Components from admin modules read the form and may set any field.
provide(FORM, {
  doc: form,
  setField: (path, value) => {
    form.value = setPath(form.value, path, value)
  },
  collection: slug,
  id: computed(() => id ?? null),
  loads,
})
const splitOpen = ref(false)

// The collection's actions (#386) that apply to this document: primary ones as buttons, the rest
// in the Actions menu. They run on what is saved, so changes are saved first.
const actions = useActions(
  () => slug,
  () => load(),
)
const docActions = computed(() =>
  (collection?.actions ?? []).filter(
    (a) => a.on.includes('document') && (docPermissions.value?.actions ?? []).includes(a.name),
  ),
)
const primaryActions = computed(() => docActions.value.filter((a) => a.primary))
/** Why an action can't run on this document now (e.g. a transition's guard), or nothing. */
const blockedReason = (action: AdminAction) => docPermissions.value?.disabled?.[action.name]
const menuActions = computed(() => docActions.value.filter((a) => !a.primary))
const actionsOpen = ref(false)
// ⌘K lists them too while this page is open.
watch(
  docActions,
  (list) => {
    pageActions.value = list.map((a) => ({
      name: a.name,
      label: actionLabel(a),
      run: () => void press(a),
    }))
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  pageActions.value = []
})
async function press(action: AdminAction) {
  actionsOpen.value = false
  if (!id) return
  if (dirty.value) {
    if (!window.confirm(t('actions.saveFirst', { action: actionLabel(action) }))) return
    // A draft where there are drafts: the action runs on the draft, as this page shows it.
    await save(collection?.drafts ? 'draft' : undefined)
    if (dirty.value || Object.keys(errors.value).length) return
  }
  actions.start(action, { id })
}
const newKey = ref<{ key: string; id: string | number } | null>(null)
async function closeNewKey() {
  const created = newKey.value
  newKey.value = null
  if (created) await router.replace(`/collections/${slug}/${created.id}`)
}
/** Replaces the form (like FieldList does), so watchers see the change. */
function setField(name: string, value: string) {
  form.value = { ...form.value, [name]: value }
}
function undoChanges() {
  form.value = JSON.parse(baseline.value) as Record<string, unknown>
  password.value = ''
  localDraft.clear()
}
// The baseline holds the form only: a password typed in is a change, never part of a snapshot.
// Nothing to lose while the document loads: the form isn't it yet (leaving then asked to confirm).
const dirty = computed(
  () => !loading.value && (snapshot(form.value) !== baseline.value || password.value !== ''),
)
/** Unsaved changes kept in this browser (passwords never are). */
const localDraft = useLocalDraft(() => `${slug}:${id ?? 'new'}`, form, dirty)
const layoutRef = ref<InstanceType<typeof FieldLayout>>()
const summary = ref<InstanceType<typeof ErrorSummary>>()
/** Side panels from admin modules: those at the top, and the rest. */
const topPanels = computed(() => (collection?.sidebar ?? []).filter((p) => p.position === 'top'))
const otherPanels = computed(() => (collection?.sidebar ?? []).filter((p) => p.position !== 'top'))

/** Opens the tab or section of a field with an error, and focuses it. */
/** Goes to the field with the error; to its language first, when that is another one. */
async function goToError(errorPath: string) {
  const locales = session.schema?.localization?.locales ?? []
  const { path, locale } = splitErrorPath(collection?.fields ?? [], errorPath, locales)
  if (locale) {
    await switchLocale(locale)
    if (contentLocale() !== locale) return
    await nextTick()
  }
  await layoutRef.value?.reveal(path)
  // The title is the heading input, unless your own form draws it (`field-<path>` then).
  focusError(document, path, collection?.editComponent ? undefined : titleField.value?.name)
}
const singular = computed(() =>
  collection ? label(collection.labels?.singular, singularize(collection.slug)) : '',
)
const heading = computed(() =>
  id
    ? titleOf(collection, { ...(doc.value ?? {}), ...form.value, id })
    : t('edit.create', { label: singular.value }),
)

// Clear a field's server error as soon as the user edits it.
watch(form, (next, prev) => {
  if (!prev || Object.keys(errors.value).length === 0) return
  const changed = Object.keys(next).filter((key) => snapshot(next[key]) !== snapshot(prev[key]))
  if (changed.length === 0) return
  errors.value = Object.fromEntries(
    Object.entries(errors.value).filter(
      ([path]) => !changed.some((key) => path === key || path.startsWith(`${key}.`)),
    ),
  )
  if (Object.keys(errors.value).length === 0 && message.value?.kind === 'error')
    message.value = null
})
watch(password, () => {
  if (errors.value.password) {
    const { password: _, ...rest } = errors.value
    errors.value = rest
  }
})

// Computed fields (ADR-0075): worked out again on the server while the editor types.
const computedFields = useComputedFields(
  () => collection?.fields ?? [],
  form,
  () => (id ? `/${slug}/${encodeURIComponent(String(id))}` : `/${slug}`),
  () => !readOnly.value,
)

function reset(values: Record<string, unknown>) {
  computedFields.reset()
  form.value = values
  password.value = ''
  baseline.value = snapshot(values)
}

// Localized fields are edited one content language at a time.
const localized = computed(() => !!contentLocale() && hasLocalized(collection?.fields ?? []))
function hasLocalized(fields: readonly { localized?: boolean; fields?: unknown }[]): boolean {
  return fields.some(
    (f) => f.localized || (Array.isArray(f.fields) && hasLocalized(f.fields as typeof fields)),
  )
}

// Languages this document still needs translating into (dots on the language buttons).
const untranslated = ref<string[]>([])
/** The document in every locale: fields translate from the default one (#358). */
const allLocales = ref<Doc | null>(null)
provide(TRANSLATION, { source: allLocales })
async function refreshTranslations() {
  const localization = session.schema?.localization
  if (!localization || !localized.value || !id) {
    untranslated.value = []
    return
  }
  try {
    const all = await api<Doc>(
      'GET',
      `/${slug}/${encodeURIComponent(String(id))}?depth=0&draft=true&locale=all`,
    )
    allLocales.value = all
    untranslated.value = missingLocales(collection?.fields ?? [], all, localization.locales)
  } catch {
    untranslated.value = []
  }
}

// "Translate missing fields" (#358): the localized text fields still empty in this locale, from
// the default one, one request each; into the form for review, with Undo for them all.
const missingHere = computed(() => {
  const from = session.schema?.localization?.defaultLocale
  const to = contentLocale()
  if (!from || !to || to === from || !id || readOnly.value) return []
  return (collection?.fields ?? []).filter(
    (f) =>
      f.localized &&
      ['text', 'textarea', 'richText'].includes(f.type) &&
      hasText(valueIn(allLocales.value, f.name, from)) &&
      !hasText(form.value[f.name]),
  )
})
const translating = ref<{ done: number; of: number } | null>(null)
async function translateMissing() {
  const fields = missingHere.value
  if (fields.length === 0 || translating.value) return
  const before = { ...form.value }
  translating.value = { done: 0, of: fields.length }
  let done = 0
  try {
    for (const field of fields) {
      const { value } = await api<{ value: unknown }>('POST', '/admin/ai/translate', {
        collection: slug,
        id,
        field: field.name,
        from: session.schema?.localization?.defaultLocale,
        to: contentLocale(),
      })
      form.value = { ...form.value, [field.name]: value }
      translating.value = { done: ++done, of: fields.length }
    }
    notify('success', t('ai.translated', { count: done }), {
      ms: 15000,
      action: { label: t('ai.undo'), run: () => (form.value = before) },
    })
  } catch (e) {
    notify('error', t('ai.translateFailed', { count: done, message: (e as Error).message }))
  } finally {
    translating.value = null
    void loadAiStatus(true)
  }
}
onMounted(() => {
  if (localized.value) void loadAiStatus()
})

async function switchLocale(next: string) {
  if (dirty.value && !window.confirm(t('locale.switchUnsaved'))) return
  setContentLocale(next)
  message.value = null
  errors.value = {}
  if (id) await load()
}

onMounted(() => load())

/** The document as this page reads it. */
const readDoc = () =>
  api<Doc>(
    'GET',
    `/${slug}/${encodeURIComponent(String(id))}?depth=0&draft=true${localeQuery({ editing: true })}`,
  )
/** Loads in progress: live changes wait for them (ADR-0070). */
const reading = ref(0)

/** What the user may do with this document, again (after a save). */
async function refreshPermissions() {
  if (!id) return
  docPermissions.value = await api<NonNullable<typeof docPermissions.value>>(
    'GET',
    `/admin/ui/access/${slug}/${encodeURIComponent(id)}`,
  ).catch(() => docPermissions.value)
}

async function load() {
  if (!collection) return
  if (!id) {
    reset(initialValues(collection.fields))
    localDraft.check()
    return
  }
  reading.value++
  try {
    const [loaded, permissions] = await Promise.all([
      readDoc(),
      api<NonNullable<typeof docPermissions.value>>(
        'GET',
        `/admin/ui/access/${slug}/${encodeURIComponent(id)}`,
      ),
    ])
    doc.value = loaded
    docPermissions.value = permissions
    live.value = separateDrafts ? await isLive() : loaded.status === 'published'
    reset(toFormValues(collection.fields, loaded))
    loads.value++
    localDraft.check()
    remember({
      to: `/collections/${slug}/${id}`,
      title: titleOf(collection, loaded),
      kind: label(collection.labels?.singular, slug),
    })
    void refreshTranslations()
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound.value = true
    else
      message.value = { kind: 'error', text: t('common.error', { message: (e as Error).message }) }
  } finally {
    loading.value = false
    reading.value--
  }
}

// --- Live updates (`realtime: true`, ADR-0070): other saves of this document ------------------

/** Deleting it here: its own `delete` must not say "deleted" while the page leaves. */
const deleting = ref(false)
const liveDoc = useLiveDocument({
  slug,
  id: () => id,
  enabled: collection?.realtime === true,
  draft: !!collection?.drafts,
  dirty: () => dirty.value,
  busy: () => saving.value || reading.value > 0 || deleting.value || actions.busy.value,
  baseline: () => baseline.value,
  updatedAt: () => doc.value?.updatedAt,
  read: readDoc,
  snapshotOf: (loaded) => (collection ? snapshot(toFormValues(collection.fields, loaded)) : ''),
  reload: async () => {
    await load()
    historyKey.value += 1
  },
})
const { gone: liveGone, confirmOverwrite } = liveDoc
/** Saving over a newer version: the status the save was for, until confirmed. */
const overwriting = ref<{ status: 'draft' | 'published' | undefined } | null>(null)

/** Whether a published version is on the site (the draft we edit may be newer). */
async function isLive(): Promise<boolean> {
  try {
    const current = await api<Doc>('GET', `/${slug}/${encodeURIComponent(String(id))}?depth=0`)
    return current.status === 'published'
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return false
    throw e
  }
}

/** Shows a document returned by an action (unpublish, discard, restore). */
function show(saved: Doc, text: string) {
  if (!collection) return
  doc.value = saved
  reset(toFormValues(collection.fields, saved))
  historyKey.value += 1
  void refreshTranslations()
  message.value = { kind: 'success', text }
}

async function action(path: 'unpublish' | 'discard-draft') {
  confirmingDiscard.value = false
  saving.value = true
  message.value = null
  try {
    const saved = await api<Doc>(
      'POST',
      `/${slug}/${encodeURIComponent(String(id))}/${path}?depth=0${localeQuery({ editing: true })}`,
    )
    if (path === 'unpublish') live.value = false
    show(saved, t(path === 'unpublish' ? 'edit.unpublished' : 'edit.discarded'))
  } catch (e) {
    message.value = {
      kind: 'error',
      text:
        e instanceof ApiError && e.status === 403 ? t('common.forbidden') : (e as Error).message,
    }
  } finally {
    saving.value = false
  }
}

async function save(status?: 'draft' | 'published', overwrite = false) {
  if (!collection || liveGone.value) return
  // Saved elsewhere since this page loaded it: ask before overwriting.
  if (id && confirmOverwrite.value && !overwrite) {
    overwriting.value = { status }
    return
  }
  overwriting.value = null
  saving.value = true
  errors.value = {}
  message.value = null
  const wasPublished = published.value
  // Without email, a new user needs a password: there is no invitation to set one. Accounts that
  // sign in with single sign-on only (break-glass accounts aside) have none.
  if (isUsers && !id && !password.value && !canSendLink.value && passwordField.value) {
    errors.value = { password: [t('users.passwordRequired')] }
    saving.value = false
    return
  }
  const body: Record<string, unknown> = { ...form.value }
  if (status) body.status = status
  if (isUsers && password.value) body.password = password.value
  try {
    const saved = id
      ? await api<Doc>(
          'PATCH',
          `/${slug}/${encodeURIComponent(id)}?depth=0${localeQuery({ editing: true })}`,
          body,
        )
      : await api<Doc>('POST', `/${slug}?depth=0${localeQuery({ editing: true })}`, body)
    doc.value = saved
    reset(toFormValues(collection.fields, saved))
    liveDoc.saved()
    // What the actions allow may follow the saved values (a transition's guard, its requires).
    if (id && collection.actions?.length) void refreshPermissions()
    localDraft.clear()
    historyKey.value += 1
    void refreshTranslations()
    if (status === 'published') live.value = true
    const text = !id
      ? t('edit.created')
      : separateDrafts && live.value && status === 'draft'
        ? t('edit.draftSaved')
        : wasPublished && status === 'draft'
          ? t('edit.unpublished')
          : t('edit.saved')
    message.value = { kind: 'success', text }
    // Editing yourself may change what you can do (role, name shown in the sidebar).
    if (isUsers && String(saved.id) === String(session.user?.id)) await loadSession()
    // A new user without a password gets an invitation to set one.
    const invited =
      !id && isUsers && !password.value && canSendLink.value
        ? (await sendPasswordLink(saved.id, String(saved.email))) === 'invite'
        : false
    if (!id) {
      setFlash(
        invited ? t('users.createdInvited', { email: String(saved.email) }) : t('edit.created'),
      )
      // A new API key is shown once; go to its page when the dialog is closed.
      if (typeof saved.key === 'string') newKey.value = { key: saved.key, id: saved.id }
      else await router.replace(`/collections/${slug}/${saved.id}`)
    }
  } catch (e) {
    if (e instanceof ApiError) {
      errors.value = e.fieldErrors
      const first = Object.keys(errors.value)[0]
      if (first) {
        // The summary takes focus; the first field's tab or section opens.
        await layoutRef.value?.reveal(first)
        void summary.value?.focus()
      }
      message.value = {
        kind: 'error',
        text: Object.keys(errors.value).length
          ? t('edit.fixErrors')
          : e.status === 403
            ? t('common.forbidden')
            : e.message,
      }
    } else {
      message.value = { kind: 'error', text: String(e) }
    }
  } finally {
    saving.value = false
  }
}

async function remove(query = '') {
  confirmingDelete.value = false
  deleting.value = true
  try {
    await api('DELETE', `/${slug}/${encodeURIComponent(String(id))}${query}`)
    password.value = ''
    baseline.value = snapshot(form.value)
    await router.push(`/collections/${slug}`)
  } catch (e) {
    deleting.value = false
    message.value = {
      kind: 'error',
      text:
        e instanceof ApiError && e.status === 403 ? t('common.forbidden') : (e as Error).message,
    }
  }
}

// Warn before losing unsaved changes (FR-ADM-08).
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value) event.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

/** ⌘S: saves as the main button would, without publishing a draft or unpublishing. */
function quickSave() {
  if (!collection || !canSave.value || saving.value || liveGone.value) return
  if (!collection.drafts) return void save()
  if (draftOnly.value) return void save('draft')
  return void save(published.value && !(separateDrafts && live.value) ? 'published' : 'draft')
}
/** ⌘⇧P: publishes. */
function quickPublish() {
  if (
    collection?.drafts &&
    canSave.value &&
    canPublish.value &&
    !draftOnly.value &&
    !saving.value &&
    !liveGone.value
  )
    void save('published')
}
onMounted(() => {
  window.addEventListener(SAVE_EVENT, quickSave)
  window.addEventListener(PUBLISH_EVENT, quickPublish)
})
onBeforeUnmount(() => {
  window.removeEventListener(SAVE_EVENT, quickSave)
  window.removeEventListener(PUBLISH_EVENT, quickPublish)
})
onBeforeRouteLeave(() => (dirty.value && !saving.value ? window.confirm(t('edit.unsaved')) : true))
</script>

<template>
  <p v-if="!collection || notFound" class="notice">
    {{ notFound ? t('edit.notFound') : t('common.notFound') }}
    <RouterLink :to="`/collections/${slug}`">{{ t('common.back') }}</RouterLink>
  </p>
  <FormSkeleton v-else-if="showSkeleton" :fields="mainFields" header />
  <template v-else-if="loading" />
  <form v-else class="editor" novalidate @submit.prevent="save(collection.drafts ? (draftOnly ? 'draft' : 'published') : undefined)">
    <header class="editor-header" data-ecms="page-header">
      <div class="title-block">
        <RouterLink :to="listPath(slug)" class="btn btn-ghost btn-sm btn-icon back" :aria-label="label(collection.labels?.plural, collection.slug)">
          <ChevronLeft :size="18" aria-hidden="true" />
        </RouterLink>
        <div class="title-text">
          <span class="crumb">{{ label(collection.labels?.plural, collection.slug) }}</span>
          <div class="title-row">
            <h1>{{ heading }}</h1>
            <!-- A scheduled date opens the schedule dialog, to change or cancel it (#303). -->
            <StatusBadges
              v-if="doc && collection.drafts"
              :status="shown"
              :editable="!!scheduler"
              @schedule="scheduler?.open()"
            />
          </div>
        </div>
      </div>
      <div class="actions">
        <div v-if="collection.editHeader?.length" class="edit-header" data-ecms="edit-header">
          <PluginElement v-for="component in collection.editHeader" :key="component.tag" :component="component" :read-only="readOnly" />
        </div>
        <button
          v-for="action in primaryActions"
          :key="action.name"
          type="button"
          :class="['btn', action.confirm?.danger && 'btn-danger']"
          :disabled="actions.busy.value || saving || !!blockedReason(action)"
          :title="blockedReason(action)"
          @click="press(action)"
        >
          {{ actionLabel(action) }}
        </button>
        <div v-if="menuActions.length" class="actions-menu">
          <button
            type="button"
            class="btn"
            :aria-expanded="actionsOpen"
            aria-haspopup="menu"
            :disabled="actions.busy.value || saving"
            @click="actionsOpen = !actionsOpen"
          >
            <Ellipsis :size="16" aria-hidden="true" />
            {{ t('actions.menu') }}
          </button>
          <div v-if="actionsOpen" class="split-menu" role="menu">
            <button
              v-for="action in menuActions"
              :key="action.name"
              type="button"
              role="menuitem"
              :class="{ danger: action.confirm?.danger }"
              :disabled="!!blockedReason(action)"
              :title="blockedReason(action)"
              @click="press(action)"
            >
              {{ actionLabel(action) }}
            </button>
          </div>
        </div>
        <LocaleSwitcher v-if="localized" :missing="untranslated" @change="switchLocale" />
        <button v-if="collection.preview && canSave" type="button" class="btn" :aria-pressed="previewing" @click="previewing = !previewing">
          <component :is="previewing ? EyeOff : Eye" :size="16" aria-hidden="true" />
          {{ previewing ? t('preview.hide') : t('preview.show') }}
        </button>
        <div v-if="canSave" class="split">
          <button type="submit" class="btn btn-primary" :class="{ 'split-main': collection.schedule && id && canPublish }" :disabled="saving || !!liveGone">
            {{
              draftOnly
                ? t('edit.saveDraft')
                : collection.drafts && !published
                ? pendingChanges
                  ? t('edit.publishChanges')
                  : t('edit.publish')
                : separateDrafts && live
                  ? t('edit.publish')
                  : t('edit.save')
            }}
          </button>
          <button
            v-if="collection.schedule && id && canPublish"
            type="button"
            class="btn btn-primary btn-icon split-toggle"
            :aria-label="t('edit.publishOptions')"
            :aria-expanded="splitOpen"
            aria-haspopup="menu"
            @click="splitOpen = !splitOpen"
          >
            <ChevronDown :size="16" aria-hidden="true" />
          </button>
          <div v-if="splitOpen" class="split-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              @click="
                splitOpen = false;
                scheduler?.open()
              "
            >
              <CalendarClock :size="15" aria-hidden="true" />
              {{ t('schedule.button') }}
            </button>
          </div>
        </div>
      </div>
    </header>

    <p v-if="readOnly" class="notice notice-warning">{{ t('edit.readOnly') }}</p>

    <div :class="['editor-body', side === 'preview' ? 'with-preview' : hasSidebar && 'with-sidebar']">
      <div class="form-body">
        <LiveNotice v-if="collection.realtime && id" :live="liveDoc" />
        <div v-if="localDraft.found.value" class="notice notice-warning local-draft" role="status">
          <span>{{ t('form.draftFound', { time: formatDate(localDraft.found.value.at) }) }}</span>
          <button type="button" class="btn btn-sm" @click="localDraft.restore()">{{ t('form.draftRestore') }}</button>
          <button type="button" class="btn btn-sm btn-ghost" @click="localDraft.clear()">{{ t('form.draftDiscard') }}</button>
        </div>
        <div v-if="missingHere.length && aiFeature('translate')" class="notice translate-bar">
          <span>{{ t('ai.missingHere', { count: missingHere.length, locale: contentLocale()?.toUpperCase() ?? '' }) }}</span>
          <AiButton
            :label="t('ai.translateMissing', { locale: session.schema?.localization?.defaultLocale?.toUpperCase() ?? '' })"
            :busy="!!translating"
            @run="translateMissing"
          />
          <span v-if="translating" class="muted small" aria-live="polite">{{ t('ai.translatingOf', translating) }}</span>
        </div>
        <ErrorSummary ref="summary" :errors="errors" :fields="collection.fields" @go="goToError" />
        <div v-if="titleField && !collection.editComponent" class="title-field">
          <label class="visually-hidden" for="doc-title">{{ label(titleField.label, titleField.name) }}</label>
          <input
            id="doc-title"
            :value="form[titleField.name] ?? ''"
            class="title-input"
            type="text"
            :maxlength="titleField.maxLength"
            :placeholder="label(titleField.label, titleField.name)"
            :aria-invalid="!!errors[titleField.name]"
            :aria-describedby="errors[titleField.name] ? 'doc-title-error' : undefined"
            :readonly="readOnly"
            @input="setField(titleField.name, ($event.target as HTMLInputElement).value)"
          />
          <p v-for="m in errors[titleField.name]" id="doc-title-error" :key="m" class="field-error">{{ m }}</p>
          <div v-if="slugField" class="slug-row">
            <Link2 :size="14" aria-hidden="true" />
            <label class="visually-hidden" for="doc-slug">{{ label(slugField.label, slugField.name) }}</label>
            <span aria-hidden="true">/</span>
            <input
              id="doc-slug"
              :value="form[slugField.name] ?? ''"
              class="slug-input"
              type="text"
              :placeholder="t('field.slugAuto')"
              :aria-invalid="!!errors[slugField.name]"
              :readonly="readOnly || slugField.readOnly"
              @input="setField(slugField.name, ($event.target as HTMLInputElement).value)"
            />
          </div>
          <p v-for="m in slugField ? errors[slugField.name] : []" :key="m" class="field-error">{{ m }}</p>
        </div>
        <template v-if="isMedia && doc">
          <MediaPreview :media="doc" />
          <p class="muted media-meta">
            <a :href="String(doc.url)" target="_blank" rel="noopener">{{ doc.filename }}</a>
            · {{ doc.mimeType }}
            <template v-if="doc.width">· {{ t('media.size', { width: String(doc.width), height: String(doc.height), size: formatBytes(doc.filesize) }) }}</template>
            <template v-else>· {{ formatBytes(doc.filesize) }}</template>
          </p>
        </template>
        <!-- Your own form (`admin.edit.component`, #390): the title, the fields and the tabs. -->
        <PluginElement
          v-if="collection.editComponent"
          :component="collection.editComponent"
          :errors="errors"
          :read-only="readOnly"
          data-ecms="edit-component"
        />
        <FieldLayout
          v-else-if="collection.layout"
          ref="layoutRef"
          v-model="form"
          :layout="collection.layout"
          :fields="mainFields"
          :errors="errors"
          :read-only="readOnly"
          :storage-key="slug"
        />
        <FieldList v-else v-model="form" :fields="mainFields" :errors="errors" :read-only="readOnly" />
        <label v-if="passwordField" class="field">
          <span class="field-label">
            {{ id ? t('edit.newPassword') : t('edit.password') }}<span v-if="!id && !canSendLink" class="field-required" aria-hidden="true">*</span>
          </span>
          <input
            v-model="password"
            class="input"
            type="password"
            autocomplete="new-password"
            :aria-invalid="!!errors.password"
            :aria-describedby="!id && canSendLink ? 'password-error password-hint' : 'password-error'"
          />
          <span v-for="m in errors.password" id="password-error" :key="m" class="field-error">{{ m }}</span>
        </label>
        <p v-if="isUsers && canSave && !id && canSendLink" id="password-hint" class="field-hint">{{ t('users.inviteHint') }}</p>
        <div v-if="id && canSendLink" class="password-link">
          <button
            type="button"
            class="btn btn-sm"
            :disabled="sendingLink"
            @click="sendPasswordLink(id, String(form.email ?? ''))"
          >
            {{ t('users.sendLink') }}
          </button>
          <span class="field-hint">{{ t('users.sendLinkHint') }}</span>
        </div>
        <!-- Admins: their authenticator app, to reset when they lost it. -->
        <TotpPanel v-if="isUsers && id && isSystemAdmin(session.user)" :user-id="id" :email="String(form.email ?? '')" class="identities" />
        <!-- Admins: the outside accounts this user signs in with (`auth.providers`). -->
        <IdentitiesPanel v-if="isUsers && id && isSystemAdmin(session.user)" :user-id="id" class="identities" @loaded="(list) => (roleFrom = list.find((i) => i.setsRole)?.name)" />
      </div>

      <LivePreview
        v-if="side === 'preview'"
        :path="id ? `/${slug}/${encodeURIComponent(id)}/preview` : `/${slug}/preview`"
        :data="form"
        :collection="slug"
        :query="localeQuery({ editing: true })"
      />
      <aside v-else-if="hasSidebar" class="sidebar" data-ecms="edit-sidebar">
        <section v-if="doc" class="card side-card" :aria-label="collection.drafts ? t('edit.publishing') : t('edit.manage')">
          <h2>{{ collection.drafts ? t('edit.publishing') : t('edit.manage') }}</h2>
          <dl class="facts">
            <div v-if="collection.drafts">
              <dt>{{ t('edit.onSite') }}</dt>
              <dd>
                <StatusBadges :status="shown" />
              </dd>
            </div>
            <div>
              <dt>{{ t('edit.lastSaved') }}</dt>
              <dd>{{ formatDate(doc.updatedAt) }}</dd>
            </div>
          </dl>
          <ScheduleControl
            v-if="collection.schedule && id && canSave && canPublish"
            ref="scheduler"
            :path="`/${slug}/${encodeURIComponent(id)}`"
            :reload-key="historyKey"
            :fields="collection.fields"
            @go="goToError"
            @change="(next) => (jobs = next)"
          />
          <div v-if="(canSave || canDelete) && !liveGone" class="side-actions">
            <button v-if="collection.schedule && id && canSave && canPublish" type="button" class="btn btn-sm" @click="scheduler?.open()">
              <CalendarClock :size="15" aria-hidden="true" />
              {{ t('schedule.button') }}
            </button>
            <template v-if="canSave && separateDrafts && live">
              <button v-if="pendingChanges" type="button" class="btn btn-sm" :disabled="saving" @click="confirmingDiscard = true">{{ t('edit.discardChanges') }}</button>
              <button v-if="canPublish" type="button" class="btn btn-sm" :disabled="saving" @click="action('unpublish')">{{ t('edit.unpublish') }}</button>
            </template>
            <button
              v-else-if="canSave && canPublish && collection.drafts && published"
              type="button"
              class="btn btn-sm"
              :disabled="saving"
              @click="save('draft')"
            >
              {{ t('edit.unpublish') }}
            </button>
            <button v-if="canDelete" type="button" class="btn btn-sm btn-danger" @click="confirmingDelete = true">
              <Trash2 :size="15" aria-hidden="true" />
              {{ t('edit.delete') }}
            </button>
          </div>
        </section>
        <section v-for="(panel, i) in topPanels" :key="`top-${i}-${panel.tag}`" class="card side-card">
          <PluginElement :component="panel" :read-only="readOnly" />
        </section>
        <section v-if="sideFields.length" class="card side-card" :aria-label="t('edit.details')">
          <h2>{{ t('edit.details') }}</h2>
          <FieldList v-model="form" :fields="sideFields" :errors="errors" :read-only="readOnly" />
        </section>
        <section v-for="(panel, i) in otherPanels" :key="`${i}-${panel.tag}`" class="card side-card">
          <PluginElement :component="panel" :read-only="readOnly" />
        </section>
        <VersionHistory
          v-if="side === 'history' && id"
          :path="`/${slug}/${encodeURIComponent(id)}`"
          :fields="collection.fields"
          :drafts="collection.drafts"
          :can-restore="canSave"
          :reload-key="historyKey"
          :query="localeQuery({ editing: true })"
          @restored="(d) => show(d as Doc, t('history.restored'))"
        />
        <!-- Where its state machine is, and where it can go (ADR-0076). -->
        <StateDiagram
          v-if="collection.stateGraph && collection.stateField"
          :graph="collection.stateGraph"
          :state="String(doc?.[collection.stateField] ?? collection.stateGraph.initial)"
          :field="collection.fields.find((f) => f.name === collection?.stateField)"
          :label-of="(name: string) => {
            const action = collection?.actions?.find((a) => a.name === name)
            return action ? actionLabel(action) : (collection?.stateGraph?.transitions.find((tr) => tr.name === name)?.label ?? name)
          }"
          :available="id ? docActions.map((a) => a.name) : []"
          :blocked="(id && docPermissions?.disabled) || {}"
        />
        <!-- Its state history (ADR-0076). -->
        <StateHistory
          v-if="collection.stateField && id"
          :collection="slug"
          :doc="id"
          :field="collection.fields.find((f) => f.name === collection?.stateField)"
          :label-of="(name: string) => {
            const action = collection?.actions?.find((a) => a.name === name)
            return action ? actionLabel(action) : name
          }"
          :reload-key="`${historyKey}:${String(doc?.updatedAt)}`"
        />
        <!-- Who changed this document, from the audit log (`audit`). -->
        <ActivityPanel v-if="session.schema?.views.audit && id" :target="slug" :doc="id" :reload-key="historyKey" />
      </aside>
    </div>

    <footer v-if="canSave" class="save-bar">
      <span class="save-state">
        <template v-if="dirty"><span class="dot" aria-hidden="true" />{{ t('edit.unsavedChanges') }}</template>
        <template v-else-if="doc">{{ t('edit.savedAt', { date: formatDate(doc.updatedAt) }) }}</template>
        <template v-else>{{ t('edit.notSaved') }}</template>
      </span>
      <div class="save-actions">
        <button v-if="dirty && id" type="button" class="btn btn-ghost" :disabled="saving" @click="undoChanges">{{ t('edit.undoChanges') }}</button>
        <button
          v-if="collection.drafts && !draftOnly && (!published || (separateDrafts && live))"
          type="button"
          class="btn"
          :disabled="saving || !!liveGone"
          @click="save('draft')"
        >
          {{ t('edit.saveDraft') }}
        </button>
      </div>
    </footer>

    <ActionDialog
      :pending="actions.pending.value"
      :errors="actions.errors.value"
      :busy="actions.busy.value"
      @submit="actions.submit"
      @cancel="actions.cancel"
    />
    <ConfirmDialog
      :open="!!overwriting"
      :message="t('live.confirmOverwrite')"
      :confirm-label="t('live.overwrite')"
      @confirm="save(overwriting?.status, true)"
      @cancel="overwriting = null"
    />
    <ConfirmDialog
      :open="confirmingDiscard"
      :message="t('edit.confirmDiscard')"
      :confirm-label="t('edit.discardChanges')"
      @confirm="action('discard-draft')"
      @cancel="confirmingDiscard = false"
    />
    <!-- Deleting a user with roles (`auth.rbac`): who gets the documents they own. -->
    <TransferDialog
      v-if="isUsers && session.schema?.rbac && id"
      :open="confirmingDelete"
      :user-ids="[id]"
      :message="t('edit.confirmDelete')"
      @confirm="remove"
      @cancel="confirmingDelete = false"
    />
    <DeleteDialog
      v-else
      :open="confirmingDelete"
      :collection="collection"
      :doc="id ? { id, title: titleOf(collection, { ...(doc ?? {}), id }) } : null"
      :message="t('edit.confirmDelete')"
      @confirm="remove()"
      @cancel="confirmingDelete = false"
    />
  </form>
  <ApiKeyCreated v-if="newKey" :api-key="newKey.key" @close="closeNewKey" />
</template>

<style scoped>
.translate-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
}
/* A bar across the page: offsets the content padding (--page-x / --page-top). */
.editor-header {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  margin: calc(-1 * var(--page-top)) calc(-1 * var(--page-x)) 1.75rem;
  padding: 0.85rem var(--page-x);
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}
.title-block {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}
.back {
  margin-left: -0.4rem;
}
.title-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}
.crumb {
  color: var(--faint);
  font-size: 0.85rem;
}
.title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.4rem 0.6rem;
  min-width: 0;
}
.title-row h1 {
  font-size: 1.1rem;
  font-weight: 600;
  letter-spacing: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 36rem;
}
.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.5rem;
}
.edit-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.split {
  position: relative;
  display: inline-flex;
}
.split-main {
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}
.split-toggle {
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
  border-left: 1px solid color-mix(in srgb, var(--accent-text) 25%, transparent);
  width: 2.4rem;
}
.actions-menu {
  position: relative;
}
.split-menu button.danger {
  color: var(--danger);
}
.split-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 0.35rem);
  z-index: 10;
  min-width: 11rem;
  padding: 0.35rem;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: var(--shadow);
}
.split-menu button {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  width: 100%;
  min-height: 2.25rem;
  padding: 0 0.6rem;
  border: 0;
  border-radius: 6px;
  background: none;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.split-menu button:hover {
  background: var(--surface-2);
}
.editor-body.with-sidebar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 21rem;
  align-items: start;
  gap: 2rem;
}
.editor-body.with-preview {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: start;
  gap: 1.5rem;
}
.local-draft {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.local-draft span {
  flex: 1 1 14rem;
}
.form-body {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  max-width: 54rem;
  min-width: 0;
}
.title-field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}
.title-input {
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 2.15rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.25;
  outline: none;
}
.title-input::placeholder {
  color: var(--faint);
}
.title-input[aria-invalid="true"] {
  text-decoration: underline wavy var(--danger);
  text-underline-offset: 6px;
}
.slug-row {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  color: var(--faint);
  font-size: 0.9rem;
}
.slug-input {
  flex: 1;
  min-width: 8rem;
  padding: 0.15rem 0.35rem;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-weight: 500;
}
.slug-input:hover {
  border-color: var(--border);
}
.slug-input:focus {
  outline: none;
  border-color: var(--focus);
  background: var(--surface);
}
.sidebar {
  position: sticky;
  top: 6rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.side-card {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  padding: 1.1rem;
}
.side-card h2 {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
}
.facts {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  margin: 0;
}
.facts div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.facts dt {
  color: var(--text-muted);
}
.facts dd {
  margin: 0;
  text-align: right;
}
.side-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding-top: 0.9rem;
  border-top: 1px solid var(--border);
}
.side-actions .btn {
  flex: 1 1 auto;
}
/* The form fills the screen, so the save bar sits at the bottom even on short pages. */
form {
  display: flex;
  flex-direction: column;
  min-height: calc(100vh - var(--page-top) - var(--page-bottom));
}
.editor-body {
  margin-bottom: 2rem;
}
/* Pinned to the bottom of the screen, across the page. */
.save-bar {
  margin-top: auto !important;
  position: sticky;
  bottom: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin: 2rem calc(-1 * var(--page-x)) calc(-1 * var(--page-bottom));
  padding: 0.75rem var(--page-x);
  background: var(--surface);
  border-top: 1px solid var(--border);
}
.save-state {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--text-muted);
}
.dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--warning-text);
}
.save-actions {
  display: flex;
  gap: 0.5rem;
}
@media (max-width: 1100px) {
  .editor-body.with-sidebar,
  .editor-body.with-preview {
    grid-template-columns: 1fr;
  }
  .sidebar {
    position: static;
  }
}
@media (max-width: 900px) {
  /* The app's top bar is sticky there; keep this bar in the flow. */
  .editor-header {
    position: static;
  }
  .title-input {
    font-size: 1.6rem;
  }
}
.notice-warning {
  margin-bottom: 1rem;
}
.media-meta {
  margin: -0.5rem 0 0;
  font-size: 0.85rem;
}
.password-link {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
}
.identities {
  margin-top: 1rem;
  padding: 1rem 1.1rem;
}
</style>
