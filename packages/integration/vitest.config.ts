import { configDefaults, defineConfig } from 'vitest/config'

// The same suites run against every database: SQLite, PGlite (Postgres in WebAssembly), SQLite in
// memory (@easy-cms/db-memory, for Studio) and a real Postgres server when POSTGRES_URL is set (CI).
const dialects = ['sqlite', 'pglite', 'memory', ...(process.env.POSTGRES_URL ? ['postgres'] : [])]

export default defineConfig({
  test: {
    // The first test of a file starts PGlite and loads drizzle-kit.
    testTimeout: 90_000,
    hookTimeout: 90_000,
    // 1 s by default: too short for a page to load on a busy CI runner.
    expect: { poll: { timeout: 10_000 } },
    // Run on its own: multi-instance/vitest.config.ts.
    exclude: [...configDefaults.exclude, 'multi-instance/**'],
    projects: dialects.map((dialect) => ({
      extends: true,
      test: { name: dialect, env: { EASY_CMS_TEST_DIALECT: dialect } },
    })),
  },
})
