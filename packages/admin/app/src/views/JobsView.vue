<script setup lang="ts">
import type {
  AdminJob,
  AdminJobs,
  AdminOutboxEntry,
  AdminScheduledJob,
  AdminTask,
  AdminWorkflowRun,
} from '@easy-cms/core'
import {
  CalendarClock,
  ChevronRight,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Pause,
  Play,
  RotateCw,
  TriangleAlert,
} from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import JobScheduleDialog from '../components/JobScheduleDialog.vue'
import PanelSkeleton from '../components/PanelSkeleton.vue'
import { ApiError, api, type Doc } from '../lib/api'
import { titleOf } from '../lib/fields'
import { formatDate, label, locale, t } from '../lib/i18n'
import { useDelayedLoading } from '../lib/loading'
import { session } from '../lib/session'
import { notify } from '../lib/toast'

/**
 * Settings → Jobs: the config's jobs with their last run, the scheduled-publish queue, and the
 * outbox's failed entries.
 */
const data = ref<AdminJobs | null>(null)
/** A skeleton while the page loads (only when it is slow). */
const showSkeleton = useDelayedLoading(() => !data.value)
const running = ref(false)
/** Titles of the documents in the queue, by `collection:id`. */
const titles = ref<Record<string, string>>({})

/** Why the page couldn't load, when there is nothing to show yet. */
const loadError = ref('')
/** When the data shown was loaded. */
const updatedAt = ref<Date | null>(null)
let loading = false
async function load() {
  if (loading) return
  loading = true
  try {
    data.value = await api<AdminJobs>('GET', '/admin/jobs')
    loadError.value = ''
    updatedAt.value = new Date()
    void loadTitles(data.value.scheduled ?? [])
  } catch (e) {
    const message = e instanceof ApiError ? e.message : String(e)
    if (data.value) notify('error', message)
    else loadError.value = message
  } finally {
    loading = false
  }
}
onMounted(load)

// Background work changes on its own: load again every 15 seconds while the page is in view, and
// when it comes back into view, but not while someone is in the middle of something.
const REFRESH = 15_000
const busy = () =>
  running.value ||
  changing.value !== null ||
  retrying.value !== null ||
  editing.value !== null ||
  confirmingPause.value !== null ||
  confirmingCancel.value !== null
