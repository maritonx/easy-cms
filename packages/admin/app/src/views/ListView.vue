<script setup lang="ts">
import type {
  AdminAction,
  AdminField,
  AdminListAction,
  AdminListLayout,
  AdminListQuery,
  QueryDetail,
} from '@easy-cms/core'
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  Inbox,
  LayoutGrid,
  List as ListIcon,
  Lock,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCw,
  Rows3,
  Rows4,
  Search,
  SearchX,
  Send,
  Shield,
  Trash2,
  UserRound,
  X,
} from '@lucide/vue'
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import ActionDialog from '../components/ActionDialog.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import DeleteDialog from '../components/DeleteDialog.vue'
import DocumentDrawer from '../components/DocumentDrawer.vue'
import ExportDialog from '../components/ExportDialog.vue'
import FilterChips from '../components/FilterChips.vue'
import FilterPanel from '../components/FilterPanel.vue'
import FolderMoveDialog from '../components/FolderMoveDialog.vue'
import FolderNameDialog from '../components/FolderNameDialog.vue'
import FolderPermissionsDialog from '../components/FolderPermissionsDialog.vue'
import FolderTree from '../components/FolderTree.vue'
import LiveDot from '../components/LiveDot.vue'
import LoadingStatus from '../components/LoadingStatus.vue'
import MediaThumb from '../components/MediaThumb.vue'
import PluginElement from '../components/PluginElement.vue'
import Skeleton from '../components/Skeleton.vue'
import StatusBadges from '../components/StatusBadges.vue'
import TransferDialog from '../components/TransferDialog.vue'
import UploadDropzone from '../components/UploadDropzone.vue'
import ViewTabs from '../components/ViewTabs.vue'
import { actionLabel, useActions } from '../lib/actions'
import { ApiError, api, type Doc, type Id, type Paginated, toQuery } from '../lib/api'
import { loadBoard } from '../lib/board'
import {
  BULK_DONE,
  BULK_MAX,
  type BulkAction,
  type BulkOperation,
  type BulkResult,
  TYPE_TO_DELETE,
  trackBulk,
} from '../lib/bulk-tasks'
import { initialFor, loadRange } from '../lib/calendar'
import { contentLocale, localeName } from '../lib/content-locale'
import { titleOf } from '../lib/fields'
import { extensionOf } from '../lib/filetypes'
import {
  atLeast,
  buildTree,
  type FolderLevel,
  type FolderNode,
  foldersOn,
  folderWhere,
  loadFolders,
  pathTo,
  privateAt,
  rememberFolder,
  type FolderTree as Tree,
  within,
} from '../lib/folders'
import { formatBytes, formatDate, humanize, label, locale, singularize, t } from '../lib/i18n'
import { layoutIcon } from '../lib/icons'
import {
  type Condition,
  conditionsOfWhere,
  whereOf as conditionsWhere,
  filterFields as filterableFields,
  readConditions,
  writeConditions,
} from '../lib/list-filters'
import { leaveList, scrollFor } from '../lib/list-memory'
import {
  knownPages,
  type ListTotal,
  PAGE_SIZES,
  PageCursors,
  pageLinks,
  storeDensity,
  storedDensity,
  storedPageSize,
  storePageSize,
} from '../lib/list-pages'
import { listReaction } from '../lib/live-list'
import { useDelayedLoading } from '../lib/loading'
import { crumbsFor, isPinned, togglePin } from '../lib/nav'
import type { ListLayoutState } from '../lib/plugins'
import { type LiveChange, liveStream } from '../lib/realtime'
import {
  configState,
  createView,
  deleteView,
  loadViews,
  type SavedView,
  sameState,
  setDefaultView,
  updateView,
  type ViewState,
  type ViewTab,
  viewQuery,
} from '../lib/saved-views'
import { findCollection, session } from '../lib/session'
import { settings } from '../lib/settings'
import {
  type Job,
  liveIdsOf,
  loadSchedules,
  type ShownStatus,
  scheduledIds,
  shownStatus,
} from '../lib/status'
import { adminTimeZone } from '../lib/time-zone'
import { notify } from '../lib/toast'
import { inLocale, missingLocales } from '../lib/translation'

const route = useRoute()
const router = useRouter()
const slug = String(route.params.slug)
const collection = findCollection(slug)
const isMedia = slug === 'media'

const titleField = collection?.useAsTitle
const titleLabel = computed(() => {
  const field = collection?.fields.find((f) => f.name === titleField)
  return field ? label(field.label, field.name) : 'ID'
})

// State lives in the URL so back/forward and reloads keep it.
const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
/** Too short to search by: a title with a trigram index needs `searchMin` characters. */
const searchShort = computed(
  () => search.value !== '' && [...search.value].length < (collection?.searchMin ?? 1),
)
const page = computed(() => Math.max(1, Number(route.query.page) || 1))
const sort = computed(() =>
  typeof route.query.sort === 'string'
    ? route.query.sort
    : (collection?.defaultSort ?? (collection?.tree && titleField ? titleField : '-updatedAt')),
)
/**
 * The status menu: a condition on `status` (also from older `?status=` links), or Scheduled
 * (`?scheduled=1`: drafts waiting to be published, #303).
 */
const scheduledOnly = computed(() => route.query.scheduled === '1')
const statusFilter = computed(() => {
  if (scheduledOnly.value) return 'scheduled'
  const value = conditions.value.find((c) => c.field === 'status')?.ops.equals
  return value === 'published' || value === 'draft' ? value : ''
})
function setStatusFilter(value: string) {
  const rest = conditions.value.filter((c) => c.field !== 'status')
  const next =
    value && value !== 'scheduled' ? [...rest, { field: 'status', ops: { equals: value } }] : rest
  setQuery({
    ...writeConditions(next, route.query),
    scheduled: value === 'scheduled' ? '1' : undefined,
    page: undefined,
  })
}

// --- Columns ----------------------------------------------------------------------------------

const COLUMN_TYPES = new Set([
  'text',
  'textarea',
  'email',
  'slug',
  'number',
  'date',
  'select',
  'boolean',
])
const SORTABLE_TYPES = new Set(['text', 'email', 'slug', 'number', 'date', 'select'])
/** Fields that can be shown as extra columns: plain values at the top level. */
const columnFields = computed<AdminField[]>(
  () =>
    collection?.fields.filter(
      (f) =>
        (COLUMN_TYPES.has(f.type) || (f.type === 'relationship' && !f.hasMany)) &&
        f.name !== titleField,
    ) ?? [],
)
const columnsKey = `easy-cms-columns:${slug}`
/** The columns chosen before; at first, fields with a cell of their own (e.g. a color swatch). */
function storedColumns(): string[] {
  const shownFirst = columnFields.value.filter((f) => f.admin?.cell || f.column).map((f) => f.name)
  try {
    const stored = localStorage.getItem(columnsKey)
    if (stored === null) return shownFirst
    const value = JSON.parse(stored)
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []
  } catch {
    return shownFirst
  }
}
const shownColumns = ref<string[]>(storedColumns())
const extraColumns = computed(() =>
  columnFields.value.filter((f) => shownColumns.value.includes(f.name)),
)
function toggleColumn(name: string) {
  shownColumns.value = shownColumns.value.includes(name)
    ? shownColumns.value.filter((c) => c !== name)
    : [...shownColumns.value, name]
  try {
    localStorage.setItem(columnsKey, JSON.stringify(shownColumns.value))
  } catch {
    // private mode: the choice lasts for this page only
  }
}
const columnsOpen = ref(false)
const columnsMenu = ref<HTMLElement>()
/** The row whose "more" menu is open. */
const rowMenu = ref<Doc['id'] | null>(null)
/** The collection's actions (#386) that apply to the row whose menu is open, asked for then. */
const rowActions = ref<AdminAction[]>([])
watch(rowMenu, async (id) => {
  rowActions.value = []
  const own = (collection?.actions ?? []).filter((a) => a.on.includes('row'))
  if (id === null || own.length === 0) return
  const access = await api<{ actions?: string[] }>(
    'GET',
    `/admin/ui/access/${slug}/${encodeURIComponent(String(id))}`,
  ).catch(() => ({ actions: [] as string[] }))
  if (rowMenu.value === id) rowActions.value = own.filter((a) => access.actions?.includes(a.name))
})
const bulkActions = computed(() => (collection?.actions ?? []).filter((a) => a.on.includes('bulk')))
const actions = useActions(
  () => slug,
  async () => {
    selected.value = new Set()
    await reload()
  },
)
// --- List actions and components above the table (#508) ----------------------------------------
/** The list actions this user may press: two as buttons, the rest (all, on small screens) in More. */
const listActions = computed(() => collection?.listActions ?? [])
const listActionsMenu = ref(false)
const listActionsButton = ref<HTMLButtonElement>()
const listActionsList = ref<HTMLElement>()
/** More's menu opens from its right edge, or its left where that would leave the screen. */
const listActionsStart = ref(false)
async function openListActions() {
  listActionsStart.value = false
  listActionsMenu.value = true
  await nextTick()
  const menu = listActionsList.value
  if (!menu) return
  if (menu.getBoundingClientRect().left < 8) listActionsStart.value = true
  menu.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
}
function closeListActions(refocus = true) {
  listActionsMenu.value = false
  if (refocus) listActionsButton.value?.focus()
}
/** In More's menu: arrows, Home and End move; Escape closes it, back on More; Tab leaves it. */
function onListActionsKey(event: KeyboardEvent) {
  const items = [
    ...(listActionsList.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
  ].filter((el) => el.offsetParent !== null && !(el as HTMLButtonElement).disabled)
  const at = items.indexOf(document.activeElement as HTMLElement)
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    items[(at + step + items.length) % items.length]?.focus()
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    ;(event.key === 'Home' ? items[0] : items.at(-1))?.focus()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    closeListActions()
  } else if (event.key === 'Tab') closeListActions(false)
}
async function pressList(action: AdminListAction) {
  listActionsMenu.value = false
  actions.start(action, { list: (await listWhere()) ?? {} })
}
/** The list's query for components above it: its filter as the panel shows it, sort, search, page. */
const headerQuery = computed<AdminListQuery>(() => {
  const and = conditionsWhere(conditions.value)
  return {
    where: and.length ? { and } : {},
    sort: sort.value,
    search: search.value,
    page: page.value,
    limit: listLimit.value,
  }
})
/** A component's `query`: its filter replaces the list's (and shows in it); back to page 1. */
function onHeaderQuery(detail: QueryDetail) {
  const patch: Record<string, string | undefined> = {}
  if (detail.where !== undefined && typeof detail.where === 'object' && detail.where !== null)
    Object.assign(patch, writeConditions(conditionsOfWhere(detail.where), route.query))
  if (typeof detail.sort === 'string') patch.sort = detail.sort || undefined
  if (typeof detail.search === 'string') {
    search.value = detail.search
    patch.q = detail.search || undefined
  }
  const next = Number(detail.page)
  patch.page = Number.isInteger(next) && next > 1 ? String(next) : undefined
  setQuery(patch)
}

function pressRow(action: AdminAction, id: Doc['id']) {
  rowMenu.value = null
  actions.start(action, { id })
}
async function pressBulk(action: AdminAction) {
  if (allMatching.value && total.value)
    actions.start(action, { where: (await listWhere()) ?? {}, count: total.value.total })
  else actions.start(action, { ids: [...selected.value] })
}
function onDocumentClick(event: MouseEvent) {
  if (columnsOpen.value && !columnsMenu.value?.contains(event.target as Node))
    columnsOpen.value = false
  if (rowMenu.value !== null && !(event.target as Element).closest?.('.row-menu'))
    rowMenu.value = null
  if (folderMenu.value !== null && !(event.target as Element).closest?.('.folder-menu'))
    folderMenu.value = null
  if (listActionsMenu.value && !(event.target as Element).closest?.('.list-actions-more'))
    listActionsMenu.value = false
}

/**
 * Titles of related documents shown in columns, by field and id (`<collection>:<id>` for a
 * relationship to several collections, #327).
 */
const relatedTitles = ref<Record<string, Record<string, string>>>({})
/** A column's value as `[collection, id]`, or `null` when there is none. */
function relatedOf(field: AdminField, value: unknown): [string, string] | null {
  if (value === null || value === undefined) return null
  if (!Array.isArray(field.to)) return [field.to ?? '', String(value)]
  const pair = value as { relationTo?: unknown; value?: unknown }
  return typeof pair.relationTo === 'string' ? [pair.relationTo, String(pair.value)] : null
}
const relatedKey = (field: AdminField, [slug, id]: [string, string]) =>
  Array.isArray(field.to) ? `${slug}:${id}` : id
async function loadRelatedTitles(docs: Doc[]) {
  const titles: Record<string, Record<string, string>> = {}
  for (const field of extraColumns.value) {
    if (field.type !== 'relationship' || !field.to) continue
    const related = docs.map((d) => relatedOf(field, d[field.name])).filter((r) => r !== null)
    for (const slug of new Set(related.map(([slug]) => slug))) {
      const ids = [...new Set(related.filter(([s]) => s === slug).map(([, id]) => id))]
      const target = findCollection(slug)
      try {
        const found = await api<Paginated<Doc>>(
          'GET',
          `/${slug}${toQuery({ where: { id: { in: ids.join(',') } }, limit: ids.length, depth: 0 })}`,
        )
        titles[field.name] = {
          ...titles[field.name],
          ...Object.fromEntries(
            found.docs.map((d) => [relatedKey(field, [slug, String(d.id)]), titleOf(target, d)]),
          ),
        }
      } catch {
        // Not readable: ids are shown.
      }
    }
  }
  relatedTitles.value = titles
}

// A relationship column turned on: its titles.
watch(extraColumns, () => {
  if (result.value) void loadRelatedTitles(result.value.docs)
})

function cell(field: AdminField, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (field.type === 'relationship') {
    const related = relatedOf(field, value)
    if (!related) return '—'
    const title = relatedTitles.value[field.name]?.[relatedKey(field, related)] ?? `#${related[1]}`
    // Several collections: "Page · About".
    return Array.isArray(field.to)
      ? `${label(findCollection(related[0])?.labels?.singular, singularize(related[0]))} · ${title}`
      : title
  }
  if (Array.isArray(value) && value.length === 0) return '—'
  if (field.type === 'date') return formatDate(value)
  if (field.type === 'boolean') return value ? t('common.yes') : t('common.no')
  if (field.type === 'select') {
    const values = Array.isArray(value) ? value : [value]
    return values
      .map((v) => {
        const option = field.options?.find((o) => o.value === v)
        return option ? label(option.label, String(v)) : String(v)
      })
      .join(', ')
  }
  return String(value)
}

// --- Filters ----------------------------------------------------------------------------------

