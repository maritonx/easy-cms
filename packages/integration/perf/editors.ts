// Editors at work, against a running server: `node perf/editors.ts <results.json>`, with
// BASE_URL (default http://127.0.0.1:4000), PERF_PASSWORD, PERF_USERS (200), PERF_SECONDS (300)
// and PERF_DOCS. The editors sign in, then each sends a request, waits 1 to 3 seconds, and again:
// 90% reads, 10% saves. Latencies are per kind of request, after a 30-second warm-up.
//
// Lists by page number are what a site and the admin send. The site (no sign-in) pages up to
// the config's `maxPage` (100); an editor may jump to any page with "go to", now and then. Up to
// #583 every editor jumped to a random page out of 80,000 in 30% of requests, which held most
// connections; one page deep in the list on its own is still measured by load.ts.
import { writeFileSync } from 'node:fs'
import { TAGS } from './schema.ts'

const BASE = `${process.env.BASE_URL ?? 'http://127.0.0.1:4000'}/api/cms`
const USERS = Number(process.env.PERF_USERS ?? 200)
const SECONDS = Number(process.env.PERF_SECONDS ?? 300)
const WARMUP = Number(process.env.PERF_WARMUP ?? 30)
const DOCS = Number(process.env.PERF_DOCS ?? 1_000_000)
const PASSWORD = process.env.PERF_PASSWORD
const out = process.argv[2]
if (!PASSWORD || !out) throw new Error('Set PERF_PASSWORD and pass the results file')

interface Session {
  headers: Record<string, string>
}

async function signIn(): Promise<Session> {
  const response = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'editor@perf.test', password: PASSWORD }),
  })
  if (!response.ok) throw new Error(`sign-in: ${response.status} ${await response.text()}`)
  // `__Host-` over HTTPS or in production.
  const cookie = response.headers
    .getSetCookie()
    .find((c) => /^(__Host-)?ecms-session=/.test(c))
    ?.split(';')[0] as string
  const { csrfToken } = (await response.json()) as { csrfToken: string }
  return { headers: { cookie, 'x-csrf-token': csrfToken, origin: new URL(BASE).origin } }
}

const rand = (n: number) => Math.floor(Math.random() * n)
const first = await signIn()
const newest = (await (await fetch(`${BASE}/posts?sort=-id&limit=1&draft=true`, first)).json()) as {
  docs: { id: number }[]
}
const maxId = newest.docs[0]?.id ?? DOCS
const pages = Math.floor((DOCS * 0.8) / 10)
/** `maxPage` in perf/easy-cms.config.ts: deeper pages by number are refused to the site. */
const MAX_PAGE = 100