function refresh() {
  if (!document.hidden && !busy()) void load()
}
let timer: ReturnType<typeof setInterval> | undefined
const onVisible = () => {
  if (!document.hidden) refresh()
}
onMounted(() => {
  timer = setInterval(refresh, REFRESH)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisible)
})
const updatedText = computed(() =>
  updatedAt.value
    ? t('jobs.updatedAt', {
        at: updatedAt.value.toLocaleTimeString(locale.value === 'th' ? 'th' : 'en', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      })
    : '',
)

const key = (job: AdminScheduledJob) => `${job.collection}:${job.doc}`
async function loadTitles(jobs: AdminScheduledJob[]) {
  await Promise.all(
    jobs
      .filter((job) => job.collection && !(key(job) in titles.value))
      .map(async (job) => {
        const collection = session.schema?.collections.find((c) => c.slug === job.collection)
        try {
          const doc = await api<Doc>('GET', `/${job.collection}/${job.doc}?depth=0&draft=true`)
          titles.value[key(job)] = titleOf(collection, doc)
        } catch {
          titles.value[key(job)] = `#${job.doc}`
        }
      }),
  )
}

async function runNow() {
  running.value = true
  try {
    const result = await api<{
      scheduled: { ran: number; failed: number }
      webhooks: { sent: number; failed: number }
      emails: { sent: number; failed: number }
      jobs: { ran: number; failed: number }
      outbox: { ran: number; failed: number }
      tasks: { ran: number; failed: number }
    }>('POST', '/admin/jobs/run')
    const failed =
      result.scheduled.failed +
      result.jobs.failed +
      result.webhooks.failed +
      result.emails.failed +
      result.outbox.failed +
      result.tasks.failed
    notify(
      failed ? 'error' : 'success',
      t('jobs.ran', {
        jobs: result.jobs.ran + result.tasks.ran,
        scheduled: result.scheduled.ran,
        sent: result.webhooks.sent + result.emails.sent,
        failed,
      }),
    )
    await load()
  } catch (e) {
    notify('error', e instanceof ApiError ? e.message : String(e))
  } finally {
    running.value = false
  }
}

const views = session.schema?.views

/** Nothing ran the jobs for this long (or ever): say so, with how to run them. */
const STALE = 10 * 60_000
const stale = computed(
  () =>
    !!data.value &&
    (!data.value.lastRanAt || Date.now() - Date.parse(data.value.lastRanAt) > STALE),
)
const cronDocs = computed(
  () => `https://easycms.dev${locale.value === 'th' ? '/th' : ''}/docs/drafts#scheduled-publishing`,
)
/** Where each built-in job's own page is, when this user may open it. */
function builtInLink(id: string): string | null {
  if (id === 'scheduled') return '/jobs?tab=scheduled'
  if (id === 'outbox') return '/jobs?tab=outbox'
  if (id === 'tasks') return '/jobs?tab=tasks'
  if (id === 'workflows') return '/jobs?tab=workflows'
  if ((id === 'webhooks' || id === 'emails') && views?.deliveries)
    return `/deliveries?kind=${id === 'webhooks' ? 'webhook' : 'email'}`
  if (id === 'backups' && views?.backups) return '/backups'
  if (id === 'audit' && views?.audit) return '/audit'
  return null
}

// Pausing and schedules (admins of the whole system; `canChange`).
const changing = ref<string | null>(null)
const editing = ref<AdminJob | null>(null)
/** Pausing stops a job until someone resumes it: asked first. */
const confirmingPause = ref<AdminJob | null>(null)
const STATUS_ICON = { ok: CircleCheck, failed: CircleX, running: LoaderCircle }
async function change(job: AdminJob, body: Record<string, unknown>, done: string) {
  changing.value = job.name
  try {
    data.value = await api<AdminJobs>('PATCH', `/admin/jobs/${encodeURIComponent(job.name)}`, body)
    notify('success', done)
    editing.value = null
  } catch (e) {
    notify('error', e instanceof ApiError ? e.message : String(e))
  } finally {
    changing.value = null
  }
}
const togglePause = (job: AdminJob) =>
  change(
    job,
    { paused: !job.paused },
    t(job.paused ? 'jobs.resumed' : 'jobs.pausedDone', { name: job.name }),
  )

// Tabs: Jobs, Scheduled publishing and Outbox, kept in the address (`?tab=scheduled`) so links
// (e.g. from the dashboard) open the right one. With only one of them there are no tabs.
type Tab = 'jobs' | 'scheduled' | 'outbox' | 'tasks' | 'workflows'
const route = useRoute()
const router = useRouter()
const tabs = computed<Tab[]>(() => {
  if (!data.value) return []
  const list: Tab[] = ['jobs']
  if (data.value.scheduled) list.push('scheduled')
  if (data.value.outbox) list.push('outbox')
  if (data.value.tasks) list.push('tasks')
  if (data.value.workflows) list.push('workflows')
  return list
})
const TAB_IDS: readonly Tab[] = ['jobs', 'scheduled', 'outbox', 'tasks', 'workflows']
/** What needs looking at in a tab: failed (or, for workflows, needing attention). */
function problemCount(id: Tab): number {
  const d = data.value
  if (!d) return 0
  if (id === 'jobs') return d.jobs.filter((j) => j.lastStatus === 'failed').length
  if (id === 'scheduled') return d.scheduled?.filter((j) => j.state === 'failed').length ?? 0
  if (id === 'outbox') return d.outbox?.failed ?? 0
  if (id === 'tasks') return d.tasks?.failed ?? 0
  return (d.workflows?.failed ?? 0) + (d.workflows?.attention ?? 0)
}
const tabLabel = (id: Tab) => t(id === 'jobs' ? 'jobs.configJobs' : `jobs.${id}`)
const problems = computed(() =>
  tabs.value.map((id) => ({ id, count: problemCount(id) })).filter((p) => p.count > 0),
)
const tab = computed<Tab>(() => {
  const asked = TAB_IDS.find((id) => id === route.query.tab)
  // Without one in the address: the first tab with something to fix.
  const wanted = asked ?? problems.value[0]?.id ?? 'jobs'
  return tabs.value.includes(wanted) ? wanted : (tabs.value[0] ?? 'jobs')
})
const setTab = (next: Tab) => void router.replace({ query: { ...route.query, tab: next } })
/** On a narrow screen the tabs scroll: keep the one shown in view. */
const tabBar = ref<HTMLElement>()
watch(
  () => [tab.value, tabs.value.length],
  async () => {
    await nextTick()
    tabBar.value
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  },
)
const every = (job: AdminJob) => {
  if (job.at) {
    const days = (job.every ?? 86_400) / 86_400
    return days === 1
      ? t('jobs.dailyAt', { at: job.at })
      : days === 7
        ? t('jobs.weeklyAt', { at: job.at })
        : t('jobs.daysAt', { count: days, at: job.at })
  }
  if (job.every === null) return t('jobs.everyRun')
  const s = job.every
  if (s === 86_400) return t('jobs.everyDay')
  if (s === 3_600) return t('jobs.everyHour')
  if (s === 60) return t('jobs.everyMinute')
  if (s % 86_400 === 0) return t('jobs.everyDays', { count: s / 86_400 })
  if (s % 3_600 === 0) return t('jobs.everyHours', { count: s / 3_600 })
  if (s % 60 === 0) return t('jobs.everyMinutes', { count: s / 60 })
  return t('jobs.everySeconds', { count: s })
}
/**
 * Within a day, `3 minutes ago` or `in 5 hours`, easier to read at a glance; further away, the
 * date and time. The full date is on hover either way.
 */
function ago(iso: string): string {
  const seconds = Math.round((Date.parse(iso) - Date.now()) / 1000)
  if (Math.abs(seconds) >= 86_400) return formatDate(iso)
  const format = new Intl.RelativeTimeFormat(locale.value === 'th' ? 'th' : 'en', {
    numeric: 'auto',
  })
  const abs = Math.abs(seconds)
  if (abs < 60) return format.format(seconds, 'second')
  if (abs < 3_600) return format.format(Math.round(seconds / 60), 'minute')
  return format.format(Math.round(seconds / 3_600), 'hour')
}
const codeSchedule = (job: AdminJob) => every({ ...job, every: job.code.every, at: job.code.at })
const duration = (ms: number | null) =>
  ms === null ? '' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`
const target = (job: AdminScheduledJob) => {
  if (job.global) {
    const g = session.schema?.globals.find((x) => x.slug === job.global)
    return label(g?.label, job.global)
  }
  return titles.value[key(job)] ?? `#${job.doc}`
}
const kindOf = (job: AdminScheduledJob) => {
  if (job.global) return t('jobs.global')
  const c = session.schema?.collections.find((x) => x.slug === job.collection)
  return label(c?.labels?.singular, job.collection ?? '')
}
const link = (job: AdminScheduledJob) =>
  job.global ? `/globals/${job.global}` : `/collections/${job.collection}/${job.doc}`

// The outbox: a failed entry can be put back in line (admins of the whole system).
const retrying = ref<string | null>(null)
async function retryEntry(entry: AdminOutboxEntry) {
  retrying.value = String(entry.id)
  try {
    data.value = await api<AdminJobs>('POST', `/admin/jobs/outbox/${entry.id}`)
    notify('success', t('jobs.outbox.retried'))
  } catch (e) {
    notify('error', e instanceof ApiError ? e.message : String(e))
  } finally {
    retrying.value = null
  }
}
// Cancelling can't be undone (a workflow run stops for good): asked first.
const confirmingCancel = ref<
  { kind: 'task'; task: AdminTask } | { kind: 'run'; run: AdminWorkflowRun } | null