/** With roles (`auth.rbac`): the field naming a document's owner, for "Mine". */
const owner = collection?.owner

/**
 * The list's conditions (#88), kept in the URL as the REST API reads a `where`; the status menu,
 * "Mine" and the select menus add to them, and older `?status=` / `?f_<field>=` links still work.
 */
const conditions = computed(() => readConditions(route.query))
const filterFields = computed(() => filterableFields(collection?.fields ?? []))
const timeZone = computed(() => session.schema?.timeZone)
const filterPanel = ref<InstanceType<typeof FilterPanel>>()
/** The media library's file type (#282): `?type=image|video|document`. */
const MEDIA_TYPES = ['image', 'video', 'document'] as const
type MediaType = (typeof MEDIA_TYPES)[number]
const mediaType = computed<MediaType | null>(() =>
  isMedia && MEDIA_TYPES.includes(route.query.type as MediaType)
    ? (route.query.type as MediaType)
    : null,
)
function setMediaType(type: MediaType | null) {
  setQuery({ type: type ?? undefined, page: undefined })
}
/** Documents: what isn't a picture, a video or a sound (PDF, Word, sheets, text, zip…). */
const MEDIA_TYPE_WHERE: Record<MediaType, Record<string, unknown>> = {
  image: { mimeType: { like: 'image/' } },
  video: { mimeType: { like: 'video/' } },
  document: { or: [{ mimeType: { like: 'application/' } }, { mimeType: { like: 'text/' } }] },
}
const activeFilters = computed(
  () => conditions.value.length + (scheduledOnly.value ? 1 : 0) + (mediaType.value ? 1 : 0),
)
function setConditions(next: Condition[]) {
  setQuery({ ...writeConditions(next, route.query), page: undefined })
}
/** The condition on one field, as a menu sets it; `null` removes it. */
function setQuick(field: string, ops: Record<string, unknown> | null) {
  const rest = conditions.value.filter((c) => c.field !== field)
  setConditions(ops ? [...rest, { field, ops }] : rest)
}
/** Select fields also get a menu of their own (up to three): one value, as "is any of". */
const quickFields = computed(
  () =>
    collection?.fields.filter((f) => f.type === 'select' && f.options?.length).slice(0, 3) ?? [],
)
function quickValue(field: string): string {
  const ops = conditions.value.find((c) => c.field === field)?.ops
  const values = ops?.in ?? ops?.equals
  const list = Array.isArray(values) ? values : values === undefined ? [] : [values]
  return list.length === 1 ? String(list[0]) : ''
}
const mine = computed(
  () => !!owner && !!session.user && quickValue(owner) === String(session.user.id),
)

function whereOf() {
  const parts: Record<string, unknown>[] = []
  // Media: the file name or the alt text, as the media picker searches.
  if (search.value && isMedia)
    parts.push({ or: [{ filename: { like: search.value } }, { alt: { like: search.value } }] })
  else if (search.value && titleField && !searchShort.value)
    parts.push({ [titleField]: { like: search.value } })
  if (mediaType.value) parts.push(MEDIA_TYPE_WHERE[mediaType.value])
  parts.push(...conditionsWhere(conditions.value))
  // The open folder; a search also looks in its subfolders.
  if (useFolders) {
    const inFolder = folderWhere(tree.value, currentFolder.value, !!search.value)
    if (inFolder) parts.push(inFolder)
  }
  return parts.length === 0 ? undefined : parts.length === 1 ? parts[0] : { and: parts }
}

// --- Media: grid or table, and what was just uploaded -----------------------------------------

const VIEW_KEY = 'easy-cms-media-view'
function storedView(): 'grid' | 'table' {
  try {
    return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'grid'
  } catch {
    return 'grid'
  }
}
/** The media library shows a grid of cards unless the table was chosen. */
const view = ref<'grid' | 'table'>(isMedia ? storedView() : 'table')
const grid = computed(() => isMedia && view.value === 'grid')
function setView(next: 'grid' | 'table') {
  view.value = next
  try {
    localStorage.setItem(VIEW_KEY, next)
  } catch {
    // private mode: for this page only
  }
}
/** A file's type and size under its name, e.g. "PDF · 1.2 MB". */
const fileMeta = (doc: Doc) =>
  [extensionOf(doc.filename), formatBytes(doc.filesize)].filter(Boolean).join(' · ')

/** After uploading: the list again, with the new files selected to move or edit next. */
async function onUploaded(docs: Doc[]) {
  await reload()
  selected.value = new Set(docs.map((d) => d.id))
}

// --- Media folders (`upload.folders`) ---------------------------------------------------------

const useFolders = isMedia && foldersOn()
/** Admins choose which roles use each folder (`auth.rbac`). */
const canSetPermissions =
  !!session.schema?.folders?.permissions || !!session.schema?.folders?.private
const tree = ref<Tree>({ roots: [], byId: new Map() })
/** The open folder, `null` for the top level (`?folder=<id>`). */
const currentFolder = computed<Id | null>(() => {
  const value = route.query.folder
  if (typeof value !== 'string' || value === '') return null
  return tree.value.byId.get(value)?.id ?? value
})
const here = computed(() =>
  currentFolder.value === null ? null : (tree.value.byId.get(String(currentFolder.value)) ?? null),
)
/** The top level is open to everyone who may use the media library. */
const rootLevel: FolderLevel = collection?.permissions.create ? 'manage' : 'view'
const levelOf = (folder: Id | null): FolderLevel =>
  folder === null ? rootLevel : (tree.value.byId.get(String(folder))?.level ?? 'view')
const hereLevel = computed(() => levelOf(currentFolder.value))
const crumbs = computed(() => pathTo(tree.value, currentFolder.value))
const subfolders = computed(() =>
  currentFolder.value === null ? tree.value.roots : (here.value?.children ?? []),
)
const canAddFolder = computed(
  () => !!collection?.permissions.create && atLeast(hereLevel.value, 'manage'),
)
const canUploadHere = computed(
  () => !!collection?.permissions.create && atLeast(hereLevel.value, 'edit'),
)

async function loadTree() {
  if (!useFolders) return
  try {
    tree.value = buildTree(await loadFolders())
  } catch (e) {
    notify('error', (e as Error).message)
  }
}
function openFolder(id: Id | null) {
  rememberFolder(id)
  search.value = ''
  setQuery({ folder: id === null ? undefined : String(id), q: undefined, page: undefined })
}

const folderMenu = ref<string | null>(null)
const naming = ref<{ mode: 'new' } | { mode: 'rename'; folder: FolderNode } | null>(null)
const namingError = ref('')
const errorText = (e: unknown) =>
  e instanceof ApiError
    ? e.status === 403
      ? t('common.forbidden')
      : (e.errors[0]?.message ?? e.message)
    : String(e)

async function saveName(name: string) {
  const target = naming.value
  if (!target) return
  namingError.value = ''
  try {
    if (target.mode === 'new')
      await api('POST', '/media-folders?depth=0', {
        name,
        ...(currentFolder.value !== null ? { parent: currentFolder.value } : {}),
      })
    else await api('PATCH', `/media-folders/${target.folder.id}?depth=0`, { name })
    naming.value = null
    notify('success', t(target.mode === 'new' ? 'folders.created' : 'folders.renamed', { name }))
    await loadTree()
  } catch (e) {
    namingError.value =
      e instanceof ApiError && e.errors[0]?.field === 'name'
        ? t('folders.nameTaken', { name })
        : errorText(e)
  }
}

/** What is being moved: files (by id) or one folder. */
const moving = ref<{ files: Id[] } | { folder: FolderNode } | null>(null)
const movingExclude = computed(() =>
  moving.value && 'folder' in moving.value ? within(tree.value, moving.value.folder.id) : [],
)
async function moveFiles(ids: Id[], to: Id | null) {
  if (ids.length === 0) return
  const name = to === null ? t('folders.top') : (tree.value.byId.get(String(to))?.name ?? '')
  await bulk('move', (count) => t('folders.movedFiles', { count, name }), { folder: to }, ids)
}
/**
 * Moving files to or from a private folder moves them to the other storage and changes their
 * URLs: say so first, with how many documents use them.
 */
const confirmMove = ref<{ message: string; run: () => Promise<void> } | null>(null)
async function guardedMoveFiles(ids: Id[], to: Id | null) {
  // Every match: each file's storage moves on the server as it does for one.
  if (allMatching.value) return moveFiles(ids, to)
  const toPrivate = privateAt(tree.value, to)
  const changing = (result.value?.docs ?? []).filter(
    (d) => ids.some((id) => String(id) === String(d.id)) && (d.private === true) !== toPrivate,
  )
  if (changing.length === 0) return moveFiles(ids, to)
  let uses = 0
  try {
    uses = (
      await api<{ count: number }>(
        'GET',
        `/admin/ui/media-usage?ids=${changing.map((d) => d.id).join(',')}`,
      )
    ).count
  } catch {
    // Not known: the message still says the URLs change.
  }
  confirmMove.value = {
    message: t(toPrivate ? 'folders.confirmPrivate' : 'folders.confirmPublic', {
      count: changing.length,
      uses,
    }),
    run: () => moveFiles(ids, to),
  }
}
async function runConfirmedMove() {
  const pending = confirmMove.value
  confirmMove.value = null
  await pending?.run()
}

async function moveTo(to: Id | null) {
  const what = moving.value
  moving.value = null
  if (!what) return
  if ('files' in what) return guardedMoveFiles(what.files, to)
  // A folder moving in or out of a private one takes its files along.
  const was = privateAt(tree.value, what.folder.id)
  const will = what.folder.private === true || privateAt(tree.value, to)
  if (was !== will) {
    confirmMove.value = {
      message: t(will ? 'folders.confirmFolderPrivate' : 'folders.confirmFolderPublic', {
        name: what.folder.name,
      }),
      run: () => moveFolder(what.folder, to),
    }
    return
  }
  await moveFolder(what.folder, to)
}
async function moveFolder(folder: FolderNode, to: Id | null) {
  try {
    await api('PATCH', `/media-folders/${folder.id}?depth=0`, { parent: to })
    notify('success', t('folders.movedFolder', { name: folder.name }))
    await loadTree()
  } catch (e) {
    notify('error', errorText(e))
  }
}

/** Files dragged from the list onto a folder: the selection, or the row dragged. */
const dragged = ref<Id[]>([])
function onRowDragStart(event: DragEvent, doc: Doc) {
  dragged.value = selected.value.has(doc.id) ? [...selected.value] : [doc.id]
  event.dataTransfer?.setData('text/plain', dragged.value.join(','))
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}
const overFolder = ref<string | null>(null)
function onFolderDrop(to: Id | null) {
  overFolder.value = null
  const ids = dragged.value
  dragged.value = []
  if (ids.length === 0) return
  if (!atLeast(levelOf(to), 'edit')) return notify('error', t('common.forbidden'))
  void guardedMoveFiles(ids, to)
}

const permissionsOf = ref<FolderNode | null>(null)
function onPermissionsSaved() {
  permissionsOf.value = null
  notify('success', t('folders.permissionsSaved'))
  void loadTree()
}
const deletingFolder = ref<FolderNode | null>(null)
async function deleteFolder() {
  const folder = deletingFolder.value
  deletingFolder.value = null
  if (!folder) return
  try {
    await api('DELETE', `/media-folders/${folder.id}`)
    notify('success', t('folders.deleted', { name: folder.name }))
    if (currentFolder.value !== null && within(tree.value, folder.id).includes(currentFolder.value))
      openFolder(folder.parent)
    await loadTree()
    await reload()
  } catch (e) {
    notify('error', errorText(e))
  }
}
const parentName = (folder: FolderNode | null) => {
  const parent =
    folder?.parent === null || !folder ? null : tree.value.byId.get(String(folder.parent))
  return parent ? parent.name : t('folders.top')
}

// --- Tree (`admin.list.tree`) -----------------------------------------------------------------

const treeField = collection?.tree
/** A tree while nothing narrows the list: a search or filter lists the matches flat. */
const treeMode = computed(
  () => !!treeField && !route.query.q && activeFilters.value === 0 && !activeLayout.value,
)
/** Children by parent id, for the documents whose children are loaded. */
const children = ref<Map<string, Doc[]>>(new Map())
const expanded = ref<Set<string>>(new Set())
/** All documents, when the tree shows only the top level in `result`. */
const treeTotal = ref<number | null>(null)

interface Row {
  doc: Doc
  depth: number
}
const rows = computed<Row[]>(() => {
  const docs = result.value?.docs ?? []
  if (!treeMode.value) return docs.map((doc) => ({ doc, depth: 0 }))
  const out: Row[] = []
  const walk = (list: Doc[], depth: number) => {
    for (const doc of list) {
      out.push({ doc, depth })
      if (expanded.value.has(String(doc.id)))
        walk(children.value.get(String(doc.id)) ?? [], depth + 1)
    }
  }
  walk(docs, 0)
  return out
})
const hasChildren = (doc: Doc) => (children.value.get(String(doc.id))?.length ?? 0) > 0

/** Loads the children of these documents, one request per level. */
async function loadChildren(ids: Doc['id'][]) {
  if (!treeField) return
  const pending = ids.filter((id) => !children.value.has(String(id)))
  if (pending.length === 0) return
  const next = new Map(children.value)
  for (const id of pending) next.set(String(id), [])
  // The API returns at most 100 at a time.
  for (let pageNumber = 1; ; pageNumber++) {
    const found = await fetchDocs({ [treeField]: { in: pending.join(',') } }, 100, pageNumber)
    for (const doc of found.docs) next.get(String(doc[treeField]))?.push(doc)
    if (!found.hasNextPage) break
  }
  children.value = next
}
async function toggleNode(doc: Doc) {
  const key = String(doc.id)
  const next = new Set(expanded.value)
  if (next.has(key)) {
    next.delete(key)
    expanded.value = next
    return
  }
  next.add(key)
  expanded.value = next
  // Their own children, so each shows whether it opens.
  try {
    await loadChildren((children.value.get(key) ?? []).map((d) => d.id))
  } catch (e) {
    notify('error', (e as Error).message)
  }
}

// --- Loading ----------------------------------------------------------------------------------

