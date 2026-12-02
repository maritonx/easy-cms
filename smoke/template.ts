// Starts a project from a Studio template the way a user would (`npm create easy-cms --template`),
// from the smoke-test registry, and checks it: its sample data and users from `npm run seed`,
// then the server, with the template's brand in the admin and numbers on its dashboard.
//   node smoke/template.ts <crm|booking> [registry]
import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { registryRoot, reportFailures, run, windows } from './registry.ts'

/** What each template checked here shows: its brand, and dashboard stats that have documents. */
const EXPECTED: Record<string, { brand: string; stats: string[] }> = {
  crm: { brand: 'Northwind CRM', stats: ['stat-1'] },
  booking: { brand: 'Lotus Salon', stats: ['stat-1'] },
}
const TEMPLATE = process.argv[2] ?? ''
const REGISTRY = process.argv[3] ?? 'http://localhost:4873'
const expected = EXPECTED[TEMPLATE]
if (!expected) throw new Error(`usage: template.ts <${Object.keys(EXPECTED).join('|')}>`)
reportFailures(`template ${TEMPLATE}`)

const { root, env } = registryRoot(`template-${TEMPLATE}`, REGISTRY)
const project = join(root, 'my-app')
await run(
  env,
  'npm',
  ['create', 'easy-cms@latest', '--', 'my-app', '--template', TEMPLATE, '--yes'],
  root,
)
// The users get EASY_CMS_ADMIN_PASSWORD (registryRoot sets it).
await run(env, 'npm', ['run', 'seed'], project)

// The development server, as the next steps say: it pushes the schema the seed made.
const port = await new Promise<string>((resolve, reject) => {
  const probe = createServer()
  probe.once('error', reject)
  probe.listen(0, () => {
    const address = probe.address()
    probe.close(() => resolve(String(typeof address === 'object' && address ? address.port : 0)))
  })
})
const args = ['run', 'dev', '--', '--port', port]
console.log(`\n$ npm ${args.join(' ')}`)
const server: ChildProcess = spawn('npm', args, {
  cwd: project,
  env,
  stdio: ['inherit', 'inherit', 'inherit'],
  shell: windows,
  detached: !windows,
})
let exited: number | null | undefined
server.on('exit', (code) => {
  exited = code
})
const stop = () => {
  if (windows) spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'])
  else if (server.pid) process.kill(-server.pid, 'SIGTERM')
}
const origin = `http://localhost:${port}`
try {
  let ok = false
  for (let i = 0; i < 120 && !ok && exited === undefined; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    ok = await fetch(`${origin}/healthz`)
      .then((r) => r.ok)
      .catch(() => false)
  }
  if (!ok) throw new Error(`the server did not answer /healthz (exit code ${exited})`)

  const shell = await (await fetch(`${origin}/admin/`)).text()
  if (!shell.includes(expected.brand)) throw new Error(`no "${expected.brand}" in the admin's page`)
  console.log(`✓ the admin is ${expected.brand}`)

  const login = await fetch(`${origin}/api/cms/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email: 'admin@example.com', password: env.EASY_CMS_ADMIN_PASSWORD }),
  })
  if (!login.ok) throw new Error(`signing in as admin@example.com: ${login.status}`)
  const cookie = login.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  const dashboard = await fetch(`${origin}/api/cms/admin/ui/dashboard`, { headers: { cookie } })
  const widgets = (await dashboard.json()) as Record<string, { value?: number }>
  for (const id of expected.stats) {
    const value = widgets[id]?.value
    if (!dashboard.ok || typeof value !== 'number' || value <= 0)
      throw new Error(
        `the dashboard's ${id} should count the sample data: ${JSON.stringify(widgets)}`,
      )
  }
  const stats = Object.entries(widgets).filter(([id]) => id.startsWith('stat-'))
  console.log(
    `✓ the dashboard counts the sample data: ${JSON.stringify(Object.fromEntries(stats))}`,
  )
  console.log(`\n✓ ${TEMPLATE}: created from the template, seeded, served and signed in to`)
} finally {
  stop()
}
process.exit(0)
