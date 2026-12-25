import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// Fresh databases per run, so the first-admin flow is always available.
const scratch = mkdtempSync(join(tmpdir(), 'easy-cms-e2e-'))
// Random-looking: production refuses secrets that look like examples.
const SECRET = '3f9c1e7a52b84d06a1c9e3f7b25d8c4e'
/** Production asks for it when the first admin is made (`tests/*.spec.ts`). */
const SETUP_CODE = 'e2e-setup-code'
const browser = {
  ...devices['Desktop Chrome'],
  // Locally use the installed Chrome; CI installs Playwright's Chromium.
  ...(process.env.CI ? {} : { channel: 'chrome' as const }),
}

/** A mock OpenID Connect provider: Nuxt and standalone sign in with it (single sign-on). */
const OIDC = 'http://localhost:3110'

/** The multi-tenant example (`examples/multi-tenant`), on the standalone server. */
const TENANTS = 'http://localhost:3104'

/** Stripe's API for the shop (`stripe-mock.ts`); payments arrive as signed webhooks. */
const STRIPE = 'http://localhost:3111'

/** Telegram's Bot API for the Next.js example's notifications (`telegram-mock.ts`). */
const TELEGRAM = 'http://localhost:3112'

/** Anthropic's API for the Next.js example's AI connections (`ai-mock.ts`). */
const ANTHROPIC = 'http://localhost:3113'

/** Google sign-in and Drive for the Next.js example's backup destination (`backups-mock.ts`). */
const GOOGLE = 'http://localhost:3115'

/** Resend for the Next.js example's email provider (`email-mock.ts`). */
const RESEND = 'http://localhost:3116'

/** Webhooks for the Next.js example's social posts (`social-mock.ts`). */
const SOCIAL = 'http://localhost:3114'

/** The shop example (`examples/shop`, Next.js), as a production build. */
const SHOP = 'http://localhost:3105'

/** Where the standalone example's frontend is served; the suite uses it as that app's public site. */
const FRONTEND = 'http://localhost:3103'

/**
 * The same admin suite runs against both adapters and the standalone server (FR-ADP-03): Nuxt and
 * Next.js as production builds, standalone as `easy-cms serve`.
 */
const apps = [
  {
    name: 'nuxt',
    port: 3100,
    // A production build, like Next.js: `nuxi dev` compiles on demand and reloaded pages mid-test,
    // so tests failed at random (#128). Production also verifies the migrations.
    command:
      'pnpm --dir ../examples/nuxt-blog exec nuxi prepare && pnpm --dir ../examples/nuxt-blog exec easy-cms build:admin && pnpm --dir ../examples/nuxt-blog exec nuxi build && pnpm --dir ../examples/nuxt-blog exec easy-cms migrate && pnpm --dir ../examples/nuxt-blog exec node .output/server/index.mjs',
  },
  {
    name: 'next',
    port: 3101,
    // A production build: `next dev` compiles routes on demand and reloads pages mid-test, which
    // aborted navigations in CI. Production also verifies the migrations, so apply them first.
    command:
      'pnpm --dir ../examples/next-blog exec easy-cms build:admin && pnpm --dir ../examples/next-blog exec next build && pnpm --dir ../examples/next-blog exec easy-cms migrate && pnpm --dir ../examples/next-blog exec next start --port 3101',
  },
  {
    name: 'standalone',
    port: 3102,
    command:
      'pnpm --dir ../examples/standalone exec easy-cms build:admin && pnpm --dir ../examples/standalone exec easy-cms serve --port 3102',
  },
] as const