/** A page of the list. Totals load separately (`total`), after the rows (#279). */
interface ListPage {
  docs: Doc[]
  page: number
  hasNextPage: boolean
  hasPrevPage: boolean
}
const result = ref<ListPage | null>(null)
const loading = ref(false)
/** The first page: skeleton rows. Later loads (page, sort, search) dim the rows shown. */
const firstLoad = useDelayedLoading(() => loading.value && result.value === null)
const reloading = useDelayedLoading(() => loading.value && result.value !== null)
const error = ref('')
const selected = ref<Set<Doc['id']>>(new Set())
// With versions and drafts, a live document can have a newer draft; the list shows the draft,
// so it needs to know separately which documents are live.
const separateDrafts = !!collection?.drafts && !!collection?.versions
// Lists show the default language, with a column saying which translations are missing.
const localization = session.schema?.localization ?? null
const localized = !!localization && (collection?.fields.some((f) => f.localized) ?? false)
/** Locales each listed document still needs, by id. */
const missing = ref<Map<string, string[]>>(new Map())
const liveIds = ref<Set<string>>(new Set())
/** The pending scheduled publishes and unpublishes of the documents listed, by id (#303). */
const schedules = ref<Map<string, Job[]>>(new Map())
const confirming = ref(false)
const busy = ref(false)

/**
 * One page of documents in the default language, noting translations and live versions: by number,
 * or after a `cursor` (`''` for the first page). Without totals, which `loadTotal` reads.
 */
async function fetchDocs(
  where: unknown,
  limit: number,
  pageNumber = 1,
  cursor?: string,
  /** Rows read again (live updates): their live versions and schedules are replaced. */
  refreshing?: ReadonlySet<string>,
): Promise<ListPage & { nextCursor: string | null }> {
  const at =
    cursor === undefined
      ? `&page=${pageNumber}&count=false`
      : `&cursor=${encodeURIComponent(cursor)}`
  const found = await api<Omit<ListPage, 'page'> & { nextCursor?: string | null }>(
    'GET',
    `/${slug}${toQuery({ where, sort: sort.value, limit, depth: 0, draft: true })}${at}${localized ? '&locale=all' : ''}`,
  )
  let docs = found.docs
  if (localized && localization && collection) {
    const { locales, defaultLocale } = localization
    const next = new Map(missing.value)
    for (const d of docs)
      next.set(String(d.id), missingLocales(collection.fields, d, locales, defaultLocale))
    missing.value = next
    docs = docs.map((d) => inLocale(collection.fields, d, defaultLocale, locales) as Doc)
  }
  const [live, jobs] = await Promise.all([
    separateDrafts ? loadLive(docs) : Promise.resolve(new Set<string>()),
    collection?.schedule
      ? loadSchedules(
          slug,
          docs.map((d) => d.id),
        )
      : Promise.resolve(new Map()),
  ])
  if (refreshing) {
    liveIds.value = new Set([...[...liveIds.value].filter((id) => !refreshing.has(id)), ...live])
    schedules.value = new Map([
      ...[...schedules.value].filter(([id]) => !refreshing.has(id)),
      ...jobs,
    ])
  } else {
    if (live.size) liveIds.value = new Set([...liveIds.value, ...live])
    if (jobs.size) schedules.value = new Map([...schedules.value, ...jobs])
  }
  return { ...found, docs, page: pageNumber, nextCursor: found.nextCursor ?? null }
}

// --- Pages (#279): size, cursors behind Next and Previous, the total loaded after the rows ------

const pageSize = ref(storedPageSize())
/** How many documents a page loads: a layout's `limit`, else the page size. */
const listLimit = computed(() => activeLayout.value?.limit ?? pageSize.value)
/** Row height (#281), remembered in the browser. */
const density = ref(storedDensity())
function setDensity(next: 'comfortable' | 'compact') {
  density.value = next
  storeDensity(next)
}
/** The table's box: it scrolls under a sticky header and footer. */
const tableWrap = ref<HTMLElement | null>(null)
const cursors = new PageCursors()
const total = ref<ListTotal | null>(null)
/** The query the total and the cursors belong to. */
let totalKey = ''

function setPageSize(size: number) {
  storePageSize(size)
  pageSize.value = size
  if (page.value === 1) void load()
  else setQuery({ page: undefined })
}

// --- Export CSV (#89): the list's filters, search and sort; the rows shown or chosen -----------

const exporting = ref(false)
const exportBusy = ref(false)
/** Downloads `GET <api>/:collection/export.csv` for what the list shows. */
async function runExport(rows: 'all' | 'selected', columns: 'shown' | 'all') {
  const where = await listWhere()
  const params = new URLSearchParams({ sort: sort.value, lang: locale.value, draft: 'true' })
  if (where) params.set('where', JSON.stringify(where))
  if (rows === 'selected') params.set('ids', [...selected.value].join(','))
  // As the table shows them: the title, the chosen columns, the status and when it changed.
  const shown = [
    titleField,
    ...extraColumns.value.map((f) => f.name),
    collection?.drafts ? 'status' : undefined,
    'updatedAt',
  ].filter((c): c is string => !!c)
  params.set('columns', columns === 'all' ? 'all' : shown.join(','))
  const lang = contentLocale()
  if (lang) params.set('locale', lang)
  exportBusy.value = true
  try {
    // Fetched, so a refusal (e.g. more than 100,000 rows) is said here, not saved as the file.
    const response = await fetch(`${settings.apiPath}/${slug}/export.csv?${params}`, {
      credentials: 'same-origin',
    })
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        errors?: { message: string }[]
      } | null
      throw new Error(body?.errors?.[0]?.message ?? response.statusText)
    }
    const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1]
    const url = URL.createObjectURL(await response.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = name ?? `${slug}.csv`
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    exporting.value = false
  } catch (e) {
    notify('error', (e as Error).message)
  }
  exportBusy.value = false
}

/** After a change (saved, deleted, uploaded): the rows and a fresh total. */ /** After a change (saved, deleted, uploaded): the rows and a fresh total. */
function reload() {
  totalKey = ''
  return load()
}

/** The list's total, counted up to 10,000 (`more` past that), while its rows already show. */
async function loadTotal(key: string, where: unknown) {
  try {
    const found = await api<ListTotal>(
      'GET',
      `/admin/ui/total/${slug}${toQuery({ where, draft: true })}`,
    )
    if (key === totalKey) total.value = found
  } catch {
    // Without a total the pages still work: Next while there are more.
  }
}

/** A page by its cursor when Next or Previous led there, else by number. */
async function fetchPage(where: unknown, pageNumber: number) {
  const cursor = cursors.get(pageNumber)
  if (cursor !== undefined) {
    try {
      return await fetchDocs(where, listLimit.value, pageNumber, cursor)
    } catch (e) {
      // A sort the database can't page by cursor: by number from now on.
      if (!(e instanceof ApiError && e.status === 400)) throw e
      cursors.disable()
    }
  }
  return fetchDocs(where, listLimit.value, pageNumber)
}

const lastPage = computed(() =>
  total.value && !total.value.more ? knownPages(total.value, listLimit.value) : null,
)
const links = computed(() =>
  result.value ? pageLinks(page.value, lastPage.value, result.value.hasNextPage) : [],
)
/** A total as people read it: "10,000+" past the count's ceiling. */
const totalText = computed(() =>
  total.value ? `${total.value.total.toLocaleString()}${total.value.more ? '+' : ''}` : null,
)
const goTo = ref('')
function goToPage() {
  const n = Math.floor(Number(goTo.value))
  goTo.value = ''
  if (!Number.isFinite(n) || n < 1) return
  const target = lastPage.value ? Math.min(n, lastPage.value) : n
  setQuery({ page: target === 1 ? undefined : String(target) })
}

/** Counts loads: a slower, older one (e.g. before a filter changed) doesn't overwrite a newer one. */
let loads = 0
/** `keepSelection`: "Show" after live changes keeps the rows chosen that are still listed. */
async function load(options: { keepSelection?: boolean } = {}) {
  if (!collection || calendarMode.value || boardMode.value) return
  const current = ++loads
  loading.value = true
  error.value = ''
  // What changed until now is in what loads; changes from here on count again.
  pendingIds.value = new Set()
  pendingReset.value = false
  try {
    missing.value = new Map()
    liveIds.value = new Set()
    schedules.value = new Map()
    const tree = treeMode.value && treeField
    const where = tree ? { [treeField]: { exists: false } } : await listWhere()
    // Live updates follow what the list shows; a tree shows children too, so all of it.
    liveWhere.value = tree || !where ? '' : JSON.stringify(where)
    const key = JSON.stringify([where, sort.value, listLimit.value])
    cursors.use(key)
    if (key !== totalKey) {
      totalKey = key
      total.value = null
      if (!tree) void loadTotal(key, where)
    }
    const found = await fetchPage(where, page.value)
    if (current !== loads) return
    cursors.set(found.page, found.nextCursor)
    children.value = new Map()
    if (tree) {
      await loadChildren(found.docs.map((d) => d.id))
      const all = await api<Paginated<Doc>>(
        'GET',
        `/${slug}${toQuery({ limit: 1, depth: 0, draft: true })}`,
      )
      if (current !== loads) return
      treeTotal.value = all.totalDocs
    } else {
      treeTotal.value = null
    }
    result.value = found
    deletedIds.value = new Set()
    const listed = new Set(rows.value.map((r) => String(r.doc.id)))
    selected.value = options.keepSelection
      ? new Set([...selected.value].filter((id) => listed.has(String(id))))
      : new Set()
    void loadRelatedTitles(found.docs)
    // Back from a document: where the list (and its table) was scrolled to.
    const scroll = scrollFor(slug, route.fullPath)
    if (scroll !== null)
      requestAnimationFrame(() => {
        window.scrollTo(0, scroll.page)
        tableWrap.value?.scrollTo(0, scroll.table)
      })
  } catch (e) {
    if (current !== loads) return
    error.value =
      e instanceof ApiError && e.status === 403
        ? t('common.forbidden')
        : String((e as Error).message)
  } finally {
    if (current === loads) {
      loading.value = false
      for (const change of duringLoad.splice(0)) onLiveChange(change)
    }
  }
}

const loadLive = (docs: Doc[]) => liveIdsOf(slug, docs)

// --- Live updates (`realtime: true`, ADR-0070) --------------------------------------------------

/** The collection's changes reach this list as they are saved. */
const realtime = collection?.realtime === true
/**
 * The `where` of what the list loaded last, as JSON (`''`: everything). The stream follows the
 * whole collection: a `where` on it couldn't say when a row searched for (`like`) is deleted.
 * Whether a change is in the list is asked with this `where`.
 */
const liveWhere = ref('')
/** Changes that came while the list loaded: looked at once it has. */
const duringLoad: LiveChange[] = []
/** Changes not shown yet: documents that may come into, move in or leave the list. */
const pendingIds = ref<Set<string>>(new Set())
/** The stream couldn't resume: the list may be out of date. */
const pendingReset = ref(false)
/** Shown rows deleted meanwhile: greyed out until the list loads again. */
const deletedIds = ref<Set<string>>(new Set())
const isDeleted = (doc: Doc) => deletedIds.value.has(String(doc.id))
const liveStatus = liveStream().status
/** Shown rows to read again, and documents to ask whether they are in the list. */
const toRefresh = new Set<string>()
const toMatch = new Set<string>()
let liveTimer: ReturnType<typeof setTimeout> | undefined

let boardTimer: ReturnType<typeof setTimeout> | undefined
function onLiveChange(change: LiveChange) {
  if (loading.value) {
    duringLoad.push(change)
    return
  }
  // The board loads again (a card moved by someone else moves here too).
  if (boardMode.value) {
    clearTimeout(boardTimer)
    boardTimer = setTimeout(() => void boardRef.value?.refetch(), 300)
    return
  }
  if (calendarMode.value || !result.value) return
  const shown = new Set(rows.value.map((r) => String(r.doc.id)))
  const reaction = listReaction(change, (id) => shown.has(id))
  const id = String(change.id)
  if (reaction === 'deleted') {
    deletedIds.value = new Set([...deletedIds.value, id])
    if ([...selected.value].some((s) => String(s) === id))
      selected.value = new Set([...selected.value].filter((s) => String(s) !== id))
    return
  }
  if (reaction === 'ignore') return
  if (reaction === 'refresh') toRefresh.add(id)
  // A leave of a shown row: it left. Otherwise, with filters, ask whether it is (still) in.
  if (reaction === 'pending' && (change.event === 'leave' || !liveWhere.value))
    pendingIds.value = new Set([...pendingIds.value, id])
  else if (liveWhere.value) toMatch.add(id)
  clearTimeout(liveTimer)
  liveTimer = setTimeout(() => void applyLive(), 100)
}

/**
 * Reads changed rows again and puts them in place, as the list reads them; counts the changes
 * that would add rows or take them out (asked with the list's `where`).
 */
async function applyLive() {
  const refresh = new Set(toRefresh)
  const match = new Set(toMatch)
  toRefresh.clear()
  toMatch.clear()
  if (!result.value) return
  const current = loads
  const where = liveWhere.value
  try {
    const [found, matching] = await Promise.all([
      refresh.size
        ? fetchDocs({ id: { in: [...refresh].join(',') } }, refresh.size, 1, undefined, refresh)
        : null,
      match.size && where
        ? api<{ docs: Doc[] }>(
            'GET',
            `/${slug}${toQuery({
              where: { and: [JSON.parse(where), { id: { in: [...match].join(',') } }] },
              limit: match.size,
              depth: 0,
              draft: true,
            })}&count=false`,
          )
        : null,
    ])
    if (current !== loads || !result.value) return
    if (found) {
      const byId = new Map(found.docs.map((d) => [String(d.id), d]))
      const swap = (list: Doc[]) => list.map((d) => byId.get(String(d.id)) ?? d)
      result.value = { ...result.value, docs: swap(result.value.docs) }
      if (children.value.size)
        children.value = new Map([...children.value].map(([key, list]) => [key, swap(list)]))
      void loadRelatedTitles(rows.value.map((r) => r.doc))
    }
    if (matching) {
      const shown = new Set(rows.value.map((r) => String(r.doc.id)))
      const inList = new Set(matching.docs.map((d) => String(d.id)))
      // Shown and no longer matching, or matching and not shown.
      const changed = [...match].filter((id) => shown.has(id) !== inList.has(id))
      if (changed.length) pendingIds.value = new Set([...pendingIds.value, ...changed])
    }
  } catch {
    // The rows stay as they were; the next change or load reads them again.
  }
}

/** "N changes — Show": the list again, with its page, sort, filters and selection. */
async function showChanges() {
  totalKey = ''
  await load({ keepSelection: true })
  tableWrap.value?.focus({ preventScroll: true })
}

if (realtime) {
  const stop = liveStream().subscribe(
    { collection: slug, ...(collection?.drafts ? { draft: true } : {}) },
    {
      onEvent: onLiveChange,
      onReset: () => {
        pendingReset.value = true
      },
    },
  )
  onBeforeUnmount(() => {
    stop()
    clearTimeout(liveTimer)
  })
}

/** A document's status as people read it: published or not, pending changes, scheduled jobs. */
function shownOf(doc: Doc): ShownStatus {
  const id = String(doc.id)
  return shownStatus(
    doc.status === 'published' || liveIds.value.has(id),
    liveIds.value.has(id),
    schedules.value.get(id),
  )
}