>(null)
const cancelMessage = computed(() => {
  const c = confirmingCancel.value
  if (!c) return ''
  return c.kind === 'task'
    ? t('jobs.confirmCancelTask', { name: c.task.name, id: String(c.task.id) })
    : t('jobs.confirmCancelRun', { name: c.run.name, id: c.run.id })
})
function confirmCancel() {
  const c = confirmingCancel.value
  confirmingCancel.value = null
  if (c?.kind === 'task') void changeTask(c.task, 'cancel')
  else if (c?.kind === 'run') void changeRun(c.run, 'cancel')
}
/** Every failed task (or workflow run) back in line at once. */
async function retryAll(kind: 'tasks' | 'workflows') {
  retrying.value = `all:${kind}`
  try {
    const result = await api<AdminJobs & { retried: number }>(
      'POST',
      `/admin/jobs/${kind}/retry-failed`,
    )
    data.value = result
    notify('success', t('jobs.retriedAll', { count: result.retried }))
  } catch (e) {
    notify('error', e instanceof ApiError ? e.message : String(e))
  } finally {
    retrying.value = null
  }
}
/** Failed tasks with the same name and error, counted: one line instead of many. */
const taskErrors = computed(() => {
  const groups = new Map<string, { name: string; error: string; count: number }>()
  for (const task of data.value?.tasks?.entries ?? []) {
    if (task.status !== 'failed' || !task.error) continue
    const key = `${task.name}\u0000${task.error}`
    const group = groups.get(key) ?? { name: task.name, error: task.error, count: 0 }
    group.count++
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => b.count - a.count)
})
const sameErrors = (task: AdminTask) =>
  taskErrors.value.find((g) => g.name === task.name && g.error === task.error)?.count ?? 0
/** Tasks whose payload is shown. */
const openTasks = ref(new Set<string>())
function toggleTask(task: AdminTask) {
  const next = new Set(openTasks.value)
  const key = String(task.id)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  openTasks.value = next
}
const json = (value: unknown) => JSON.stringify(value ?? null, null, 2)
// Tasks (ADR-0077): a failed or cancelled one back in line, a waiting one cancelled.
async function changeTask(task: AdminTask, action: 'retry' | 'cancel') {
  retrying.value = `task:${task.id}`
  try {
    data.value = await api<AdminJobs>('POST', `/admin/jobs/tasks/${task.id}/${action}`)
    notify('success', t(action === 'retry' ? 'jobs.tasks.retried' : 'jobs.tasks.cancelled'))
  } catch (e) {
    notify('error', e instanceof ApiError ? e.message : String(e))
  } finally {
    retrying.value = null
  }
}
// Workflows (ADR-0077): a failed run (or one that needs attention) again, an unfinished one stopped.
async function changeRun(run: AdminWorkflowRun, action: 'retry' | 'cancel') {
  retrying.value = `workflow:${run.id}`
  try {
    data.value = await api<AdminJobs>(
      'POST',
      `/admin/jobs/workflows/${encodeURIComponent(run.id)}/${action}`,
    )
    notify('success', t(action === 'retry' ? 'jobs.workflows.retried' : 'jobs.workflows.cancelled'))
  } catch (e) {
    notify('error', e instanceof ApiError ? e.message : String(e))
  } finally {
    retrying.value = null
  }
}
const runFinished = (run: AdminWorkflowRun) =>
  run.status === 'completed' || run.status === 'failed' || run.status === 'cancelled'
// A failed scheduled publish: back in the queue, run now (admins of the whole system).
async function retryJob(job: AdminScheduledJob) {
  retrying.value = `scheduled:${job.id}`
  try {
    data.value = await api<AdminJobs>('POST', `/admin/jobs/scheduled/${job.id}`)
    notify('success', t('jobs.scheduled.retried'))
  } catch (e) {
    notify('error', e instanceof ApiError ? e.message : String(e))
  } finally {
    retrying.value = null
  }
}
const outboxTarget = (entry: AdminOutboxEntry) => {
  if (entry.global) {
    const g = session.schema?.globals.find((x) => x.slug === entry.global)
    return label(g?.label, entry.global)
  }
  const c = session.schema?.collections.find((x) => x.slug === entry.collection)
  return `${label(c?.labels?.singular, entry.collection ?? '')} #${entry.doc}`
}
const outboxLink = (entry: AdminOutboxEntry) =>
  entry.event === 'delete'
    ? null
    : entry.global
      ? `/globals/${entry.global}`
      : `/collections/${entry.collection}/${entry.doc}`
const docs = computed(() => `https://easycms.dev${locale.value === 'th' ? '/th' : ''}/docs/jobs`)
</script>