export default defineConfig({
  testDir: 'tests',
  // Compile each dev server's routes before the first test.
  globalSetup: './global-setup.ts',
  // Tests build on each other's data within an app.
  fullyParallel: false,
  workers: 1,
  // On CI, `run.ts` runs an app with a failed test again instead, on a new database.
  retries: 0,
  reporter: [
    [process.env.CI ? 'github' : 'list'],
    ...(process.env.E2E_REPORT
      ? [['json', { outputFile: process.env.E2E_REPORT }] as ['json', { outputFile: string }]]
      : []),
  ],
  // Each attempt keeps its traces: Playwright empties the directory when it starts.
  outputDir: `test-results/attempt-${process.env.E2E_ATTEMPT ?? 1}`,
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    ...apps.map((app) => ({
      name: app.name,
      testMatch: 'admin.spec.ts',
      use: { ...browser, baseURL: `http://localhost:${app.port}` },
    })),
    // Several tenants in one CMS (multi-tenant plugin), on the standalone server.
    { name: 'tenants', testMatch: 'tenants.spec.ts', use: { ...browser, baseURL: TENANTS } },
    // A shop (ecommerce plugin): guests, customers, checkout and orders.
    { name: 'shop', testMatch: 'shop.spec.ts', use: { ...browser, baseURL: SHOP } },
  ],
  webServer: [
    ...apps.map((app) => ({
      name: app.name,
      command: app.command,
      url: `http://localhost:${app.port}/api/cms/auth/init`,
      // Two production builds.
      timeout: 300_000,
      reuseExistingServer: false,
      env: {
        EASY_CMS_SECRET: SECRET,
        EASY_CMS_SETUP_CODE: SETUP_CODE,
        // Nuxt and standalone examples: SQLite. Next example: Postgres via PGlite.
        DATABASE_URL: app.name === 'next' ? '' : `file:${join(scratch, `${app.name}.db`)}`,
        PGLITE_DIR: join(scratch, 'next-pglite'),
        NUXT_TELEMETRY_DISABLED: '1',
        // The Nuxt example's consent banner covers the bottom of its pages; the analytics test
        // turns it on for itself.
        CONSENT_BANNER: 'off',
        // The built Nuxt server's port (the others take --port).
        PORT: String(app.port),
        NEXT_TELEMETRY_DISABLED: '1',
        CORS_ORIGINS: FRONTEND,
        // Standalone example: live preview opens the frontend, which calls this server.
        FRONTEND_URL: FRONTEND,
        CMS_URL: `http://localhost:${app.port}`,
        // Nuxt and Next.js examples: the site's address for the sitemap, robots.txt and llms.txt.
        SITE_URL: `http://localhost:${app.port}`,
        // The key file is served; nothing is sent, as localhost isn't a public site.
        INDEXNOW_KEY: 'e2e-indexnow-key',
        TELEGRAM_API_URL: TELEGRAM,
        ANTHROPIC_API_URL: ANTHROPIC,
        // Facebook and LINE through the mock social-mock.ts (#313).
        META_APP_ID: 'e2e-app',
        META_APP_SECRET: 'e2e-app-secret',
        FACEBOOK_GRAPH_URL: `${SOCIAL}/graph`,
        FACEBOOK_DIALOG_URL: `${SOCIAL}/dialog`,
        LINE_API_URL: `${SOCIAL}/line`,
        X_API_URL: `${SOCIAL}/x`,
        // Google Drive through the mock backups-mock.ts (#395).
        GOOGLE_AUTH_URL: `${GOOGLE}/auth`,
        GOOGLE_TOKEN_URL: `${GOOGLE}/token`,
        GOOGLE_API_URL: GOOGLE,
        // Resend through the mock email-mock.ts (#404).
        RESEND_API_URL: RESEND,
        // Single sign-on on standalone, where the schema is pushed. Nuxt and Next.js run from the
        // examples' migrations, which are made without a provider.
        ...(app.name !== 'standalone'
          ? {}
          : {
              OIDC_ISSUER: OIDC,
              OIDC_CLIENT_ID: 'easy-cms-test',
              OIDC_CLIENT_SECRET: 'test-secret',
            }),
      },
    })),
    {
      name: 'stripe',
      command: `node stripe-mock.ts ${new URL(STRIPE).port}`,
      url: STRIPE,
      reuseExistingServer: false,
    },
    {
      name: 'telegram',
      command: `node telegram-mock.ts ${new URL(TELEGRAM).port}`,
      url: TELEGRAM,
      reuseExistingServer: false,
    },
    {
      name: 'anthropic',
      command: `node ai-mock.ts ${new URL(ANTHROPIC).port}`,
      url: ANTHROPIC,
      reuseExistingServer: false,
    },
    {
      name: 'google',
      command: `node backups-mock.ts ${new URL(GOOGLE).port}`,
      url: GOOGLE,
      reuseExistingServer: false,
    },
    {
      name: 'resend',
      command: `node email-mock.ts ${new URL(RESEND).port}`,
      url: RESEND,
      reuseExistingServer: false,
    },
    {
      name: 'social',
      command: `node social-mock.ts ${new URL(SOCIAL).port}`,
      url: SOCIAL,
      reuseExistingServer: false,
    },
    {
      name: 'oidc',
      command: `node oidc-provider.ts ${new URL(OIDC).port}`,
      url: `${OIDC}/.well-known/openid-configuration`,
      reuseExistingServer: false,
    },
    {
      name: 'tenants',
      command: `pnpm --dir ../examples/multi-tenant exec easy-cms serve --port ${new URL(TENANTS).port}`,
      url: `${TENANTS}/api/cms/auth/init`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        EASY_CMS_SECRET: SECRET,
        EASY_CMS_SETUP_CODE: SETUP_CODE,
        DATABASE_URL: `file:${join(scratch, 'tenants.db')}`,
      },
    },
    {
      name: 'shop',
      command: `pnpm --dir ../examples/shop exec next build && pnpm --dir ../examples/shop exec easy-cms migrate && pnpm --dir ../examples/shop exec next start --port ${new URL(SHOP).port}`,
      url: `${SHOP}/api/cms/auth/init`,
      timeout: 240_000,
      reuseExistingServer: false,
      env: {
        EASY_CMS_SECRET: SECRET,
        EASY_CMS_SETUP_CODE: SETUP_CODE,
        DATABASE_URL: `file:${join(scratch, 'shop.db')}`,
        NEXT_TELEMETRY_DISABLED: '1',
        // Stripe through the mock, whatever keys the example's .env has. The tests sign
        // webhooks with this secret.
        STRIPE_SECRET_KEY: 'sk_test_e2e',
        STRIPE_PUBLISHABLE_KEY: 'pk_test_e2e',
        STRIPE_WEBHOOK_SECRET: 'whsec_e2e',
        STRIPE_API_URL: STRIPE,
        // The consent banner would cover the checkout's button; events need no consent to be
        // pushed to the dataLayer (Consent Mode decides what tags send).
        CONSENT_BANNER: 'off',
      },
    },
    // The standalone example's frontend, on its own origin.
    {
      name: 'frontend',
      command: `node static-server.ts ../examples/standalone/frontend ${new URL(FRONTEND).port}`,
      url: FRONTEND,
      reuseExistingServer: false,
    },
  ],
})
