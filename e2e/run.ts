// `playwright test`, and on CI once more for the apps with a failed test. The tests build on each
// other's data, so trying again only works from the start, on new databases: Playwright's own
// `retries` would go on with the data of the attempt that failed. The second run starts every
// server again, with a new directory for them (playwright.config.ts).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'

/** The parts of Playwright's JSON report used here. */
interface Suite {
  readonly title: string
  readonly suites?: readonly Suite[]
  readonly specs?: readonly {
    readonly title: string
    readonly tests: readonly { readonly projectName: string; readonly status: string }[]
  }[]
}

/** The tests that failed, with their project (the app they ran on). */
function failedTests(report: { readonly suites?: readonly Suite[] }) {
  const found: { project: string; title: string }[] = []
  const walk = (suites: readonly Suite[] = []) => {
    for (const suite of suites) {
      for (const spec of suite.specs ?? [])
        for (const test of spec.tests)
          if (test.status === 'unexpected')
            found.push({ project: test.projectName, title: spec.title })
      walk(suite.suites)
    }
  }
  walk(report.suites)
  return found
}

const args = process.argv.slice(2)

function playwright(attempt: number, extra: readonly string[] = []) {
  const report = `test-results/report-${attempt}.json`
  rmSync(report, { force: true })
  const { status } = spawnSync('playwright', ['test', ...args, ...extra], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, E2E_ATTEMPT: String(attempt), E2E_REPORT: report },
  })
  return { code: status ?? 1, report }
}

const first = playwright(1)
// Without a report no test ran (a server didn't start): that isn't a test to try again.
if (first.code === 0 || !process.env.CI || !existsSync(first.report)) process.exit(first.code)
const failed = failedTests(JSON.parse(readFileSync(first.report, 'utf8')))
if (failed.length === 0) process.exit(first.code)

const apps = [...new Set(failed.map((test) => test.project))]
for (const { project, title } of failed)
  console.log(`::warning title=e2e: failed once::[${project}] ${title}; running ${project} again`)
process.exit(
  playwright(
    2,
    apps.map((app) => `--project=${app}`),
  ).code,
)