<template>
  <p v-if="!session.schema?.views.jobs" class="notice">{{ t('common.notFound') }}</p>
  <template v-else>
    <nav class="crumbs" :aria-label="t('list.breadcrumb')">
      <span>{{ t('nav.globals') }}</span>
      <ChevronRight :size="14" aria-hidden="true" />
      <span class="current">{{ t('jobs.title') }}</span>
    </nav>
    <header class="page-header">
      <div>
        <h1>{{ t('jobs.title') }}</h1>
        <p class="muted">
          {{ t('jobs.lead') }}
          <a :href="docs" target="_blank" rel="noopener">{{ t('jobs.howItWorks') }}</a>
        </p>
      </div>
      <div class="header-actions">
        <span v-if="updatedText" class="muted updated" aria-live="off">{{ updatedText }}</span>
        <button type="button" class="btn btn-ghost" :disabled="!data" @click="load">
          <RotateCw :size="16" aria-hidden="true" />
          {{ t('jobs.refresh') }}
        </button>
        <button type="button" class="btn" :disabled="running || !data" @click="runNow">
          <span v-if="running" class="spinner" aria-hidden="true" />
          <Play v-else :size="16" aria-hidden="true" />
          {{ running ? t('jobs.running') : t('jobs.runNow') }}
        </button>
      </div>
    </header>

    <div v-if="!data && loadError" class="card load-error" role="alert">
      <p>
        <TriangleAlert :size="16" aria-hidden="true" />
        {{ t('jobs.loadFailed') }} <code>{{ loadError }}</code>
      </p>
      <button type="button" class="btn btn-sm" @click="load">{{ t('jobs.outbox.retry') }}</button>
    </div>
    <PanelSkeleton v-else-if="showSkeleton" />
    <template v-else-if="data">
      <p v-if="stale" class="notice notice-warning heartbeat" role="note">
        <TriangleAlert :size="16" aria-hidden="true" />
        <span>
          {{ data.lastRanAt ? t('jobs.staleSince', { ago: ago(data.lastRanAt) }) : t('jobs.neverRan') }}
          {{ t('jobs.staleHelp') }}
          <a :href="cronDocs" target="_blank" rel="noopener">{{ t('jobs.howToRun') }}</a>
        </span>
      </p>
      <p v-else-if="data.lastRanAt" class="heartbeat muted">
        <CircleCheck :size="15" aria-hidden="true" class="ok-icon" />
        <span>
          {{ t('jobs.lastRan') }}
          <time :datetime="data.lastRanAt" :title="formatDate(data.lastRanAt)">{{ ago(data.lastRanAt) }}</time>
        </span>
      </p>
      <div v-if="problems.length" class="attention" role="status">
        <TriangleAlert :size="16" aria-hidden="true" />
        <strong>{{ t('jobs.attention') }}</strong>
        <button
          v-for="p in problems"
          :key="p.id"
          type="button"
          class="attention-item"
          @click="setTab(p.id)"
        >
          {{ tabLabel(p.id) }}: {{ t('jobs.failedCount', { count: p.count }) }}
        </button>
      </div>
      <div v-if="tabs.length > 1" ref="tabBar" class="segmented tabs" role="group" :aria-label="t('jobs.title')">
        <button
          v-for="id in tabs"
          :key="id"
          type="button"
          :aria-pressed="tab === id"
          @click="setTab(id)"
        >
          {{ tabLabel(id) }}
          <span v-if="problemCount(id)" class="failed-count">{{ t('jobs.failedCount', { count: problemCount(id) }) }}</span>
        </button>
      </div>

      <section v-if="tab === 'jobs'" aria-labelledby="jobs-heading">
        <h2 id="jobs-heading" class="visually-hidden">{{ t('jobs.configJobs') }}</h2>
        <div v-if="data.jobs.length === 0" class="card empty-jobs">
          <p>{{ t('jobs.noJobsLead') }}</p>
          <pre><code>jobs: [
  { name: 'sitemap:refresh', at: '02:00', run: ({ cms }) => refresh(cms) },
]</code></pre>
          <a :href="docs" target="_blank" rel="noopener">{{ t('jobs.howToAdd') }} →</a>
        </div>
        <ul v-else class="jobs">
          <li
            v-for="job in data.jobs"
            :key="job.name"
            :class="['card', 'job', { failed: job.lastStatus === 'failed', paused: job.paused }]"
          >
            <div class="job-head">
              <div class="job-title">
                <code class="job-name">{{ job.name }}</code>
                <span v-if="job.paused" class="pill paused">
                  <Pause :size="12" aria-hidden="true" />
                  {{ t('jobs.pausedTag') }}
                </span>
                <span v-if="job.lastStatus" :class="['pill', job.lastStatus]">
                  <component :is="STATUS_ICON[job.lastStatus]" :size="12" aria-hidden="true" />
                  {{ t(`jobs.status.${job.lastStatus}`) }}
                </span>
              </div>
              <div v-if="data.canChange" class="job-actions">
                <button
                  v-if="job.adminSchedule"
                  type="button"
                  class="btn btn-sm"
                  :disabled="changing !== null"
                  @click="editing = job"
                >
                  <CalendarClock :size="15" aria-hidden="true" />
                  {{ t('jobs.editSchedule') }}
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  :disabled="changing !== null"
                  @click="job.paused ? togglePause(job) : (confirmingPause = job)"
                >
                  <component :is="job.paused ? Play : Pause" :size="15" aria-hidden="true" />
                  {{ t(job.paused ? 'jobs.resume' : 'jobs.pause') }}
                </button>
              </div>
            </div>
            <dl class="job-meta">
              <div>
                <dt>{{ t('jobs.every') }}</dt>
                <dd>
                  {{ every(job) }}
                  <span
                    v-if="job.changed"
                    class="tag"
                    :title="t('jobs.changedBy', { by: job.changed.by ?? '—', at: job.changed.at ? formatDate(job.changed.at) : '' })"
                  >{{ t('jobs.setByAdmin') }}</span>
                  <span v-if="job.changed" class="muted small">
                    {{ t('jobs.inConfig', { schedule: codeSchedule(job) }) }}
                  </span>
                </dd>
              </div>
              <div>
                <dt>{{ t('jobs.lastRun') }}</dt>
                <dd>
                  <time v-if="job.lastRunAt" :datetime="job.lastRunAt" :title="formatDate(job.lastRunAt)">{{ ago(job.lastRunAt) }}</time>
                  <template v-else>{{ t('jobs.never') }}</template>
                  <span v-if="job.lastDurationMs !== null && job.lastStatus !== 'running'" class="muted">
                    · {{ duration(job.lastDurationMs) }}
                  </span>
                </dd>
              </div>
              <div>
                <dt>{{ t('jobs.next') }}</dt>
                <dd>
                  <template v-if="job.paused">
                    {{ t('jobs.pausedBy', { by: job.paused.by ?? '—', at: formatDate(job.paused.at) }) }}
                  </template>
                  <time v-else-if="job.nextAt" :datetime="job.nextAt" :title="formatDate(job.nextAt)">{{ ago(job.nextAt) }}</time>
                  <template v-else>{{ t('jobs.nextRun') }}</template>
                </dd>
              </div>
            </dl>
            <p v-if="job.lastError" class="job-error" role="note">
              <TriangleAlert :size="15" aria-hidden="true" />
              <code>{{ job.lastError }}</code>
            </p>
          </li>
        </ul>
        <p v-if="data.jobs.some((j) => j.at)" class="zone muted">
          {{ data.timeZone ? t('jobs.inZone', { zone: data.timeZone }) : t('jobs.serverZone') }}
        </p>

        <section v-if="data.builtIn.length" class="card built-in" aria-labelledby="built-in-heading">
          <h3 id="built-in-heading">{{ t('jobs.builtIn') }}</h3>
          <p class="muted small-lead">{{ t('jobs.builtInLead') }}</p>
          <ul>
            <li v-for="id in data.builtIn" :key="id">
              <span class="built-in-name">{{ t(`jobs.builtIn.${id}`) }}</span>
              <span class="muted">{{ t(`jobs.builtIn.${id}.detail`) }}</span>
              <RouterLink v-if="builtInLink(id)" :to="builtInLink(id) as string" class="built-in-link">
                {{ t('jobs.open') }} →
              </RouterLink>
            </li>
          </ul>
        </section>
      </section>

      <ConfirmDialog
        :open="confirmingPause !== null"
        :message="t('jobs.confirmPause', { name: confirmingPause?.name ?? '' })"
        :confirm-label="t('jobs.pauseConfirm')"
        @confirm="confirmingPause && togglePause(confirmingPause); confirmingPause = null"
        @cancel="confirmingPause = null"
      />

      <JobScheduleDialog
        :job="editing"
        :time-zone="data.timeZone"
        :busy="changing !== null"
        @save="(schedule) => editing && change(editing, schedule, t('jobs.scheduleSaved', { name: editing.name }))"
        @reset="editing && change(editing, { every: null, at: null }, t('jobs.scheduleReset', { name: editing.name }))"
        @cancel="editing = null"
      />

      <section v-if="tab === 'scheduled' && data.scheduled" class="card panel" aria-labelledby="scheduled-heading">
        <h2 id="scheduled-heading">{{ t('jobs.scheduled') }}</h2>
        <p v-if="data.scheduled.length === 0" class="empty muted">{{ t('jobs.noScheduled') }}</p>
        <div v-else class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t('jobs.when') }}</th>
                <th>{{ t('jobs.action') }}</th>
                <th>{{ t('jobs.document') }}</th>
                <th>{{ t('jobs.state') }}</th>
                <th><span class="visually-hidden">{{ t('jobs.outbox.retry') }}</span></th>
              </tr>
            </thead>
            <tbody>
              <template v-for="job in data.scheduled" :key="String(job.id)">
                <tr>
                  <td :data-label="t('jobs.when')">{{ formatDate(job.runAt) }}</td>
                  <td :data-label="t('jobs.action')">{{ t(job.action === 'publish' ? 'jobs.publish' : 'jobs.unpublish') }}</td>
                  <td :data-label="t('jobs.document')">
                    <RouterLink :to="link(job)">{{ target(job) }}</RouterLink>
                    <span class="muted kind">{{ kindOf(job) }}</span>
                  </td>
                  <td :data-label="t('jobs.state')"><span :class="['status', job.state]">{{ t(`jobs.state.${job.state}`) }}</span></td>
                  <td>
                    <button
                      v-if="job.state === 'failed' && data.canChange"
                      type="button"
                      class="btn btn-sm"
                      :disabled="retrying !== null"
                      @click="retryJob(job)"
                    >
                      {{ t('jobs.outbox.retry') }}
                    </button>
                  </td>
                </tr>
                <tr v-if="job.error" class="error-row">
                  <td colspan="5"><code>{{ job.error }}</code></td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="tab === 'outbox' && data.outbox" class="card panel" aria-labelledby="outbox-heading">
        <h2 id="outbox-heading">{{ t('jobs.outbox') }}</h2>
        <p class="muted small-lead panel-lead">
          {{ t('jobs.outbox.lead', { waiting: data.outbox.waiting, failed: data.outbox.failed }) }}
        </p>
        <p v-if="data.outbox.entries.length === 0" class="empty muted">{{ t('jobs.outbox.none') }}</p>
        <div v-else class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t('jobs.outbox.event') }}</th>
                <th>{{ t('jobs.document') }}</th>
                <th>{{ t('jobs.outbox.attempts') }}</th>
                <th>{{ t('jobs.state') }}</th>
                <th><span class="visually-hidden">{{ t('jobs.outbox.retry') }}</span></th>
              </tr>
            </thead>
            <tbody>
              <template v-for="entry in data.outbox.entries" :key="String(entry.id)">
                <tr>
                  <td :data-label="t('jobs.outbox.event')">{{ t(`jobs.outbox.event.${entry.event}`) }}</td>
                  <td :data-label="t('jobs.document')">
                    <RouterLink v-if="outboxLink(entry)" :to="outboxLink(entry) as string">{{ outboxTarget(entry) }}</RouterLink>
                    <span v-else>{{ outboxTarget(entry) }}</span>
                  </td>
                  <td :data-label="t('jobs.outbox.attempts')">{{ entry.attempts }}</td>
                  <td :data-label="t('jobs.state')">
                    <span :class="['status', entry.state]">{{ t(`jobs.state.${entry.state}`) }}</span>
                    <span v-if="entry.state === 'pending'" class="muted kind">
                      {{ t('jobs.outbox.next', { at: ago(entry.nextAttemptAt) }) }}
                    </span>
                  </td>
                  <td>
                    <button
                      v-if="entry.state === 'failed' && data.canChange"
                      type="button"
                      class="btn btn-sm"
                      :disabled="retrying !== null"
                      @click="retryEntry(entry)"
                    >
                      {{ t('jobs.outbox.retry') }}
                    </button>
                  </td>
                </tr>
                <tr v-if="entry.error" class="error-row">
                  <td colspan="5"><code>{{ entry.error }}</code></td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="tab === 'tasks' && data.tasks" class="card panel" aria-labelledby="tasks-heading">
        <h2 id="tasks-heading">{{ t('jobs.tasks') }}</h2>
        <p class="muted small-lead panel-lead">
          {{ t('jobs.tasks.lead', { waiting: data.tasks.waiting, running: data.tasks.running, failed: data.tasks.failed }) }}
        </p>
        <div v-if="taskErrors.length" class="error-groups">
          <ul>
            <li v-for="group in taskErrors" :key="`${group.name}:${group.error}`">
              <strong>{{ group.count }}×</strong>
              <code>{{ group.name }}</code>
              <code class="group-error">{{ group.error }}</code>
            </li>
          </ul>
          <button
            v-if="data.canChange && data.tasks.failed"
            type="button"
            class="btn btn-sm"
            :disabled="retrying !== null"
            @click="retryAll('tasks')"
          >
            <RotateCw :size="15" aria-hidden="true" />
            {{ t('jobs.retryAllFailed', { count: data.tasks.failed }) }}
          </button>
        </div>
        <p v-if="data.tasks.entries.length === 0" class="empty muted">{{ t('jobs.tasks.none') }}</p>
        <div v-else class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t('jobs.tasks.name') }}</th>
                <th>{{ t('jobs.tasks.added') }}</th>
                <th>{{ t('jobs.outbox.attempts') }}</th>
                <th>{{ t('jobs.state') }}</th>
                <th><span class="visually-hidden">{{ t('jobs.outbox.retry') }}</span></th>
              </tr>
            </thead>
            <tbody>
              <template v-for="task in data.tasks.entries" :key="String(task.id)">
                <tr :data-task="task.id">
                  <td :data-label="t('jobs.tasks.name')"><code>{{ task.name }}</code> <span class="muted">#{{ task.id }}</span></td>
                  <td :data-label="t('jobs.tasks.added')">{{ ago(task.createdAt) }}</td>
                  <td :data-label="t('jobs.outbox.attempts')">{{ task.attempts }}</td>
                  <td :data-label="t('jobs.state')">
                    <span :class="['status', task.status]">{{ t(`jobs.tasks.status.${task.status}`) }}</span>
                    <span v-if="task.status === 'pending'" class="muted kind">
                      {{ t(task.attempts ? 'jobs.outbox.next' : 'jobs.tasks.at', { at: ago(task.runAt) }) }}
                    </span>
                  </td>
                  <td class="task-actions">
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      :aria-expanded="openTasks.has(String(task.id))"
                      @click="toggleTask(task)"
                    >
                      {{ t('jobs.details') }}
                    </button>
                    <template v-if="data.canChange">
                      <button
                        v-if="task.status === 'failed' || task.status === 'cancelled'"
                        type="button"
                        class="btn btn-sm"
                        :disabled="retrying !== null"
                        @click="changeTask(task, 'retry')"
                      >
                        {{ t('jobs.outbox.retry') }}
                      </button>
                      <button
                        v-if="task.status === 'pending' || task.status === 'failed'"
                        type="button"
                        class="btn btn-sm btn-ghost"
                        :disabled="retrying !== null"
                        @click="confirmingCancel = { kind: 'task', task }"
                      >
                        {{ t('common.cancel') }}
                      </button>
                    </template>
                  </td>
                </tr>
                <tr v-if="task.error" class="error-row">
                  <td colspan="5">
                    <span v-if="task.status === 'failed' && sameErrors(task) > 1" class="muted">{{ t('jobs.sameError', { count: sameErrors(task) }) }}</span>
                    <code v-else>{{ task.error }}</code>
                  </td>
                </tr>
                <tr v-if="openTasks.has(String(task.id))" class="detail-row">
                  <td colspan="5">
                    <span class="detail-label">{{ t('jobs.payload') }}</span>
                    <pre>{{ json(task.payload) }}</pre>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="tab === 'workflows' && data.workflows" class="card panel" aria-labelledby="workflows-heading">
        <h2 id="workflows-heading">{{ t('jobs.workflows') }}</h2>
        <p class="muted small-lead panel-lead">
          {{ t('jobs.workflows.lead', { active: data.workflows.active, failed: data.workflows.failed, attention: data.workflows.attention }) }}
        </p>
        <div v-if="data.canChange && data.workflows.failed + data.workflows.attention" class="error-groups">
          <button
            type="button"
            class="btn btn-sm"
            :disabled="retrying !== null"
            @click="retryAll('workflows')"
          >
            <RotateCw :size="15" aria-hidden="true" />
            {{ t('jobs.retryAllFailed', { count: data.workflows.failed + data.workflows.attention }) }}
          </button>
        </div>
        <p v-if="data.workflows.runs.length === 0" class="empty muted">{{ t('jobs.workflows.none') }}</p>
        <ul v-else class="runs">
          <li v-for="run in data.workflows.runs" :key="run.id" class="run" :data-run="run.id">
            <details :open="run.status === 'failed' || run.status === 'needs_attention'">
              <summary>
                <span class="run-name"><code>{{ run.name }}</code> <span class="muted">v{{ run.version }} · {{ run.id }}</span></span>
                <span :class="['status', run.status === 'completed' ? 'done' : run.status === 'needs_attention' ? 'failed' : run.status]">{{ t(`jobs.workflows.status.${run.status}`) }}</span>
                <span v-if="run.status === 'waiting' && run.waitingFor" class="muted kind">{{ t('jobs.workflows.waitingFor', { event: run.waitingFor }) }}</span>
                <span v-else-if="run.wakeAt && (run.status === 'sleeping' || run.status === 'pending')" class="muted kind">{{ t('jobs.tasks.at', { at: ago(run.wakeAt) }) }}</span>
                <span class="muted kind">{{ ago(run.createdAt) }}</span>
                <code v-if="run.error" class="summary-error">{{ run.error }}</code>
              </summary>
              <ol class="steps">
                <li v-for="(step, i) in run.steps" :key="i" :class="['step', step.status]">
                  <span class="step-name">{{ step.name }}</span>
                  <span class="muted">{{ t(`jobs.workflows.kind.${step.kind}`) }}</span>
                  <span :class="['status', step.status === 'retrying' ? 'pending' : step.status === 'waiting' ? 'running' : step.status]">{{ t(`jobs.workflows.step.${step.status}`) }}</span>
                  <span v-if="step.attempts > 1" class="muted">{{ t('jobs.workflows.attempts', { count: step.attempts }) }}</span>
                  <code v-if="step.error" class="step-error">{{ step.error }}</code>
                </li>
              </ol>
              <div class="run-data">
                <div>
                  <span class="detail-label">{{ t('jobs.input') }}</span>
                  <pre>{{ json(run.input) }}</pre>
                </div>
                <div v-if="run.status === 'completed'">
                  <span class="detail-label">{{ t('jobs.output') }}</span>
                  <pre>{{ json(run.output) }}</pre>
                </div>
              </div>
              <div v-if="data.canChange" class="task-actions">
                <button
                  v-if="run.status === 'failed' || run.status === 'needs_attention'"
                  type="button"
                  class="btn btn-sm"
                  :disabled="retrying !== null"
                  @click="changeRun(run, 'retry')"
                >
                  {{ t('jobs.outbox.retry') }}
                </button>
                <button
                  v-if="!runFinished(run)"
                  type="button"
                  class="btn btn-sm btn-ghost"
                  :disabled="retrying !== null"
                  @click="confirmingCancel = { kind: 'run', run }"
                >
                  {{ t('common.cancel') }}
                </button>
              </div>
            </details>
          </li>
        </ul>
      </section>

      <ConfirmDialog
        :open="confirmingCancel !== null"
        :message="cancelMessage"
        :confirm-label="t('jobs.cancelConfirm')"
        @confirm="confirmCancel"
        @cancel="confirmingCancel = null"
      />
    </template>
  </template>
