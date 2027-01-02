# Contributing

Thanks for helping with Easy CMS. This page covers how the repository is laid out, how to build
and test it, and what a pull request needs.

## Setup

You need Node.js 22.12 or later and pnpm 10 (`corepack enable` picks the version in
`package.json`).

```bash
pnpm install
pnpm build        # every package, the examples and the docs
pnpm typecheck
pnpm test         # unit and integration tests
pnpm lint         # Biome
```

## Layout

| Path | |
|---|---|
| `packages/core` | Config, Local API, REST handler, auth, access control, hooks, type generation |
| `packages/drizzle` | Shared database layer; `db-sqlite` and `db-postgres` add the dialects, `db-memory` runs SQLite's in memory |
| `packages/admin` | The admin SPA (Vue) and its static handler |
| `packages/nuxt`, `packages/next` | Framework adapters (keep them thin) |
| `packages/cli`, `packages/create-easy-cms` | The `easy-cms` CLI and the project generator |
| `packages/plugin-*`, `packages/fields`, `packages/email-smtp`, `packages/storage-s3`, `packages/richtext` | Official plugins, field types and adapters |
| `packages/integration` | Test suites that run on every database |
| `examples/*` | Example apps, also the end-to-end fixtures |
| `e2e` | Playwright suite and the docs screenshot script |
| `smoke` | Package-manager smoke test (a local registry) |
| `website` | Documentation (VitePress, English and Thai) |
| `studio` | studio.easycms.dev: a config's admin in the browser (ADR-0074); private, not published |
| `docs` | Design document, requirements (SRS) and architecture decisions (ADRs) |

## Tests

- **Unit and integration:** `pnpm test`. The integration suites run on SQLite, PGlite and SQLite in memory, and on
  a Postgres server too with `POSTGRES_URL=postgres://… pnpm --filter easy-cms-integration-tests test`.
- **Coverage:** `pnpm coverage` builds the packages with source maps, runs the same tests with
  coverage and writes `coverage/lcov.info`, with line coverage per package. The admin and the Nuxt
  module are left out: their tests run in a browser or another process. CI reports it to
  [Codecov](https://codecov.io/gh/maritonx/easy-cms) on every pull request; it doesn't fail a check.
- **End to end:** `pnpm test:e2e` runs the same admin suite against the three examples (Nuxt in
  development, Next.js as a production build, the standalone server and its frontend).
  Locally it uses your installed Chrome.
  The tests of an app build on each other's data, so on CI an app with a failed test runs once more
  from the start, on a new database (`e2e/run.ts`), with a warning that names the test.
- **Package managers:** CI creates a standalone project with npm, pnpm, Yarn and Bun from a local
  registry and runs it. To do the same locally:

  ```bash
  npx verdaccio@6 --config smoke/verdaccio.yaml --listen 4873 &
  pnpm build
  node smoke/publish.ts
  node smoke/scaffold.ts pnpm     # or npm, yarn, bun
  ```

- **Docs:** `pnpm --dir website test` checks that the reference pages list every option, and
  `pnpm --dir website dev` serves the site. Commands in `` ```sh [pm] `` blocks get a tab per
  package manager. A new page goes in `website/sidebar.json` (titles in English and Thai), which
  both this site and [the website](https://easycms.dev) read; the website builds its docs from the
  commit of the latest npm release.
- **Screenshots:** after admin changes, `pnpm docs:screenshots` retakes the docs' screenshots
  (English and Thai, light and dark). The Screenshots workflow runs it every week and on pull
  requests that change it, so a page it can no longer find fails there first.

## Pull requests

- Add tests for changes in behavior. Logic belongs in `core` or `drizzle`, not in the adapters.
- Document user-facing changes in the guide, in English and Thai.
- Add a changeset: `pnpm changeset`. All packages share one version.
- A breaking change to the schema the GraphQL plugin generates (`schema.graphql`, its test's
  snapshot) fails CI until a changeset for `@easy-cms/plugin-graphql` in the same pull request says
  "Breaking" and what clients must change.
- Record decisions that affect users or the architecture in `docs/adr/`, and update
  `docs/SRS.md`.
- Keep `README.md` and the package READMEs in line with what the release adds.

## Releases

Merging to `main` opens a "Version Packages" pull request; merging that publishes every package
to npm from CI, with npm trusted publishing (no tokens).
That pull request and its merge only change versions and changelogs, so CI runs lint only on
them: the full suite already ran on the commit before.

A **new package** must exist on npm before CI can publish it: publish it once by hand
(`pnpm publish --access public --no-git-checks` in its directory), then allow CI to publish it:

```bash
npx npm@12 trust github <package> --file release.yml --repo maritonx/easy-cms --allow-publish -y
```

On npmjs.com instead (the package's Settings → Trusted Publisher → GitHub Actions:
`maritonx` / `easy-cms` / `release.yml`, no environment), tick **Allow npm publish** under
"Allowed actions": without it the release may only stage a version, and npm answers `E404`, as
it did for `@easy-cms/db-memory` in 1.57.0–1.57.2. CI warns about a package npm doesn't have yet
(`scripts/check-npm-packages.mjs`), but can't see this setting.

## Security

Please report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).