function statusOf(doc: Doc): 'published' | 'draft' {
  return doc.status === 'published' || liveIds.value.has(String(doc.id)) ? 'published' : 'draft'
}

function setQuery(patch: Record<string, string | undefined>) {
  const query = { ...route.query, ...patch }
  for (const key of Object.keys(query))
    if (query[key] === undefined || query[key] === '') delete query[key]
  void router.replace({ query })
}
/** The list's `where`, with the Scheduled filter's documents (at most 500 pending publishes). */
async function listWhere() {
  const where = whereOf()
  if (!scheduledOnly.value) return where
  const ids = await scheduledIds(slug)
  const scheduled = { id: { in: ids.length ? ids.join(',') : '0' } }
  return where ? { and: [where, scheduled] } : scheduled
}

function clearFilters() {
  setQuery({
    ...writeConditions([], route.query),
    scheduled: undefined,
    type: undefined,
    page: undefined,
  })
}

let debounce: ReturnType<typeof setTimeout> | undefined
watch(search, (value) => {
  clearTimeout(debounce)
  debounce = setTimeout(() => setQuery({ q: value, page: undefined }), 250)
})
// Reload when the list's own parameters change, not when a drawer opens or closes.
const listQuery = computed(() =>
  JSON.stringify(
    Object.entries(route.query)
      .filter(([key]) => key !== 'edit' && key !== 'new')
      .sort(),
  ),
)
watch(listQuery, () => load())
// A view or a link changed the search: the box follows.
watch(
  () => route.query.q,
  (q) => {
    const value = typeof q === 'string' ? q : ''
    if (value !== search.value) search.value = value
  },
)

// --- Saved views (#87): tabs above the list, `?view=<id>` or `?view=config:<id>` --------------

const views = ref<SavedView[]>([])
/** The view the user opens this list with. */
const defaultView = ref<string | null>(null)
const viewsBusy = ref(false)
const viewTabs = computed<ViewTab[]>(() => [
  ...(collection?.views ?? []).map((view) => ({
    key: `config:${view.id}`,
    name: label(view.label, view.id),
    kind: 'config' as const,
    editable: false,
    shared: true,
    state: configState(view),
  })),
  ...views.value.map((view) => ({
    key: String(view.id),
    name: view.name,
    kind: view.shared ? ('shared' as const) : ('own' as const),
    editable: view.editable,
    shared: view.shared,
    state: view.state,
  })),
])
const activeViewKey = computed(() =>
  typeof route.query.view === 'string' ? route.query.view : null,
)
const activeView = computed(
  () => viewTabs.value.find((tab) => tab.key === activeViewKey.value) ?? null,
)
const currentState = computed<ViewState>(() => ({
  query: viewQuery(route.query),
  columns: [...shownColumns.value],
  pageSize: pageSize.value,
  density: density.value,
}))
/** The list differs from the view shown; for All, it has filters, a search or a sort. */
const viewDirty = computed(() => {
  const view = activeView.value
  if (!view) return Object.keys(currentState.value.query).length > 0
  // What a view from the config leaves out is the user's to choose.
  return !sameState(
    {
      query: view.state.query,
      columns: view.state.columns ?? currentState.value.columns ?? [],
      pageSize: view.state.pageSize ?? pageSize.value,
      density: view.state.density ?? density.value,
    },
    currentState.value,
  )
})

/** Shows a view's columns, page size and row height (the browser keeps them, as when chosen). */
function applyViewSettings(state: ViewState) {
  if (state.columns) {
    const known = new Set(columnFields.value.map((f) => f.name))
    shownColumns.value = state.columns.filter((c) => known.has(c))
    try {
      localStorage.setItem(columnsKey, JSON.stringify(shownColumns.value))
    } catch {
      // private mode: for this page only
    }
  }
  if (state.pageSize && state.pageSize !== pageSize.value) {
    storePageSize(state.pageSize)
    pageSize.value = state.pageSize
  }
  if (state.density) setDensity(state.density)
}
/** Opens a view, or All (`null`): its filters, search and sort in the URL. */
function selectView(key: string | null) {
  const view = viewTabs.value.find((tab) => tab.key === key)
  if (!view) {
    void router.replace({ query: {} })
    return
  }
  applyViewSettings(view.state)
  void router.replace({ query: { ...view.state.query, view: view.key } })
}
async function saveView(name: string, shared: boolean) {
  viewsBusy.value = true
  try {
    const view = await createView(slug, { name, shared, state: currentState.value })
    views.value = [...views.value, view]
    void router.replace({ query: { ...route.query, view: String(view.id) } })
    notify('success', t('views.saved', { name }))
  } catch (e) {
    notify('error', (e as Error).message)
  }
  viewsBusy.value = false
}
async function changeView(
  key: string,
  patch: Partial<{ name: string; shared: boolean; state: ViewState }>,
  message: string,
) {
  const saved = views.value.find((view) => String(view.id) === key)
  if (!saved) return
  viewsBusy.value = true
  try {
    const next = await updateView(slug, saved.id, patch)
    views.value = views.value.map((view) => (view.id === saved.id ? next : view))
    notify('success', message)
  } catch (e) {
    notify('error', (e as Error).message)
  }
  viewsBusy.value = false
}
async function removeView(key: string) {
  const saved = views.value.find((view) => String(view.id) === key)
  if (!saved || !window.confirm(t('views.confirmDelete', { name: saved.name }))) return
  try {
    await deleteView(slug, saved.id)
    views.value = views.value.filter((view) => view.id !== saved.id)
    if (defaultView.value === key) defaultView.value = null
    void router.replace({ query: viewQuery(route.query) })
    notify('success', t('views.deleted', { name: saved.name }))
  } catch (e) {
    notify('error', (e as Error).message)
  }
}
async function chooseDefault(key: string | null) {
  try {
    defaultView.value = (await setDefaultView(slug, key)).default
    notify('success', key ? t('views.defaultSet') : t('views.defaultUnset'))
  } catch (e) {
    notify('error', (e as Error).message)
  }
}
/**
 * The user's views; then the view in the link (its columns and row height, and its filters
 * unless the link has its own), or else the one they open the list with.
 */
async function startViews() {
  try {
    const found = await loadViews(slug)
    views.value = found.views
    defaultView.value = found.default
  } catch {
    return // no views: the list as it is
  }
  const key = activeViewKey.value
  const own = Object.keys(viewQuery(route.query)).length > 0
  if (key) {
    const view = viewTabs.value.find((tab) => tab.key === key)
    if (!view) {
      notify('error', t('views.unavailable'))
      void router.replace({ query: { ...route.query, view: undefined } })
    } else if (own) applyViewSettings(view.state)
    else selectView(key)
  } else if (!own && defaultView.value && viewTabs.value.some((t) => t.key === defaultView.value))
    selectView(defaultView.value)
}

// --- Calendar mode (`admin.calendar`, #272): `?calendar=<view>&date=<day>` --------------------

const CalendarView = defineAsyncComponent(() => import('../components/CalendarView.vue'))
const calendarConfig = collection?.calendar
const calendarMode = computed(() => !!calendarConfig && route.query.calendar !== undefined)

// --- Board mode (`admin.board`, Kanban, #512): `?board=1` --------------------------------------

const BoardView = defineAsyncComponent(() => import('../components/BoardView.vue'))
const boardConfig = collection?.board
const boardMode = computed(
  () => !!boardConfig && !calendarMode.value && route.query.board !== undefined,
)
const boardRef = ref<{ refetch: () => Promise<void> }>()
/** The board's cards: the list's search and filters, in its order. */
const loadCards = () =>
  collection
    ? loadBoard(collection, whereOf(), sort.value)
    : Promise.resolve({ docs: [], tooMany: false })
const cardLink = (id: Doc['id']) => router.resolve(docLink(id)).fullPath
/** The list's way of showing: the table (`list`), the calendar, the board or a layout's name. */
function setShow(mode: string) {
  const layout = layouts.find((l) => l.name === mode)
  setQuery({
    calendar: mode === 'calendar' ? 'month' : undefined,
    board: mode === 'board' ? '1' : undefined,
    // Without `show` the list opens in its home layout: the table is then `?show=list`.
    show: layout
      ? layout === homeLayout
        ? undefined
        : layout.name
      : mode === 'list' && homeLayout
        ? 'list'
        : undefined,
    date: undefined,
    page: undefined,
  })
}

// --- Layouts of your own (`admin.list.layouts`, #387): `?show=<name>` ---------------------------

const layouts: AdminListLayout[] = collection?.layouts ?? []
const noTable = collection?.noTable === true
/** The layout the list opens in without `?show=`: the default one; without a table, the first. */
const homeLayout = layouts.find((l) => l.default) ?? (noTable ? layouts[0] : undefined)
/** The layout shown instead of the table, if any. */
const activeLayout = computed<AdminListLayout | undefined>(() => {
  if (calendarMode.value || boardMode.value) return undefined
  const show = route.query.show
  if (typeof show !== 'string' || show === '') return homeLayout
  if (show === 'list' && !noTable) return undefined
  // A layout no longer in the config (an old link or saved view): the table, or the home one.
  return layouts.find((l) => l.name === show) ?? (noTable ? homeLayout : undefined)
})
const layoutState = computed<ListLayoutState>(() => ({
  docs: result.value?.docs ?? [],
  total: total.value ? total.value.total : null,
  totalMore: total.value?.more === true,
  page: page.value,
  totalPages: total.value ? knownPages(total.value, listLimit.value) : null,
  selection: [...selected.value],
  loading: loading.value,
}))
/** `select` from a layout: the documents it lists with these ids. */
function onLayoutSelect(ids: (string | number)[]) {
  const wanted = new Set(ids.map(String))
  selected.value = new Set(
    (result.value?.docs ?? []).filter((d) => wanted.has(String(d.id))).map((d) => d.id),
  )
}
/** `open` from a layout: as a row of the table opens it (the drawer with `editIn: 'drawer'`). */
const onLayoutOpen = (id: string | number) => void router.push(docLink(id))
const calendarView = computed(() =>
  typeof route.query.calendar === 'string' && route.query.calendar ? route.query.calendar : 'month',
)
const calendarDate = computed(() =>
  typeof route.query.date === 'string' ? route.query.date : undefined,
)
const calendarRef = ref<{ refetch: () => void }>()
/** A new document from an empty slot: its starting values. */
const calendarNew = ref<Record<string, string> | null>(null)
const calendarDay = computed(() =>
  typeof route.query.day === 'string' ? route.query.day : undefined,
)
function onCalendarDay(day: string) {
  void router.replace({ query: { ...route.query, day } })
}
function onCalendarView(view: string, date: string) {
  if (view === calendarView.value && date === calendarDate.value) return
  void router.replace({ query: { ...route.query, calendar: view, date } })
}
/** The list's documents in a range, with its filters and search. */
const loadCalendar = (from: string, to: string) =>
  collection
    ? loadRange(
        collection,
        whereOf(),
        from,
        to,
        (id) => {
          const target = docLink(id)
          return { href: router.resolve(target).href, to: router.resolve(target).fullPath }
        },
        { timeZone: adminTimeZone.value, canMove: collection.permissions.update },
      )
    : Promise.resolve({ events: [], tooMany: false })
function onCalendarSelect(slot: { start: Date; end: Date; allDay: boolean }) {
  if (calendarConfig) calendarNew.value = initialFor(calendarConfig, slot, adminTimeZone.value)
}
function onCalendarSaved() {
  calendarNew.value = null
  calendarRef.value?.refetch()
}

// --- Drawer (`editIn: 'drawer'`): `?edit=<id>` or `?new` ----------------------------------------

const useDrawer = collection?.editIn === 'drawer'
/** The document open in the drawer: an id, `null` for a new one, `undefined` when closed. */
const drawerId = computed<string | null | undefined>(() => {
  if (!useDrawer) return undefined
  if (typeof route.query.edit === 'string') return route.query.edit
  return route.query.new !== undefined ? null : undefined
})
function listOnly() {
  const { edit: _edit, new: _new, ...rest } = route.query
  return rest
}
const docLink = (id: Doc['id']) =>
  useDrawer ? { query: { ...listOnly(), edit: String(id) } } : `/collections/${slug}/${id}`
const newLink = useDrawer
  ? computed(() => ({ query: { ...listOnly(), new: '1' } }))
  : computed(() => `/collections/${slug}/new`)
function closeDrawer() {
  // Opened from this list: going back closes it and keeps history tidy.
  const back = router.options.history.state.back
  if (back === router.resolve({ query: listOnly() }).fullPath) router.back()
  else void router.replace({ query: listOnly() })
}
function onDrawerSaved(doc: Doc, created: boolean) {
  void reload()
  if (created) void router.replace({ query: { ...listOnly(), edit: String(doc.id) } })
}
function onDrawerDeleted() {
  closeDrawer()
  void reload()
}
onMounted(async () => {
  document.addEventListener('click', onDocumentClick)
  // Not the media library (it browses folders) nor a tree: their lists have no views.
  if (!isMedia && !collection?.tree) void startViews()
  // Searching a folder looks in its subfolders, so the tree comes first.
  await loadTree()
  void load()
})
// Where the list was left (filters, page, scroll), for the document's back link. Before leaving:
// by the time the list unmounts, the route is already the next page's.
onBeforeRouteLeave((_to, from) => {
  leaveList(slug, from.fullPath, tableWrap.value?.scrollTop ?? 0)
})
// A pending search must not apply its query to the next page.
onBeforeUnmount(() => {
  clearTimeout(debounce)
  document.removeEventListener('click', onDocumentClick)
})

function toggleSort(field: string) {
  setQuery({ sort: sort.value === field ? `-${field}` : field, page: undefined })
}
/**
 * A layout has no column headers to sort by: its toolbar offers the title, the sortable columns
 * and the last change, each both ways (and the list's own sort, if it is none of these).
 */
const sortOptions = computed(() => {
  const ways = (name: string, field: string, type: string) => {
    const [up, down] =
      type === 'number'
        ? (['list.sortLow', 'list.sortHigh'] as const)
        : type === 'date'
          ? (['list.sortOld', 'list.sortNew'] as const)
          : (['list.sortAz', 'list.sortZa'] as const)
    return [
      { value: name, label: t(up, { field }) },
      { value: `-${name}`, label: t(down, { field }) },
    ]
  }
  const title = titleField ? collection?.fields.find((f) => f.name === titleField) : undefined
  const options = [
    ...(title && SORTABLE_TYPES.has(title.type)
      ? ways(title.name, titleLabel.value, title.type)
      : []),
    ...columnFields.value
      .filter((f) => SORTABLE_TYPES.has(f.type) && !f.hasMany)
      .flatMap((f) => ways(f.name, label(f.label, humanize(f.name)), f.type)),
    ...ways('updatedAt', t('list.updated'), 'date'),
  ]
  if (!options.some((o) => o.value === sort.value))
    options.unshift({ value: sort.value, label: sort.value })
  return options
})
function setSort(value: string) {
  setQuery({ sort: value, page: undefined })
}
function sortState(field: string): 'ascending' | 'descending' | 'none' {
  if (sort.value === field) return 'ascending'
  if (sort.value === `-${field}`) return 'descending'
  return 'none'
}

