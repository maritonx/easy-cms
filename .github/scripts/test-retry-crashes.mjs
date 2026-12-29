// Runs `pnpm turbo run test …`, and once more for the packages whose tests failed when libsql
// crashed a test worker. Its Windows build crashes with 0xC0000005 (exit code 3221225477) as a
// process exits, after the tests passed (https://github.com/tursodatabase/libsql-js/issues/231).
// On macOS it has panicked in neon, its bridge to Node, and aborted the worker (SIGABRT). An
// abort without that panic, such as running out of memory, is not retried. A real failure fails
// again on the rerun, so it is still reported. Output goes to the terminal and is appended to
// the log for annotate-failures.mjs.
// Usage: node test-retry-crashes.mjs <output.log> [turbo arguments…]
import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'

const [log, ...args] = process.argv.slice(2)

/** Whether libsql crashed a test worker in this output (without terminal colors). */
function libsqlCrashed(output) {
  if (output.includes('3221225477')) return true
  return /panicked at \S*[\\/]neon-\d/.test(output) && output.includes('signal SIGABRT')
}

/** Runs turbo with these arguments; resolves to its exit code and output. */
function turbo(turboArgs) {
  return new Promise((resolve) => {
    const child = spawn('pnpm', ['turbo', 'run', 'test', ...turboArgs], {
      shell: process.platform === 'win32',
    })
    let output = ''
    const take = (chunk) => {
      const text = chunk.toString()
      output += text
      process.stdout.write(text)
      appendFileSync(log, text)
    }
    child.stdout.on('data', take)
    child.stderr.on('data', take)
    child.on('close', (code) => resolve({ code: code ?? 1, output }))
  })
}

const first = await turbo(args)
if (first.code === 0) process.exit(0)

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping terminal colors
const plain = first.output.replace(/\u001b\[[0-9;]*m/g, '')
if (!libsqlCrashed(plain)) process.exit(first.code)
// Every package that failed, crashed or not: turbo lists them on one line, with commas.
const failed = [
  ...new Set(
    [...plain.matchAll(/^\s*Failed:\s+(.+)$/gm)].flatMap(([, names]) =>
      [...names.matchAll(/([^\s,]+)#test/g)].map((m) => m[1]),
    ),
  ),
]
if (failed.length === 0) process.exit(first.code)

console.log(
  `::warning title=libsql crashed a test worker::Running the tests of ${failed.join(', ')} again`,
)
// The filters go to turbo, before `--` and what follows it (vitest's own arguments).
const end = args.includes('--') ? args.indexOf('--') : args.length
const kept = args.slice(0, end).filter((a) => !a.startsWith('--filter'))
const again = await turbo([
  ...kept,
  ...failed.map((name) => `--filter=${name}`),
  ...args.slice(end),
])
process.exit(again.code)