type Kind = { name: string; write: boolean; weight: number; run: (s: Session) => Promise<Response> }
const get = (s: Session, path: string) => fetch(`${BASE}${path}`, { headers: s.headers })
/** As a site would read: not signed in, so published posts only and `maxPage` applies. */
const anonymous = (path: string) => fetch(`${BASE}${path}`)
const patch = (s: Session, path: string, body: unknown) =>
  fetch(`${BASE}${path}`, {
    method: 'PATCH',
    headers: { ...s.headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const KINDS: Kind[] = [
  {
    name: 'list a page (site)',
    write: false,
    weight: 28,
    run: () => anonymous(`/posts?limit=10&page=${1 + rand(MAX_PAGE)}&locale=en`),
  },
  {
    name: 'go to a page (admin)',
    write: false,
    weight: 2,
    run: (s) => get(s, `/posts?limit=10&page=${1 + rand(pages)}&locale=en`),
  },
  {
    name: 'open by id',
    write: false,
    weight: 25,
    run: (s) => get(s, `/posts/${1 + rand(maxId)}?depth=1&draft=true`),
  },
  {
    name: 'find by slug',
    write: false,
    weight: 15,
    run: (s) => get(s, `/posts?where[slug][equals]=post-${rand(DOCS)}&locale=en&limit=1`),
  },
  {
    name: 'filter and sort',
    write: false,
    weight: 10,
    run: (s) => get(s, `/posts?where[tags][equals]=${TAGS[rand(4)]}&sort=-publishedAt&limit=10`),
  },
  {
    name: 'admin list with drafts',
    write: false,
    weight: 10,
    run: (s) => get(s, `/posts?limit=20&draft=true&page=${1 + rand(100)}`),
  },
  {
    name: 'save a draft',
    write: true,
    weight: 7,
    run: (s) =>
      patch(s, `/posts/${1 + rand(maxId)}?draft=true`, {
        title: `Edited ${rand(1e6)}`,
        status: 'draft',
      }),
  },
  {
    name: 'publish',
    write: true,
    weight: 3,
    run: (s) => patch(s, `/posts/${1 + rand(maxId)}`, { views: rand(10_000), status: 'published' }),
  },
]
const total = KINDS.reduce((sum, k) => sum + k.weight, 0)
const pick = () => {
  let r = Math.random() * total
  for (const kind of KINDS) {
    r -= kind.weight
    if (r < 0) return kind
  }
  return KINDS[0] as Kind
}

const times = new Map<string, number[]>(KINDS.map((k) => [k.name, []]))
const errors = new Map<string, number>(KINDS.map((k) => [k.name, 0]))
/** What failed, by kind and message. */
const failures = new Map<string, number>()
// Before the clock starts, one after another: they share an account, and more sign-ins at once than
// `auth.maxLoginAttempts` are refused.
const sessions: Session[] = []
for (let i = 0; i < USERS; i++) sessions.push(await signIn())

const started = performance.now()
const measureFrom = started + WARMUP * 1000
const until = measureFrom + SECONDS * 1000

async function editor(session: Session, index: number) {
  // Spread over the first seconds, as people arrive.
  await new Promise((r) => setTimeout(r, (index / USERS) * 5000))
  while (performance.now() < until) {
    const kind = pick()
    const t = performance.now()
    let failure: string | null = null
    try {
      const response = await kind.run(session)
      const body = await response.text()
      // A random id can be missing: that is an answer, not a failure.
      if (!response.ok && response.status !== 404)
        failure = `${response.status} ${body.slice(0, 200)}`
    } catch (error) {
      failure = (error as Error).message
    }
    if (t >= measureFrom) {
      if (!failure) times.get(kind.name)?.push(performance.now() - t)
      else {
        errors.set(kind.name, (errors.get(kind.name) ?? 0) + 1)
        const key = `${kind.name}: ${failure}`
        failures.set(key, (failures.get(key) ?? 0) + 1)
      }
    }
    await new Promise((r) => setTimeout(r, 1000 + rand(2000)))
  }
}

console.log(
  `${USERS} editors for ${SECONDS}s after ${WARMUP}s warm-up, ${DOCS.toLocaleString()} posts`,
)
await Promise.all(sessions.map(editor))

const quantile = (sorted: number[], p: number) =>
  Number((sorted[Math.floor(p * (sorted.length - 1))] ?? 0).toFixed(1))
function summary(name: string, values: number[], failed: number) {
  const sorted = [...values].sort((a, b) => a - b)
  return {
    name,
    count: sorted.length,
    rps: Number((sorted.length / SECONDS).toFixed(1)),
    p50: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    p99: quantile(sorted, 0.99),
    errors: failed,
  }
}
const byKind = KINDS.map((k) => summary(k.name, times.get(k.name) ?? [], errors.get(k.name) ?? 0))
const all = (write: boolean) =>
  KINDS.filter((k) => k.write === write).flatMap((k) => times.get(k.name) ?? [])
const errorsOf = (write: boolean) =>
  KINDS.filter((k) => k.write === write).reduce((sum, k) => sum + (errors.get(k.name) ?? 0), 0)
const results = {
  at: new Date().toISOString(),
  docs: DOCS,
  users: USERS,
  seconds: SECONDS,
  scenarios: [
    summary('all reads', all(false), errorsOf(false)),
    summary('all saves', all(true), errorsOf(true)),
    ...byKind,
  ],
}
writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`)
for (const s of results.scenarios)
  console.log(
    `${s.name.padEnd(24)} ${String(s.count).padStart(7)} req  p50 ${s.p50} ms  p95 ${s.p95} ms  p99 ${s.p99} ms${s.errors ? `  errors ${s.errors}` : ''}`,
  )
for (const [message, count] of [...failures].sort((a, b) => b[1] - a[1]).slice(0, 10))
  console.log(`  ${count}× ${message}`)