const range = computed(() => {
  const r = result.value
  if (!r || r.docs.length === 0) return null
  const from = (r.page - 1) * listLimit.value + 1
  return { from, to: from + r.docs.length - 1 }
})

// --- Selection and bulk actions ---------------------------------------------------------------

const allSelected = computed(
  () => rows.value.length > 0 && rows.value.every((r) => selected.value.has(r.doc.id)),
)
function toggleAll() {
  selected.value = allSelected.value ? new Set() : new Set(rows.value.map((r) => r.doc.id))
}
function toggle(id: Doc['id']) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}
const canPublish = computed(
  () =>
    !!collection?.drafts && !!collection?.permissions.update && !!collection.permissions.publish,
)

/**
 * Every document matching the list, not only the page's (#280): offered once the whole page is
 * selected and more match. Not in a tree, and not for users with roles (each delete asks who
 * gets their documents).
 */
const allMatching = ref(false)
watch(selected, () => {
  allMatching.value = false
})
const moreMatch = computed(
  () =>
    !treeMode.value &&
    !transfers &&
    allSelected.value &&
    !!total.value &&
    (total.value.more || total.value.total > rows.value.length),
)
const tooManyMatch = computed(
  () => !!total.value && (total.value.more || total.value.total > BULK_MAX),
)
const selectedCount = computed(() =>
  allMatching.value && total.value ? total.value.total : selected.value.size,
)

/**
 * Runs an action on the selected documents in one request, or on every match in the background
 * (its progress in the corner). Documents it may not change are skipped, not a stop.
 */
async function bulk(
  action: BulkAction,
  done: (count: number) => string,
  extra: Record<string, unknown> = {},
  ids: Id[] = [...selected.value],
) {
  busy.value = true
  try {
    if (allMatching.value) {
      const where = await listWhere()
      trackBulk(await api<BulkOperation>('POST', `/${slug}/bulk`, { action, where, ...extra }))
      notify('success', t('list.bulkStarted'))
      selected.value = new Set()
      return
    }
    const result = await api<BulkResult>('POST', `/${slug}/bulk`, { action, ids, ...extra })
    if (result.skipped.length === 0 && result.failed.length === 0)
      notify('success', done(result.done))
    else
      notify(
        'error',
        t('bulk.summary', {
          done: result.done,
          skipped: result.skipped.length,
          failed: result.failed.length,
        }),
      )
  } catch (e) {
    notify(
      'error',
      e instanceof ApiError && e.status === 403 ? t('common.forbidden') : (e as Error).message,
    )
  } finally {
    busy.value = false
  }
  await reload()
}
// A background operation on this collection finished: show what it changed.
function onBulkDone(event: Event) {
  if ((event as CustomEvent<BulkOperation>).detail.collection === slug) void reload()
}
onMounted(() => window.addEventListener(BULK_DONE, onBulkDone))
onBeforeUnmount(() => window.removeEventListener(BULK_DONE, onBulkDone))

const publishSelected = () => bulk('publish', (count) => t('list.publishedCount', { count }))
const unpublishSelected = () => bulk('unpublish', (count) => t('list.unpublishedCount', { count }))
/** A single document deleted from its row menu. */
const deleting = ref<Doc | null>(null)
/** Deleting users with roles (`auth.rbac`) asks who gets the documents they own. */
const transfers = slug === 'users' && session.schema?.rbac === true
async function deleteOne(query = '') {
  const doc = deleting.value
  deleting.value = null
  if (!doc) return
  try {
    await api('DELETE', `/${slug}/${doc.id}${query}`)
    notify('success', t('list.deletedCount', { count: 1 }))
  } catch (e) {
    notify(
      'error',
      e instanceof ApiError && e.status === 403 ? t('common.forbidden') : (e as Error).message,
    )
  }
  await reload()
}

async function deleteSelected(query = '') {
  confirming.value = false
  // From the transfer dialog: `?transferTo=<id>`, or `none` for no owner.
  const to = new URLSearchParams(query.replace(/^\?/, '')).get('transferTo')
  await bulk(
    'delete',
    (count) => t('list.deletedCount', { count }),
    to === null ? {} : { transferTo: to === 'none' ? null : to },
  )
}
</script>