</template>

<style scoped>
.runs {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.run details {
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--radius, 8px);
}
.run summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
  cursor: pointer;
}
.run-name {
  flex: 1 1 14rem;
}
.steps {
  display: grid;
  gap: 0.3rem;
  margin: 0.6rem 0;
  padding-left: 1.4rem;
  font-size: 0.85rem;
}
.step {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.step-name {
  font-weight: 500;
}
.step-error {
  flex-basis: 100%;
  color: var(--danger);
  font-size: 0.78rem;
}
.task-actions {
  display: flex;
  gap: 0.35rem;
  justify-content: flex-end;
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
.page-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1.25rem;
}
.page-header p {
  margin: 0.3rem 0 0;
}
.segmented {
  display: inline-flex;
  max-width: 100%;
  margin-bottom: 1rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
}
.segmented button {
  flex: 0 0 auto;
  white-space: nowrap;
}
.header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.updated {
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}
.attention {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem 0.6rem;
  margin-bottom: 0.9rem;
  padding: 0.6rem 0.8rem;
  border: 1px solid var(--danger);
  border-radius: var(--radius-sm);
  background: var(--danger-soft, transparent);
  color: var(--danger);
  font-size: 0.875rem;
}
.attention-item {
  min-height: 1.75rem;
  padding: 0.15rem 0.55rem;
  border: 1px solid currentColor;
  border-radius: 999px;
  background: var(--surface);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.attention-item:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
.load-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.9rem 1.1rem;
}
.load-error p {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
}
.error-groups {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.6rem;
  margin: 0 1rem 0.75rem;
}
.error-groups ul {
  display: grid;
  gap: 0.3rem;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 0.85rem;
}
.error-groups li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.4rem;
}
.group-error,
.summary-error {
  color: var(--danger);
  overflow-wrap: anywhere;
}
.summary-error {
  flex-basis: 100%;
  font-size: 0.8rem;
}
.detail-row td {
  background: var(--surface-2);
}
.detail-label {
  display: block;
  margin-bottom: 0.25rem;
  color: var(--text-muted);
  font-size: 0.75rem;
  font-weight: 600;
}
.detail-row pre,
.run-data pre {
  margin: 0;
  max-height: 14rem;
  overflow: auto;
  font-size: 0.78rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.run-data {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: 0.75rem;
  margin: 0.5rem 0 0.75rem;
}
/* Narrow screens: each row a card, its cells labelled, nothing to scroll sideways. */
@media (max-width: 40rem) {
  .panel table,
  .panel thead,
  .panel tbody,
  .panel tr,
  .panel td {
    display: block;
  }
  .panel thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .panel tbody tr:not(.error-row):not(.detail-row) {
    padding-top: 0.5rem;
    border-top: 1px solid var(--border);
  }
  .panel td[data-label] {
    display: flex;
    gap: 0.75rem;
    padding: 0.25rem 1rem;
    border: 0;
  }
  .panel td[data-label]::before {
    content: attr(data-label);
    flex: 0 0 6.5rem;
    color: var(--text-muted);
    font-size: 0.8rem;
  }
  .panel .task-actions {
    justify-content: flex-start;
    padding: 0.4rem 1rem 0.6rem;
    border: 0;
  }
}
.segmented button {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 2.1rem;
  padding: 0 0.8rem;
  border: 0;
  background: var(--surface);
  color: var(--text-muted);
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
}
.segmented button + button {
  border-left: 1px solid var(--border-strong);
}
.segmented button[aria-pressed='true'] {
  background: var(--surface-2);
  color: var(--text);
  font-weight: 600;
}
.segmented button:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
.count {
  color: var(--faint);
  font-weight: 500;
}
.failed-count {
  color: var(--danger);
  font-weight: 500;
}
.count,
.failed-count {
  white-space: nowrap;
}
.segmented button {
  text-align: left;
}
.jobs {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.job {
  padding: 0.9rem 1.1rem;
  min-width: 0;
  border-left: 3px solid transparent;
}
.job.failed {
  border-left-color: var(--danger);
}
.job.paused {
  border-left-color: var(--warning-text);
}
.job-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}
.job-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}
.job-name {
  font-size: 0.95rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.job-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.1rem 0.55rem;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-muted);
  font-size: 0.78rem;
  font-weight: 500;
}
.pill.ok {
  background: var(--success-soft);
  color: var(--ok);
}
.pill.failed {
  background: var(--danger-soft);
  color: var(--danger);
}
.pill.running {
  background: var(--info-soft);
  color: var(--info);
}
.pill.paused {
  background: var(--warning-soft);
  color: var(--warning-text);
}
.job-meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: 0.6rem 1.5rem;
  margin: 0.75rem 0 0;
}
.job-meta dt {
  color: var(--faint);
  font-size: 0.78rem;
}
.job-meta dd {
  margin: 0.15rem 0 0;
  font-size: 0.9rem;
}
.small {
  display: block;
  font-size: 0.8rem;
}
.job-error {
  display: flex;
  align-items: flex-start;
  gap: 0.45rem;
  margin: 0.75rem 0 0;
  padding: 0.55rem 0.75rem;
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  color: var(--danger);
}
.job-error code {
  font-size: 0.8rem;
  overflow-wrap: anywhere;
}
.job-error svg {
  flex-shrink: 0;
  margin-top: 0.1rem;
}
.heartbeat {
  display: flex;
  align-items: flex-start;
  gap: 0.45rem;
  margin: 0 0 1rem;
  font-size: 0.875rem;
}
.heartbeat svg {
  flex-shrink: 0;
  margin-top: 0.15rem;
}
.ok-icon {
  color: var(--ok);
}
.empty-jobs {
  padding: 1rem 1.1rem;
  font-size: 0.9rem;
}
.empty-jobs p {
  margin: 0 0 0.6rem;
  color: var(--text-muted);
}
.empty-jobs pre {
  margin: 0 0 0.6rem;
  padding: 0.6rem 0.75rem;
  overflow-x: auto;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  font-family: var(--mono);
  font-size: 0.8rem;
}
.built-in {
  margin-top: 1rem;
  padding: 0.9rem 1.1rem 0.4rem;
}
.built-in h3 {
  margin: 0;
  font-size: 0.95rem;
}
.small-lead {
  margin: 0.2rem 0 0.5rem;
  font-size: 0.85rem;
}
.built-in ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.built-in li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.25rem 0.75rem;
  padding: 0.55rem 0;
  border-top: 1px solid var(--border);
  font-size: 0.875rem;
}
.built-in-name {
  font-weight: 500;
}
.built-in-link {
  margin-left: auto;
}
.zone {
  margin: 0.6rem 0 0;
  font-size: 0.8rem;
}
.panel {
  margin-bottom: 1rem;
  padding: 1rem 0 0.25rem;
  overflow: hidden;
}
.panel h2 {
  margin: 0 1.1rem 0.75rem;
  font-size: 0.95rem;
  font-weight: 600;
}
.panel-lead {
  margin: -0.4rem 1.1rem 0.85rem;
}
.empty {
  margin: 0;
  padding: 0 1.1rem 1rem;
  font-size: 0.9rem;
}
.table-scroll {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}
th,
td {
  padding: 0.6rem 0.9rem;
  text-align: left;
  white-space: nowrap;
}
th {
  border-top: 1px solid var(--border);
  color: var(--faint);
  font-size: 0.8rem;
  font-weight: 500;
}
td {
  border-top: 1px solid var(--border);
  white-space: normal;
}
td code,
td .status,
td .when {
  white-space: nowrap;
}
.error-row td {
  border-top: 0;
  padding-top: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}
.error-row code {
  color: var(--danger);
  font-size: 0.8rem;
}
.status {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-weight: 500;
}
.status::before {
  content: '';
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--faint);
}
.status.ok::before,
.status.done::before {
  background: var(--ok);
}
.status.failed {
  color: var(--danger);
}
.status.failed::before {
  background: var(--danger);
}
.status.running::before,
.status.pending::before {
  background: var(--info);
}
.tag {
  display: inline-block;
  margin-left: 0.4rem;
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  background: var(--info-soft);
  color: var(--info);
  font-size: 0.75rem;
  font-weight: 500;
}
.tag.paused {
  margin-left: 0;
  background: var(--warning-soft);
  color: var(--warning-text);
}
td.actions {
  width: 1%;
  text-align: right;
}
td.actions .btn + .btn {
  margin-left: 0.25rem;
}
td.last .when {
  display: block;
  margin-top: 0.15rem;
  font-size: 0.8rem;
}
.duration,
.kind {
  margin-left: 0.5rem;
  font-size: 0.8rem;
}
.more {
  display: flex;
  flex-wrap: wrap;
  gap: 1.25rem;
  margin: 0.5rem 0 0;
  font-size: 0.9rem;
}
</style>
