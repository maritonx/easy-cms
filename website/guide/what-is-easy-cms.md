# What is Easy CMS?

::: info What you'll learn
What Easy CMS is, how its parts fit together, the words the rest of the guide uses, and when
it is (and isn't) a good fit.
:::

Easy CMS is a code-first CMS and app backend you install into your Nuxt or Next.js app with npm.
It runs inside your app's server, so there is no separate service to host, pay for or keep in
sync:

- **You define content in code.** Collections, fields, access rules and hooks go in
  `easy-cms.config.ts`, which you review and version like any other code.
- **Editors get an admin** at `/admin`: lists, generated forms, rich text, a media library with
  folders and previews, drafts, history, live preview, in Thai and English.
- **Teams stay in control**: [roles and permissions](./roles) set in the admin,
  [single sign-on](./sso) and an [audit log](./audit-log) of who changed what.
- **Your pages read content** with the typed [Local API](./local-api) on the server
  (`useEasyCMS()` in Nuxt, `getEasyCMS(config)` in Next.js), and any client can use the
  [REST API](./rest-api) at `/api/cms`.
- **Data lives in your database**: SQLite (a file, or Turso) or Postgres (a server, or PGlite
  for local development). Easy CMS only touches tables with its prefix (`ecms_`).

<Screenshot name="edit" alt="Editing a post in the Easy CMS admin" />

## What CMS stands for {#what-cms-stands-for}

Easy CMS still manages content, but it does more than that now, so the letters say what it is
for:

| Letter | What it means |
|---|---|
| **C**ode-first | The content model, access rules and hooks are TypeScript in your repository, and the Local API is typed from them. |
| **M**any systems, one app | Content, site members, jobs, events and webhooks are built in; [plugins](./plugins) add a shop, forms, SEO, several sites and more. All of them share one set of users, roles and one database. |
| **S**ecure | [Secure defaults](./security), self-reviewed against OWASP ASVS 5.0 level 2, and an audit log signed against tampering. |

## How it fits together

```
┌────────────────── your Nuxt / Next.js app ──────────────────┐
│  pages ──► Local API (typed)      browsers ──► /api/cms      │
│  editors ──► /admin                                          │
│                  @easy-cms/nuxt | @easy-cms/next             │
│                        @easy-cms/core                        │
│  plugins: shop · forms · SEO · multi-tenant · GraphQL · MCP  │
│          SQLite / Postgres (ecms_ tables) · uploads          │
└──────────────────────────────────────────────────────────────┘
```

- `@easy-cms/core` holds everything that matters: the config, validation, access control,
  hooks, drafts, the Local API and the REST API. It is plain TypeScript on Web-standard
  `Request`/`Response`, with no framework inside.
- An **adapter** mounts it in your framework: the [Nuxt module](./nuxt), the
  [Next.js route handlers](./next), or the [standalone server](./standalone) for any other
  frontend.
- A **database adapter** (`@easy-cms/db-sqlite` or `@easy-cms/db-postgres`) stores documents in
  real tables and columns, so you can still query them with SQL.
- The **admin** (`@easy-cms/admin`) is a prebuilt Vue app. You don't build it; it reads your
  config from the API and draws the forms.

## Words used in this guide

| Word | Meaning |
|---|---|
| **Collection** | A type of content with many documents: posts, products, pages. |
| **Global** | A single document: site settings, a menu, a footer. |
| **Field** | One value of a document: a title, a date, an image. See [Fields](./fields). |
| **Document** | One item in a collection, with an `id`, `createdAt` and `updatedAt`. |
| **Draft** | An unpublished version editors can keep working on. See [Drafts](./drafts). |
| **Local API** | Functions like `cms.find()` you call in server code. No HTTP involved. |
| **REST API** | The same operations over HTTP at `/api/cms`, for browsers and other apps. |
| **GraphQL** | The same again as a GraphQL API at `/api/cms/graphql`, from a plugin. See [GraphQL](./graphql). |
| **Access rule** | A function deciding who may read or change what. See [Access control](./access-control). |
| **Hook** | Your code that runs when documents change. See [Hooks](./hooks). |
| **Plugin** | A function that adds fields, endpoints or admin UI. See [Plugins](./plugins). |

## When it fits

- You build sites with Nuxt or Next.js and want content editing without another service.
- You build with Vite, React, Vue or a static site generator and want a small, self-hosted CMS
  backend: run it as a [standalone server](./standalone).
- You like your schema in TypeScript and in git, reviewed in pull requests.
- You deploy one app server with a database (a VPS, a container, a platform like Railway or
  Render, or serverless with Postgres).
- Your editors work in Thai, English or both.
- You want to try it on Vercel or Netlify first: [deploy a starter in one click](./one-click-deploy).

## When it doesn't

- Editors must change the content model themselves without a developer: here the model is code.
- You need the CMS inside a framework app on an edge runtime: there it needs Node.js 22.12 or
  newer. (The standalone server runs on [Cloudflare Workers](./deploy/cloudflare-workers), and sites
  on the edge can [read its content over REST](./rest-api#reading-from-edge-runtimes).)
- You need a large marketplace of ready-made integrations today.

## Next steps

- [Getting started](./getting-started): add Easy CMS to a project in a few minutes.
- [Configuration](./configuration): every option of `easy-cms.config.ts`.