<template>
  <p v-if="!collection" class="notice">{{ t('common.notFound') }}</p>
  <template v-else>
    <nav class="crumbs" :aria-label="t('list.breadcrumb')">
      <!-- The menu groups it is in, e.g. Shop › Sales. -->
      <template v-for="crumb in crumbsFor(route.path)" :key="crumb">
        <span>{{ crumb }}</span>
        <ChevronRight :size="14" aria-hidden="true" />
      </template>
      <span class="current">{{ label(collection.labels?.plural, collection.slug) }}</span>
    </nav>
    <header class="toolbar" data-ecms="page-header">
      <div class="heading">
        <h1>{{ label(collection.labels?.plural, collection.slug) }}</h1>
        <button
          type="button"
          class="btn btn-ghost btn-sm btn-icon pin"
          :aria-pressed="isPinned(`collection:${slug}`)"
          :aria-label="isPinned(`collection:${slug}`) ? t('nav.unpin') : t('nav.pin')"
          :title="isPinned(`collection:${slug}`) ? t('nav.unpin') : t('nav.pin')"
          @click="togglePin(`collection:${slug}`)"
        >
          <component :is="isPinned(`collection:${slug}`) ? PinOff : Pin" :size="16" aria-hidden="true" />
        </button>
        <LiveDot v-if="realtime" :status="liveStatus" />
        <span v-if="treeTotal !== null" class="count">{{ t(treeTotal === 1 ? 'list.countOne' : 'list.count', { count: treeTotal.toLocaleString() }) }}</span>
        <span v-else-if="total" class="count">{{ t(total.total === 1 && !total.more ? 'list.countOne' : 'list.count', { count: totalText ?? '' }) }}</span>
      </div>
      <div class="toolbar-actions">
        <button v-if="useFolders && canAddFolder" type="button" class="btn" @click="namingError = ''; naming = { mode: 'new' }">
          <FolderPlus :size="16" aria-hidden="true" />
          {{ t('folders.new') }}
        </button>
        <button v-if="!collection.noExport && !treeMode" type="button" class="btn" @click="exporting = true">
          <Download :size="16" aria-hidden="true" />
          {{ t('export.button') }}
        </button>
        <!-- List actions (#508): two as buttons, the rest in More; on small screens all in More. -->
        <button
          v-for="(action, i) in listActions"
          :key="action.name"
          type="button"
          :class="['btn', 'list-action', { 'btn-primary': action.primary, 'btn-danger': action.confirm?.danger, overflow: i >= 2 }]"
          :disabled="actions.busy.value"
          @click="pressList(action)"
        >
          {{ actionLabel(action) }}
        </button>
        <div v-if="listActions.length" :class="['list-actions-more', { needed: listActions.length > 2 }]">
          <button
            ref="listActionsButton"
            type="button"
            class="btn btn-icon"
            :aria-label="t('actions.more')"
            :title="t('actions.more')"
            :aria-expanded="listActionsMenu"
            aria-haspopup="menu"
            @click="listActionsMenu ? closeListActions(false) : openListActions()"
            @keydown.down.prevent="openListActions()"
          >
            <Ellipsis :size="16" aria-hidden="true" />
          </button>
          <div
            v-if="listActionsMenu"
            ref="listActionsList"
            :class="['menu', { start: listActionsStart }]"
            role="menu"
            :aria-label="t('actions.more')"
            @keydown="onListActionsKey"
          >
            <button
              v-for="(action, i) in listActions"
              :key="action.name"
              type="button"
              :class="['menu-item', { danger: action.confirm?.danger, inline: i < 2 }]"
              role="menuitem"
              :disabled="actions.busy.value"
              @click="pressList(action)"
            >
              {{ actionLabel(action) }}
            </button>
          </div>
        </div>
        <!-- Media is created by uploading, below. -->
        <RouterLink v-if="collection.permissions.create && !isMedia" :to="newLink" class="btn btn-primary">
          <Plus :size="16" aria-hidden="true" />
          {{ t('list.new', { label: label(collection.labels?.singular, singularize(collection.slug)) }) }}
        </RouterLink>
      </div>
    </header>

    <ExportDialog
      v-if="exporting"
      :total="total ? total.total : null"
      :more="total?.more ?? false"
      :selected="selected.size"
      :busy="exportBusy"
      @export="runExport"
      @close="exporting = false"
    />
    <ViewTabs
      v-if="!isMedia && !collection.tree"
      :tabs="viewTabs"
      :active="activeView ? activeView.key : null"
      :dirty="viewDirty"
      :default-key="defaultView"
      :busy="viewsBusy"
      @select="selectView"
      @save="saveView"
      @update="activeView && changeView(activeView.key, { state: currentState }, t('views.updated', { name: activeView.name }))"
      @rename="(key, name) => changeView(key, { name }, t('views.renamed', { name }))"
      @share="(key, shared) => changeView(key, { shared }, t(shared ? 'views.nowShared' : 'views.nowPrivate'))"
      @remove="removeView"
      @set-default="chooseDefault"
    />
    <div v-if="collection.listHeader?.length" class="list-header" data-ecms="list-header">
      <PluginElement
        v-for="component in collection.listHeader"
        :key="component.tag"
        :component="component"
        :collection="slug"
        :query="headerQuery"
        @query="onHeaderQuery"
      />
    </div>
    <div :class="{ library: useFolders }">
    <aside v-if="useFolders" class="library-tree card">
      <FolderTree :tree="tree" :current="currentFolder" :label="t('folders.tree')" @select="openFolder" @drop="onFolderDrop" />
    </aside>
    <div :class="{ 'library-main': useFolders }">
    <nav v-if="useFolders" class="folder-crumbs" :aria-label="t('folders.path')">
      <button type="button" class="crumb" :aria-current="currentFolder === null ? 'page' : undefined" @click="openFolder(null)">{{ t('folders.top') }}</button>
      <template v-for="(node, i) in crumbs" :key="String(node.id)">
        <ChevronRight :size="14" aria-hidden="true" />
        <button type="button" class="crumb" :aria-current="i === crumbs.length - 1 ? 'page' : undefined" @click="openFolder(node.id)">{{ node.name }}</button>
      </template>
    </nav>
    <div class="filters">
      <label v-if="titleField" class="search">
        <span class="visually-hidden">{{ isMedia ? t('media.searchNameAlt') : t('list.search', { field: titleLabel }) }}</span>
        <Search :size="16" class="search-icon" aria-hidden="true" />
        <input v-model="search" class="input" type="search" :placeholder="useFolders && currentFolder !== null ? t('folders.searchIn', { name: here?.name ?? '' }) : isMedia ? t('media.searchNameAlt') : t('list.search', { field: titleLabel })" />
      </label>
      <!-- On a phone: one row that scrolls sideways, under the search. -->
      <div class="filter-strip">
        <!-- First: on a phone the strip scrolls, and this is what opens every filter. -->
        <FilterPanel
          v-if="filterFields.length"
          ref="filterPanel"
          :fields="filterFields"
          :conditions="conditions"
          :time-zone="timeZone"
          @apply="setConditions"
        />
        <div v-if="isMedia" class="type-filter" role="group" :aria-label="t('media.fileType')">
          <button type="button" :class="['chip-btn', { on: mediaType === null }]" :aria-pressed="mediaType === null" @click="setMediaType(null)">{{ t('media.typeAll') }}</button>
          <button v-for="type in MEDIA_TYPES" :key="type" type="button" :class="['chip-btn', { on: mediaType === type }]" :aria-pressed="mediaType === type" @click="setMediaType(type)">{{ t(`media.type.${type}`) }}</button>
        </div>
        <span v-if="searchShort" class="muted" role="status">{{ t('list.searchMin', { count: collection.searchMin ?? 1 }) }}</span>
        <label v-if="collection.drafts" :class="['filter', { on: statusFilter }]">
          <span class="visually-hidden">{{ t('list.status') }}</span>
          <select
            :value="statusFilter"
            @change="setStatusFilter(($event.target as HTMLSelectElement).value)"
          >
            <option value="">{{ t('list.statusAll') }}</option>
            <option value="published">{{ t('list.statusIs', { status: t('status.published') }) }}</option>
            <option value="draft">{{ t('list.statusIs', { status: t('status.draft') }) }}</option>
            <option v-if="collection.schedule" value="scheduled">{{ t('list.statusScheduled') }}</option>
          </select>
        </label>
        <button
          v-if="owner && session.user"
          type="button"
          :class="['btn', 'btn-sm', 'mine', { on: mine }]"
          :aria-pressed="mine"
          :title="t('list.mineHint')"
          @click="setQuick(owner, mine ? null : { equals: String(session.user.id) })"
        >
          <UserRound :size="14" aria-hidden="true" />
          {{ t('list.mine') }}
        </button>
        <label v-for="f in quickFields" :key="f.name" :class="['filter', { on: quickValue(f.name) }]">
          <span class="visually-hidden">{{ label(f.label, f.name) }}</span>
          <select
            :value="quickValue(f.name)"
            @change="setQuick(f.name, ($event.target as HTMLSelectElement).value ? { in: [($event.target as HTMLSelectElement).value] } : null)"
          >
            <option value="">{{ t('list.filterAll', { field: label(f.label, humanize(f.name)) }) }}</option>
            <option v-for="o in f.options" :key="o.value" :value="o.value">
              {{ label(f.label, humanize(f.name)) }}: {{ label(o.label, o.value) }}
            </option>
          </select>
        </label>
        <button v-if="activeFilters" type="button" class="btn btn-ghost btn-sm" @click="clearFilters">
          <X :size="14" aria-hidden="true" />
          {{ t('list.clearFilters') }}
        </button>
        <div v-if="isMedia" class="view-switch" role="group" :aria-label="t('list.view')">
          <button type="button" :class="['btn', 'btn-sm', 'btn-icon', { on: view === 'grid' }]" :aria-pressed="view === 'grid'" :aria-label="t('list.viewGrid')" :title="t('list.viewGrid')" @click="setView('grid')">
            <LayoutGrid :size="15" aria-hidden="true" />
          </button>
          <button type="button" :class="['btn', 'btn-sm', 'btn-icon', { on: view === 'table' }]" :aria-pressed="view === 'table'" :aria-label="t('list.viewTable')" :title="t('list.viewTable')" @click="setView('table')">
            <ListIcon :size="15" aria-hidden="true" />
          </button>
        </div>
        <div v-if="calendarConfig || boardConfig || layouts.length" class="view-switch" role="group" :aria-label="t('calendar.mode')">
          <button v-if="!noTable" type="button" :class="['btn', 'btn-sm', { on: !calendarMode && !boardMode && !activeLayout }]" :aria-pressed="!calendarMode && !boardMode && !activeLayout" @click="setShow('list')">
            <ListIcon :size="15" aria-hidden="true" />
            {{ t('calendar.list') }}
          </button>
          <button v-for="layout in layouts" :key="layout.name" type="button" :class="['btn', 'btn-sm', { on: activeLayout === layout }]" :aria-pressed="activeLayout === layout" :data-layout="layout.name" @click="setShow(layout.name)">
            <component :is="layoutIcon(layout.icon)" :size="15" aria-hidden="true" />
            {{ label(layout.label, layout.name) }}
          </button>
          <button v-if="calendarConfig" type="button" :class="['btn', 'btn-sm', { on: calendarMode }]" :aria-pressed="calendarMode" @click="setShow('calendar')">
            <CalendarDays :size="15" aria-hidden="true" />
            {{ t('calendar.calendar') }}
          </button>
          <button v-if="boardConfig" type="button" :class="['btn', 'btn-sm', { on: boardMode }]" :aria-pressed="boardMode" @click="setShow('board')">
            <Columns3 :size="15" aria-hidden="true" />
            {{ t('board.board') }}
          </button>
        </div>
        <!-- The table's own tools stay together at the end: a wrapped row never leaves one alone. -->
        <div v-if="!grid && !calendarMode && !boardMode && !activeLayout" class="table-tools">
          <div class="view-switch" role="group" :aria-label="t('list.density')">
            <button type="button" class="btn btn-sm btn-icon" :class="{ active: density === 'comfortable' }" :aria-pressed="density === 'comfortable'" :aria-label="t('list.comfortable')" :title="t('list.comfortable')" @click="setDensity('comfortable')">
              <Rows3 :size="15" aria-hidden="true" />
            </button>
            <button type="button" class="btn btn-sm btn-icon" :class="{ active: density === 'compact' }" :aria-pressed="density === 'compact'" :aria-label="t('list.compact')" :title="t('list.compact')" @click="setDensity('compact')">
              <Rows4 :size="15" aria-hidden="true" />
            </button>
          </div>
          <div v-if="columnFields.length" ref="columnsMenu" class="columns">
            <button type="button" class="btn btn-sm" :aria-expanded="columnsOpen" aria-haspopup="true" @click="columnsOpen = !columnsOpen">
              <Columns3 :size="15" aria-hidden="true" />
              {{ t('list.columns') }}
            </button>
            <div v-if="columnsOpen" class="menu">
              <p class="menu-title">{{ t('list.showColumns') }}</p>
              <label v-for="f in columnFields" :key="f.name" class="menu-item">
                <input type="checkbox" :checked="shownColumns.includes(f.name)" @change="toggleColumn(f.name)" />
                {{ label(f.label, humanize(f.name)) }}
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
    <FilterChips
      :conditions="conditions"
      :fields="filterFields"
      :all-fields="collection.fields"
      :owner="owner"
      :user-id="session.user ? String(session.user.id) : undefined"
      :time-zone="timeZone"
      @remove="(i) => setConditions(conditions.filter((_, j) => j !== i))"
      @edit="filterPanel?.show()"
    />

    <ul v-if="useFolders && !search && subfolders.length" class="folders">
      <li
        v-for="folder in subfolders"
        :key="String(folder.id)"
        :class="['folder', { over: overFolder === String(folder.id) }]"
        @dragover.prevent="overFolder = String(folder.id)"
        @dragleave="overFolder = null"
        @drop.prevent="onFolderDrop(folder.id)"
      >
        <button type="button" class="folder-open" @click="openFolder(folder.id)">
          <FolderIcon :size="20" aria-hidden="true" class="folder-icon" />
          <span class="folder-name">{{ folder.name }}</span>
          <Lock v-if="folder.permissions" :size="13" class="folder-lock" :aria-label="t('folders.restricted')" />
          <EyeOff v-if="folder.private" :size="13" class="folder-lock" :aria-label="t('folders.private')" />
        </button>
        <div v-if="atLeast(folder.level, 'manage') || canSetPermissions" class="folder-menu">
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-icon"
            :aria-label="t('folders.actions', { name: folder.name })"
            :aria-expanded="folderMenu === String(folder.id)"
            aria-haspopup="menu"
            @click="folderMenu = folderMenu === String(folder.id) ? null : String(folder.id)"
          >
            <Ellipsis :size="16" aria-hidden="true" />
          </button>
          <div v-if="folderMenu === String(folder.id)" class="menu" role="menu">
            <template v-if="atLeast(folder.level, 'manage')">
              <button type="button" class="menu-item" role="menuitem" @click="folderMenu = null; namingError = ''; naming = { mode: 'rename', folder }">
                <Pencil :size="15" aria-hidden="true" />
                {{ t('folders.rename') }}
              </button>
              <button type="button" class="menu-item" role="menuitem" @click="folderMenu = null; moving = { folder }">
                <FolderInput :size="15" aria-hidden="true" />
                {{ t('folders.moveFolder') }}
              </button>
            </template>
            <button v-if="canSetPermissions" type="button" class="menu-item" role="menuitem" @click="folderMenu = null; permissionsOf = folder">
              <Shield :size="15" aria-hidden="true" />
              {{ t('folders.permissions') }}
            </button>
            <button v-if="atLeast(folder.level, 'manage')" type="button" class="menu-item danger" role="menuitem" @click="folderMenu = null; deletingFolder = folder">
              <Trash2 :size="15" aria-hidden="true" />
              {{ t('folders.delete') }}
            </button>
          </div>
        </div>
      </li>
    </ul>

    <UploadDropzone
      v-if="isMedia && collection.permissions.create && (!useFolders || canUploadHere)"
      class="dropzone"
      :accept="session.schema?.upload?.mimeTypes.join(',')"
      :folder="useFolders ? currentFolder : undefined"
      @uploaded="onUploaded"
    />

    <div v-if="error" class="notice notice-error load-error" role="alert">
      <span>{{ error }}</span>
      <button type="button" class="btn btn-sm" :disabled="loading" @click="reload()">
        <RotateCw :size="14" aria-hidden="true" />
        {{ t('list.retry') }}
      </button>
    </div>

    <!-- Live changes that would add, move or remove rows: shown when asked (ADR-0070). -->
    <div v-if="realtime && !calendarMode" class="live-changes" aria-live="polite">
      <button v-if="pendingIds.size || pendingReset" type="button" class="live-pill" @click="showChanges">
        {{ pendingIds.size ? t(pendingIds.size === 1 ? 'live.changesOne' : 'live.changes', { count: pendingIds.size.toLocaleString() }) : t('live.changesSome') }}
        <span aria-hidden="true">—</span>
        <strong>{{ t('live.show') }}</strong>
      </button>
    </div>
    <CalendarView
      v-if="calendarMode && collection.calendar"
      ref="calendarRef"
      :config-of="() => calendarConfig"
      :load="loadCalendar"
      :reload-key="JSON.stringify(whereOf() ?? null)"
      :selectable="collection.permissions.create"
      :view="calendarView"
      :date="calendarDate"
      :day="calendarDay"
      @open="(to: string) => router.push(to)"
      @select="onCalendarSelect"
      @update:view="onCalendarView"
      @update:day="onCalendarDay"
    />
    <BoardView
      v-else-if="boardMode && collection.board"
      ref="boardRef"
      :collection="collection"
      :load="loadCards"
      :reload-key="JSON.stringify([whereOf() ?? null, sort])"
      :link-of="cardLink"
      @open="(to: string) => router.push(to)"
    />
    <div v-else-if="activeLayout" class="list-layout" data-ecms="list-layout" :data-layout="activeLayout.name" :aria-busy="loading">
      <!-- What the table's header does: select the page, and sort. -->
      <div class="layout-bar">
        <label v-if="rows.length" class="grid-all">
          <input type="checkbox" :checked="allSelected" @change="toggleAll" />
          {{ t('list.selectAll') }}
        </label>
        <label class="layout-sort">
          <span>{{ t('list.sortBy') }}</span>
          <select :value="sort" @change="setSort(($event.target as HTMLSelectElement).value)">
            <option v-for="o in sortOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </label>
      </div>
      <p v-if="allMatching && total" class="select-matching" role="status">
        {{ t('list.allMatchingSelected', { count: total.total.toLocaleString() }) }}
        <button type="button" class="link-btn" @click="selected = new Set()">{{ t('list.clearSelection') }}</button>
      </p>
      <p v-else-if="moreMatch" class="select-matching" role="status">
        {{ t('list.pageSelected', { count: rows.length.toLocaleString() }) }}
        <span v-if="tooManyMatch">{{ t('list.tooManyToSelect') }}</span>
        <button v-else-if="total" type="button" class="link-btn" @click="allMatching = true">{{ t('list.selectAllMatching', { count: total.total.toLocaleString() }) }}</button>
      </p>
      <PluginElement
        :key="activeLayout.name"
        :component="activeLayout.component"
        :collection="slug"
        :query="headerQuery"
        :list="layoutState"
        @query="onHeaderQuery"
        @select="onLayoutSelect"
        @open="onLayoutOpen"
      />
    </div>
    <div v-else ref="tableWrap" tabindex="-1" :class="['card', 'table-wrap', { 'grid-wrap': grid, scroll: !grid, compact: density === 'compact', reloading }]" :aria-busy="loading">
      <div v-if="reloading" class="progress-line table-progress" aria-hidden="true"><span /></div>
      <LoadingStatus v-if="firstLoad || reloading" />
      <p v-if="allMatching && total" class="select-matching" role="status">
        {{ t('list.allMatchingSelected', { count: total.total.toLocaleString() }) }}
        <button type="button" class="link-btn" @click="selected = new Set()">{{ t('list.clearSelection') }}</button>
      </p>
      <p v-else-if="moreMatch" class="select-matching" role="status">
        {{ t('list.pageSelected', { count: rows.length.toLocaleString() }) }}
        <span v-if="tooManyMatch">{{ t('list.tooManyToSelect') }}</span>
        <button v-else-if="total" type="button" class="link-btn" @click="allMatching = true">{{ t('list.selectAllMatching', { count: total.total.toLocaleString() }) }}</button>
      </p>
      <template v-if="grid">
        <label v-if="rows.length" class="grid-all">
          <input type="checkbox" :checked="allSelected" @change="toggleAll" />
          {{ t('list.selectAll') }}
        </label>
        <ul class="media-grid">
          <template v-if="firstLoad">
            <li v-for="n in 12" :key="`skeleton-${n}`" class="media-card skeleton-card" aria-hidden="true">
              <Skeleton shape="block" class="skeleton-thumb" />
              <Skeleton width="75%" />
              <Skeleton width="45%" height="0.7em" />
            </li>
          </template>
          <li
            v-for="{ doc } in rows"
            :key="doc.id"
            :class="['media-card', { selected: selected.has(doc.id), selecting: selected.size > 0, deleted: isDeleted(doc) }]"
            :draggable="useFolders && collection.permissions.update"
            @dragstart="onRowDragStart($event, doc)"
          >
            <RouterLink :to="docLink(doc.id)" class="media-card-link">
              <MediaThumb :media="doc" size="card" />
              <span class="media-card-name" :title="titleOf(collection, doc)">{{ doc.alt || titleOf(collection, doc) }}</span>
              <span class="media-card-meta muted">{{ fileMeta(doc) }}</span>
            </RouterLink>
            <input
              class="media-card-check"
              type="checkbox"
              :checked="selected.has(doc.id)"
              :aria-label="t('list.selectRow', { title: titleOf(collection, doc) })"
              @change="toggle(doc.id)"
            />
            <div class="row-menu media-card-menu">
              <button
                type="button"
                class="btn btn-ghost btn-sm btn-icon"
                :aria-label="t('list.rowActions', { title: titleOf(collection, doc) })"
                :aria-expanded="rowMenu === doc.id"
                aria-haspopup="menu"
                @click="rowMenu = rowMenu === doc.id ? null : doc.id"
              >
                <Ellipsis :size="16" aria-hidden="true" />
              </button>
              <div v-if="rowMenu === doc.id" class="menu" role="menu">
                <RouterLink :to="docLink(doc.id)" class="menu-item" role="menuitem">
                  <Pencil :size="15" aria-hidden="true" />
                  {{ t('list.open') }}
                </RouterLink>
                <button
                  v-if="useFolders && collection.permissions.update"
                  type="button"
                  class="menu-item"
                  role="menuitem"
                  @click="rowMenu = null; moving = { files: [doc.id] }"
                >
                  <FolderInput :size="15" aria-hidden="true" />
                  {{ t('folders.moveTo') }}
                </button>
                <button
                  v-if="collection.permissions.delete"
                  type="button"
                  class="menu-item danger"
                  role="menuitem"
                  @click="rowMenu = null; deleting = doc"
                >
                  <Trash2 :size="15" aria-hidden="true" />
                  {{ t('edit.delete') }}
                </button>
              </div>
            </div>
          </li>
        </ul>
      </template>
      <table v-else>
        <thead>
          <tr>
            <th class="check">
              <input type="checkbox" :checked="allSelected" :aria-label="t('list.selectAll')" @change="toggleAll" />
            </th>
            <th v-if="isMedia" class="preview"><span class="visually-hidden">{{ t('media.preview') }}</span></th>
            <th :aria-sort="titleField ? sortState(titleField) : undefined">
              <button v-if="titleField" type="button" class="sort" @click="toggleSort(titleField)">
                {{ titleLabel }}
                <ArrowUp v-if="sortState(titleField) === 'ascending'" :size="13" aria-hidden="true" />
                <ArrowDown v-else-if="sortState(titleField) === 'descending'" :size="13" aria-hidden="true" />
              </button>
              <span v-else>{{ titleLabel }}</span>
            </th>
            <th v-for="f in extraColumns" :key="f.name" :aria-sort="SORTABLE_TYPES.has(f.type) && !f.hasMany ? sortState(f.name) : undefined">
              <button v-if="SORTABLE_TYPES.has(f.type) && !f.hasMany" type="button" class="sort" @click="toggleSort(f.name)">
                {{ label(f.label, humanize(f.name)) }}
                <ArrowUp v-if="sortState(f.name) === 'ascending'" :size="13" aria-hidden="true" />
                <ArrowDown v-else-if="sortState(f.name) === 'descending'" :size="13" aria-hidden="true" />
              </button>
              <span v-else>{{ label(f.label, humanize(f.name)) }}</span>
            </th>
            <th v-if="localized">{{ t('list.translations') }}</th>
            <th v-if="collection.drafts">{{ t('list.status') }}</th>
            <th :aria-sort="sortState('updatedAt')" class="date">
              <button type="button" class="sort" @click="toggleSort('updatedAt')">
                {{ t('list.updated') }}
                <ArrowUp v-if="sortState('updatedAt') === 'ascending'" :size="13" aria-hidden="true" />
                <ArrowDown v-else-if="sortState('updatedAt') === 'descending'" :size="13" aria-hidden="true" />
              </button>
            </th>
            <th class="more"><span class="visually-hidden">{{ t('edit.manage') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <template v-if="firstLoad">
            <tr v-for="n in 8" :key="`skeleton-${n}`" class="skeleton-row" aria-hidden="true">
              <td class="check"><Skeleton shape="block" width="1rem" height="1rem" /></td>
              <td v-if="isMedia" class="preview"><Skeleton shape="block" width="2.5rem" height="2.5rem" /></td>
              <td><Skeleton :width="`${9 + ((n * 5) % 7)}rem`" /></td>
              <td v-for="f in extraColumns" :key="f.name"><Skeleton width="5rem" /></td>
              <td v-if="localized"><Skeleton width="3rem" /></td>
              <td v-if="collection.drafts"><Skeleton shape="block" width="4.5rem" height="1.4rem" /></td>
              <td class="date"><Skeleton width="6rem" /></td>
              <td class="more" />
            </tr>
          </template>
          <tr
            v-for="{ doc, depth } in rows"
            :key="doc.id"
            :class="{ selected: selected.has(doc.id), deleted: isDeleted(doc) }"
            :draggable="useFolders && collection.permissions.update && !isDeleted(doc)"
            @dragstart="onRowDragStart($event, doc)"
          >
            <td class="check">
              <input
                type="checkbox"
                :checked="selected.has(doc.id)"
                :disabled="isDeleted(doc)"
                :aria-label="t('list.selectRow', { title: titleOf(collection, doc) })"
                @change="toggle(doc.id)"
              />
            </td>
            <td v-if="isMedia" class="preview"><MediaThumb :media="doc" /></td>
            <td class="title-cell">
              <span v-if="treeMode" class="tree" :style="{ '--depth': depth }">
                <button
                  v-if="hasChildren(doc)"
                  type="button"
                  class="tree-toggle"
                  :aria-expanded="expanded.has(String(doc.id))"
                  :aria-label="t(expanded.has(String(doc.id)) ? 'list.collapse' : 'list.expand', { title: titleOf(collection, doc) })"
                  @click="toggleNode(doc)"
                >
                  <ChevronRight :size="15" aria-hidden="true" />
                </button>
                <span v-else class="tree-toggle" aria-hidden="true" />
                <RouterLink :to="docLink(doc.id)" class="title-link">{{ titleOf(collection, doc) }}</RouterLink>
              </span>
              <RouterLink v-else :to="docLink(doc.id)" class="title-link">{{ titleOf(collection, doc) }}</RouterLink>
              <span v-if="isDeleted(doc)" class="badge deleted-tag">{{ t('live.deleted') }}</span>
            </td>
            <td v-for="f in extraColumns" :key="f.name" class="muted value-cell" :data-label="label(f.label, humanize(f.name))">
              <!-- A field type's own cell, e.g. a color swatch. -->
              <PluginElement
                v-if="f.admin?.cell"
                :component="f.admin.cell"
                :value="doc[f.name] ?? null"
                :field="f"
                :doc="doc"
                :label="label(f.label, humanize(f.name))"
                read-only
              />
              <template v-else>{{ cell(f, doc[f.name]) }}</template>
            </td>
            <td v-if="localized && localization" class="translations">
              <span
                v-for="code in localization.locales"
                :key="code"
                :class="['lang', missing.get(String(doc.id))?.includes(code) ? 'todo' : 'done']"
                :title="`${localeName(code)}: ${t(missing.get(String(doc.id))?.includes(code) ? 'list.untranslated' : 'list.translated')}`"
              >
                <span aria-hidden="true">{{ code.toUpperCase() }}</span>
                <span class="visually-hidden">
                  {{ localeName(code) }}: {{ t(missing.get(String(doc.id))?.includes(code) ? 'list.untranslated' : 'list.translated') }}
                </span>
              </span>
            </td>
            <td v-if="collection.drafts" class="status-cell">
              <StatusBadges :status="shownOf(doc)" />
            </td>
            <td class="date muted">{{ formatDate(doc.updatedAt) }}</td>
            <td class="more">
              <div class="row-menu">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm btn-icon"
                  :aria-label="t('list.rowActions', { title: titleOf(collection, doc) })"
                  :aria-expanded="rowMenu === doc.id"
                  aria-haspopup="menu"
                  @click="rowMenu = rowMenu === doc.id ? null : doc.id"
                >
                  <Ellipsis :size="16" aria-hidden="true" />
                </button>
                <div v-if="rowMenu === doc.id" class="menu" role="menu">
                  <RouterLink :to="docLink(doc.id)" class="menu-item" role="menuitem">
                    <Pencil :size="15" aria-hidden="true" />
                    {{ t('list.open') }}
                  </RouterLink>
                  <button
                    v-for="action in rowActions"
                    :key="action.name"
                    type="button"
                    :class="['menu-item', action.confirm?.danger && 'danger']"
                    role="menuitem"
                    @click="pressRow(action, doc.id)"
                  >
                    {{ actionLabel(action) }}
                  </button>
                  <button
                    v-if="collection.permissions.delete"
                    type="button"
                    class="menu-item danger"
                    role="menuitem"
                    @click="
                      rowMenu = null;
                      deleting = doc
                    "
                  >
                    <Trash2 :size="15" aria-hidden="true" />
                    {{ t('edit.delete') }}
                  </button>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="result && !result.docs.length" class="empty">
        <component :is="search || activeFilters ? SearchX : Inbox" :size="28" aria-hidden="true" class="empty-icon" />
        <p>{{ search || activeFilters ? t('list.noResults') : collection.empty?.description ? label(collection.empty.description, '') : t('list.empty') }}</p>
        <a
          v-if="!search && !activeFilters && collection.empty?.link"
          :href="collection.empty.link.href"
          target="_blank"
          rel="noopener"
          class="empty-link"
        >{{ label(collection.empty.link.label, '') }}</a>
        <RouterLink
          v-if="!search && !activeFilters && collection.permissions.create && !isMedia"
          :to="newLink"
          class="btn btn-sm"
        >
          <Plus :size="15" aria-hidden="true" />
          {{ t('list.createFirst') }}
        </RouterLink>
      </div>
      <div v-if="range" class="table-footer">
        <span>{{ t('list.showing', { from: range.from.toLocaleString(), to: range.to.toLocaleString(), total: totalText ?? '…' }) }}</span>
        <nav v-if="result && (page > 1 || result.hasNextPage)" class="pagination" :aria-label="humanize('pagination')">
          <button type="button" class="btn btn-sm btn-icon" :disabled="page <= 1" :aria-label="t('list.previous')" :title="t('list.previous')" @click="setQuery({ page: page - 1 === 1 ? undefined : String(page - 1) })">
            <ChevronLeft :size="16" aria-hidden="true" />
          </button>
          <template v-for="(link, i) in links" :key="i">
            <span v-if="link === 'gap'" class="page-gap" aria-hidden="true">…</span>
            <button
              v-else
              type="button"
              class="btn btn-sm page-link"
              :class="{ current: link === page }"
              :aria-current="link === page ? 'page' : undefined"
              :aria-label="t('list.pageNumber', { page: link.toLocaleString() })"
              @click="setQuery({ page: link === 1 ? undefined : String(link) })"
            >{{ link.toLocaleString() }}</button>
          </template>
          <button type="button" class="btn btn-sm btn-icon" :disabled="!result.hasNextPage" :aria-label="t('list.next')" :title="t('list.next')" @click="setQuery({ page: String(page + 1) })">
            <ChevronRight :size="16" aria-hidden="true" />
          </button>
          <form class="page-go" @submit.prevent="goToPage">
            <label :for="`go-to-${slug}`">{{ t('list.goTo') }}</label>
            <input :id="`go-to-${slug}`" v-model="goTo" class="input" type="number" min="1" inputmode="numeric" />
          </form>
        </nav>
        <label class="page-size">
          <span>{{ t('list.perPage') }}</span>
          <select class="input" :value="pageSize" @change="setPageSize(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="size in PAGE_SIZES" :key="size" :value="size">{{ size }}</option>
          </select>
        </label>
      </div>
    </div>
    </div>
    </div>

    <Transition name="bulk">
      <div v-if="selected.size" class="bulk" role="toolbar" :aria-label="t('list.bulkActions')">
        <span class="bulk-count">{{ t('list.selected', { count: selectedCount.toLocaleString() }) }}</span>
        <button v-if="canPublish" type="button" class="bulk-btn" :disabled="busy" @click="publishSelected">
          <Send :size="15" aria-hidden="true" />
          {{ t('list.publishSelected') }}
        </button>
        <button v-if="canPublish" type="button" class="bulk-btn" :disabled="busy" @click="unpublishSelected">
          <Eye :size="15" aria-hidden="true" />
          {{ t('list.unpublishSelected') }}
        </button>
        <button v-if="useFolders && collection.permissions.update" type="button" class="bulk-btn" :disabled="busy" @click="moving = { files: [...selected] }">
          <FolderInput :size="15" aria-hidden="true" />
          {{ t('folders.moveTo') }}
        </button>
        <button
          v-for="action in bulkActions"
          :key="action.name"
          type="button"
          :class="['bulk-btn', action.confirm?.danger && 'danger']"
          :disabled="busy || actions.busy.value"
          @click="pressBulk(action)"
        >
          {{ actionLabel(action) }}
        </button>
        <button v-if="collection.permissions.delete && !collection.confirmDelete" type="button" class="bulk-btn danger" :disabled="busy" @click="confirming = true">
          <Trash2 :size="15" aria-hidden="true" />
          {{ t('list.deleteSelected') }}
        </button>
        <button type="button" class="bulk-btn icon" :aria-label="t('list.clearSelection')" @click="selected = new Set()">
          <X :size="15" aria-hidden="true" />
        </button>
      </div>
    </Transition>

    <template v-if="useFolders">
      <FolderNameDialog
        :open="naming !== null"
        :title="naming?.mode === 'rename' ? t('folders.renameTitle', { name: naming.folder.name }) : t('folders.newTitle')"
        :initial="naming?.mode === 'rename' ? naming.folder.name : ''"
        :error="namingError"
        @save="saveName"
        @cancel="naming = null"
      />
      <FolderMoveDialog
        :open="moving !== null"
        :title="moving && 'folder' in moving ? t('folders.moveFolderTitle', { name: moving.folder.name }) : t('folders.moveFilesTitle', { count: moving && 'files' in moving ? moving.files.length : 0 })"
        :tree="tree"
        :need="moving && 'folder' in moving ? 'manage' : 'edit'"
        :root-level="rootLevel"
        :exclude="movingExclude"
        :from="moving && 'folder' in moving ? moving.folder.parent : currentFolder"
        @move="moveTo"
        @cancel="moving = null"
      />
      <FolderPermissionsDialog
        :open="permissionsOf !== null"
        :folder="permissionsOf"
        :tree="tree"
        @saved="onPermissionsSaved"
        @cancel="permissionsOf = null"
      />
      <ConfirmDialog
        :open="confirmMove !== null"
        :message="confirmMove?.message ?? ''"
        :confirm-label="t('folders.move')"
        @confirm="runConfirmedMove"
        @cancel="confirmMove = null"
      />
      <ConfirmDialog
        :open="deletingFolder !== null"
        :message="t('folders.confirmDelete', { name: deletingFolder?.name ?? '', parent: parentName(deletingFolder) })"
        :confirm-label="t('folders.delete')"
        @confirm="deleteFolder"
        @cancel="deletingFolder = null"
      />
    </template>
    <DocumentDrawer
      v-if="calendarNew"
      :slug="slug"
      :id="null"
      :initial="calendarNew"
      @saved="onCalendarSaved"
      @close="calendarNew = null"
    />
    <DocumentDrawer
      v-if="drawerId !== undefined"
      :key="String(drawerId)"
      :slug="slug"
      :id="drawerId"
      @saved="onDrawerSaved"
      @deleted="onDrawerDeleted"
      @close="closeDrawer"
    />
    <ActionDialog
      :pending="actions.pending.value"
      :errors="actions.errors.value"
      :busy="actions.busy.value"
      @submit="actions.submit"
      @cancel="actions.cancel"
    />
    <template v-if="transfers">
      <TransferDialog
        :open="deleting !== null"
        :user-ids="deleting ? [deleting.id] : []"
        :message="t('list.confirmDelete', { count: 1 })"
        @confirm="deleteOne"
        @cancel="deleting = null"
      />
      <TransferDialog
        :open="confirming"
        :user-ids="[...selected]"
        :message="t('list.confirmDelete', { count: selected.size })"
        @confirm="deleteSelected"
        @cancel="confirming = false"
      />
    </template>
    <template v-else>
      <DeleteDialog
        :open="deleting !== null"
        :collection="collection"
        :doc="deleting ? { id: deleting.id, title: titleOf(collection, deleting) } : null"
        :message="t('list.confirmDelete', { count: 1 })"
        @confirm="deleteOne()"
        @cancel="deleting = null"
      />
      <ConfirmDialog
        :open="confirming"
        :message="t('list.confirmDelete', { count: selectedCount.toLocaleString() })"
        :type-to-confirm="selectedCount > TYPE_TO_DELETE ? selectedCount : undefined"
        :confirm-label="t('edit.delete')"
        @confirm="deleteSelected()"
        @cancel="confirming = false"
      />
    </template>
  </template>
</template>

<style scoped>
.view-switch {
  display: flex;
  gap: 0.15rem;
  padding: 0.15rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.view-switch .btn {
  border-color: transparent;
}
.view-switch .btn.on {
  background: var(--accent-soft);
  color: var(--accent-ink);
}
.grid-wrap {
  padding: 0.75rem;
}
.grid-all {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  margin: 0 0 0.6rem 0.25rem;
  color: var(--text-muted);
  font-size: 0.85rem;
}
.media-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.media-card {
  position: relative;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
}
.media-card:hover {
  border-color: var(--border-strong);
}
.media-card.selected {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft);
}
.media-card-link {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  padding: 0.4rem 0.4rem 0.55rem;
  color: var(--text);
  text-decoration: none;
}
.media-card-link :deep(.thumb) {
  margin-bottom: 0.35rem;
}
.media-card-name {
  overflow: hidden;
  padding: 0 0.15rem;
  font-size: 0.85rem;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.media-card-meta {
  padding: 0 0.15rem;
  font-size: 0.75rem;
}
/* The checkbox and menu show on hover, while selecting, and always on touch screens. */
.media-card-check {
  position: absolute;
  top: 0.7rem;
  left: 0.7rem;
  width: 1.05rem;
  height: 1.05rem;
  opacity: 0;
}
.media-card .media-card-menu {
  position: absolute;
  top: 0.55rem;
  right: 0.55rem;
  opacity: 0;
}
.media-card-menu .btn {
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}
.media-card:hover .media-card-check,
.media-card:hover .media-card-menu,
.media-card:focus-within .media-card-check,
.media-card:focus-within .media-card-menu,
.media-card.selecting .media-card-check,
.media-card.selected .media-card-check,
.media-card-menu:has([aria-expanded='true']) {
  opacity: 1;
}
@media (hover: none) {
  .media-card-check,
  .media-card-menu {
    opacity: 1;
  }
}
.media-card-menu .menu {
  right: 0;
  min-width: 10rem;
}
.library {
  display: grid;
  grid-template-columns: 15rem minmax(0, 1fr);
  gap: 1.25rem;
  align-items: start;
}
.library-tree {
  position: sticky;
  top: 1rem;
  max-height: calc(100vh - 2rem);
  overflow-y: auto;
  padding: 0.5rem;
}
@media (max-width: 900px) {
  .library {
    display: block;
  }
  .library-tree {
    display: none;
  }
}
.folder-crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem;
  margin-bottom: 0.75rem;
  color: var(--faint);
}
.crumb {
  padding: 0.15rem 0.35rem;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.9rem;
  cursor: pointer;
}
.crumb:hover {
  background: var(--surface-2);
}
.crumb[aria-current='page'] {
  color: var(--text);
  font-weight: 600;
}
.folders {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
  gap: 0.6rem;
  margin: 0 0 1rem;
  padding: 0;
  list-style: none;
}
.folder {
  position: relative;
  display: flex;
  align-items: center;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
}
.folder:hover {
  border-color: var(--border-strong);
}
.folder.over {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft);
}
.folder-open {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  flex: 1;
  min-width: 0;
  padding: 0.65rem 0.75rem;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  font-weight: 550;
  text-align: left;
  cursor: pointer;
}
.folder-icon {
  flex: none;
  color: var(--accent);
}
.folder-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.folder-lock {
  flex: none;
  color: var(--faint);
}
.folder-menu {
  position: relative;
  margin-right: 0.25rem;
}
.folder-menu .menu {
  right: 0;
  min-width: 11rem;
}
tr[draggable='true'] {
  cursor: grab;
}
.crumbs {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  margin-bottom: 0.4rem;
  color: var(--faint);
  font-size: 0.875rem;
}
.crumbs .current {
  color: var(--text-muted);
}
.more {
  width: 3rem;
  text-align: right;
}
.row-menu {
  position: relative;
  display: inline-block;
}
.row-menu .menu {
  min-width: 10rem;
}
.menu-item.danger {
  color: var(--danger);
}
a.menu-item,
button.menu-item {
  width: 100%;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-decoration: none;
  text-align: left;
}
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 1rem;
  margin-bottom: 1.25rem;
}
.heading {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
  min-width: 0;
}
.count {
  color: var(--faint);
  font-size: 0.9rem;
  white-space: nowrap;
}
.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}
/* A layout of your own (`admin.list.layouts`) in place of the table. */
.list-layout {
  min-width: 0;
}
.layout-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  margin-bottom: 0.75rem;
}
.layout-bar .grid-all {
  margin: 0;
}
.layout-sort {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  margin-left: auto;
  color: var(--text-muted);
  font-size: 0.85rem;
}
.layout-sort select {
  min-height: 2.25rem;
  padding: 0 2.25rem 0 0.75rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  /* The color only: the arrow is the global select's background image. */
  background-color: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
}
.list-layout .select-matching {
  margin-bottom: 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

/* List actions: after two, in More; More's copies of the first two show on small screens only. */
.list-action.overflow,
.list-actions-more:not(.needed),
.list-actions-more .menu-item.inline {
  display: none;
}
.list-actions-more {
  position: relative;
}
.list-actions-more .menu {
  min-width: 12rem;
}
/* As tall as the buttons beside it. */
.list-actions-more > .btn-icon {
  width: 2.25rem;
  min-height: 2.25rem;
}
/* Where the right edge would leave the screen (e.g. on a phone): from the left edge. */
.list-actions-more .menu.start {
  right: auto;
  left: 0;
}
.list-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 0.9rem;
}
.filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 0.9rem;
}
/* Its items are the row's own on a larger screen. */
.filter-strip {
  display: contents;
}
.search {
  position: relative;
  flex: 1 1 13rem;
  max-width: 22rem;
}
.search-icon {
  position: absolute;
  left: 0.75rem;
  top: 50%;
  transform: translateY(-50%);
  color: var(--faint);
  pointer-events: none;
}
.search .input {
  height: 2.5rem;
  padding-left: 2.3rem;
}
.segmented {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 9px;
  background: var(--surface-2);
}
.segmented button {
  min-height: 1.95rem;
  padding: 0 0.7rem;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
}
.segmented button.on {
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow-sm);
}
/* One height for the toolbar: the search's. */
.filter-strip > .btn,
.filters :deep(.filter-wrap > .btn),
.columns > .btn {
  min-height: 2.5rem;
}
.filter select {
  min-height: 2.5rem;
  padding: 0 2.25rem 0 0.75rem;
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-sm);
  /* The color only: the arrow is the global select's background image. */
  background-color: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
}
.mine.on {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-ink);
}
.filter.on select {
  border-style: solid;
  border-color: transparent;
  background-color: var(--accent-soft);
  color: var(--accent-ink);
}
.table-tools {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-left: auto;
}
.columns {
  position: relative;
}
.menu {
  position: absolute;
  right: 0;
  top: calc(100% + 0.35rem);
  z-index: 10;
  min-width: 13rem;
  padding: 0.35rem;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: var(--shadow);
}
.menu-title {
  margin: 0;
  padding: 0.35rem 0.5rem;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--faint);
}
.menu-item {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-height: 2.1rem;
  padding: 0 0.5rem;
  border-radius: 6px;
  font-size: 0.9rem;
  cursor: pointer;
}
.menu-item:hover {
  background: var(--surface-2);
}
.menu-item input,
.check input {
  width: 1rem;
  height: 1rem;
  accent-color: var(--accent);
}
.dropzone {
  margin-bottom: 0.9rem;
}
.table-wrap {
  position: relative;
  overflow-x: auto;
}
/*
 * A table scrolls in its own box, under a sticky header and above a sticky footer (#281), so
 * the column names and the pages stay in view however long the list.
 */
.table-wrap.scroll {
  max-height: max(22rem, calc(100dvh - 13rem));
  overflow: auto;
}
.table-wrap.scroll thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--surface);
  box-shadow: inset 0 -1px var(--border);
}
.table-wrap.scroll .table-footer {
  position: sticky;
  bottom: 0;
  left: 0;
  z-index: 2;
  background: var(--surface);
  border-top: 1px solid var(--border);
}
.table-wrap.compact th,
.table-wrap.compact td {
  padding-top: 0.3rem;
  padding-bottom: 0.3rem;
}
.table-wrap.compact .preview {
  padding-top: 0.15rem;
  padding-bottom: 0.15rem;
}
.load-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}
.table-progress {
  position: absolute;
  inset: 0 0 auto;
  z-index: 1;
}
/* Reloading: the rows shown stay in place, dimmed, until the new ones arrive. */
.table-wrap.reloading tbody,
.table-wrap.reloading .media-grid {
  opacity: 0.55;
  transition: opacity 0.15s;
}
.skeleton-row td {
  vertical-align: middle;
}
.skeleton-row .check .skeleton {
  border-radius: 4px;
}
.skeleton-card {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.4rem 0.4rem 0.7rem;
}
.skeleton-thumb {
  width: 100%;
  height: auto;
  aspect-ratio: 4 / 3;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th,
td {
  padding: 0.7rem 0.9rem;
  text-align: left;
  border-bottom: 1px solid var(--border);
}
th {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--faint);
  white-space: nowrap;
}
tbody tr:hover td {
  background: var(--surface-2);
}
tr.selected td {
  background: var(--accent-soft);
}
/* Deleted elsewhere while shown (live updates): greyed out until the list loads again. */
tr.deleted td,
.media-card.deleted {
  opacity: 0.55;
}
tr.deleted .title-link {
  text-decoration: line-through;
}
.deleted-tag {
  margin-inline-start: 0.5rem;
  background: var(--danger-soft);
  color: var(--danger);
}
.live-changes {
  display: flex;
  justify-content: center;
}
.live-changes:empty {
  display: none;
}
.live-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin-block-end: 0.75rem;
  padding: 0.35rem 0.9rem;
  border: 1px solid var(--accent);
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}
.live-pill:hover {
  background: var(--surface);
}
.table-wrap:focus:not(:focus-visible) {
  outline: none;
}
.check {
  width: 2.75rem;
}
.preview {
  width: 4rem;
  padding-top: 0.35rem;
  padding-bottom: 0.35rem;
}
.status-cell {
  white-space: nowrap;
}
.translations {
  white-space: nowrap;
}
.lang {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2rem;
  height: 1.4rem;
  margin-right: 0.25rem;
  padding: 0 0.35rem;
  border-radius: 6px;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.03em;
}
.lang.done {
  background: var(--success-soft);
  color: var(--ok);
}
.lang.todo {
  border: 1px dashed var(--border-strong);
  color: var(--faint);
}
.status-cell .badge + .badge {
  margin-left: 0.35rem;
}
.date {
  width: 12rem;
  white-space: nowrap;
}
.value-cell {
  max-width: 16rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sort {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.sort:hover {
  color: var(--text);
}
.tree {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding-inline-start: calc(var(--depth, 0) * 22px);
}
.tree-toggle {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
button.tree-toggle:hover {
  background: var(--surface-2);
}
.tree-toggle svg {
  transition: transform 0.15s;
}
.tree-toggle[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
.title-link {
  color: var(--text);
  font-weight: 500;
  text-decoration: none;
}
.title-link:hover {
  color: var(--accent-ink);
  text-decoration: underline;
}
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  padding: 2.5rem 1rem;
  color: var(--text-muted);
  text-align: center;
}
.empty p {
  margin: 0;
}
.empty-icon {
  color: var(--faint);
}
.table-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
  padding: 0.6rem 0.9rem;
  color: var(--faint);
  font-size: 0.85rem;
}
.type-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}
.chip-btn {
  min-height: 2.25rem;
  padding: 0 0.85rem;
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
}
.chip-btn.on {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-ink);
}
.select-matching {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.75rem;
  margin: 0;
  padding: 0.55rem 0.9rem;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  font-size: 0.85rem;
}
.link-btn {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
}
.page-link {
  min-width: 2rem;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}
.page-link.current {
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}
.page-gap {
  padding-inline: 0.25rem;
  color: var(--faint);
}
.page-go,
.page-size {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  white-space: nowrap;
}
.page-go {
  margin-left: 0.5rem;
}
.page-go input,
.page-size select {
  height: 2rem;
  padding-block: 0;
  font-size: 0.85rem;
}
.page-go input {
  width: 4.5rem;
}
.page-size select {
  width: auto;
}

/* Selected rows: actions float at the bottom of the screen. */
.bulk {
  position: fixed;
  left: 50%;
  bottom: 1.5rem;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.35rem 0.35rem 0.35rem 1rem;
  border-radius: 12px;
  background: var(--text);
  color: var(--bg);
  box-shadow: var(--shadow);
  transform: translateX(-50%);
}
.bulk-count {
  padding-right: 0.5rem;
  font-size: 0.9rem;
  font-weight: 500;
  white-space: nowrap;
}
.bulk-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.1rem;
  padding: 0 0.7rem;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}
.bulk-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--bg) 16%, transparent);
}
.bulk-btn:disabled {
  opacity: 0.6;
}
.bulk-btn.danger {
  color: color-mix(in srgb, var(--danger) 55%, var(--bg));
}
.bulk-btn.icon {
  width: 2.1rem;
  justify-content: center;
  padding: 0;
}
.bulk-enter-active,
.bulk-leave-active {
  transition:
    opacity 0.15s,
    transform 0.15s;
}
.bulk-enter-from,
.bulk-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}

/* Phones: each row becomes a card. */
@media (max-width: 640px) {
  .list-action {
    display: none;
  }
  .toolbar-actions .list-actions-more,
  .list-actions-more .menu-item.inline {
    display: flex;
  }
  /* Room for a finger. */
  .list-actions-more .menu-item {
    min-height: max(2.75rem, 44px);
  }
  .search {
    flex-basis: 100%;
    max-width: none;
  }
  /* The filters, the views and the rest in one row the width of the screen, scrolled sideways
     (the filter panel opens as a sheet, so nothing is clipped): the rows show sooner. */
  .filter-strip {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    width: 100%;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    /* Room for the focus ring. */
    padding: 3px;
    margin: -3px;
  }
  .filter-strip::-webkit-scrollbar {
    display: none;
  }
  .filter-strip > * {
    flex: none;
  }
  /* Rows are cards on a phone: no row height, and no columns. */
  .table-tools {
    display: none;
  }
  thead {
    display: none;
  }
  tbody tr {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.35rem 0.75rem;
    padding: 0.8rem 0.9rem;
    border-bottom: 1px solid var(--border);
  }
  tbody td {
    padding: 0;
    border: 0;
    background: none !important;
  }
  tbody td.check {
    grid-row: span 3;
    width: auto;
    padding-top: 0.15rem;
  }
  tbody td.preview {
    grid-row: span 3;
  }
  .title-cell {
    font-size: 1rem;
  }
  .value-cell {
    max-width: none;
    font-size: 0.85rem;
  }
  .value-cell::before {
    content: attr(data-label) ": ";
    color: var(--faint);
  }
  .date {
    width: auto;
    font-size: 0.8rem;
  }
  .bulk {
    left: 0.75rem;
    right: 0.75rem;
    bottom: 0.75rem;
    transform: none;
    flex-wrap: wrap;
  }
  .bulk-enter-from,
  .bulk-leave-to {
    transform: translateY(8px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .bulk-enter-active,
  .bulk-leave-active {
    transition: none;
  }
}
</style>
