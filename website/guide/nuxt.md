# Nuxt

::: info What you'll learn
How the Nuxt module mounts the admin and the API, its options, and how to read content in server routes and pages.

**Before this page:** [Getting started](./getting-started).
:::

`@easy-cms/nuxt` is a Nuxt 4 module.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@easy-cms/nuxt'],
  easyCms: {
    // configPath: 'easy-cms.config.ts',
    // trustProxy: false,
    // generator: true,
  },
})
```

With `easy-cms.config.ts` in the project root the module:

- serves the REST API at `routes.api` (default `/api/cms`) and the admin at `admin.path` (`/admin`)
- auto-imports two server utilities, typed from your config:

```ts
// server/api/posts/[slug].get.ts
export default defineEventHandler(async (event) => {
  const cms = await useEasyCMS()
  const user = await useEasyCMSUser(event) // the logged-in Easy CMS user, or null
  const { docs } = await cms.find('posts', {
    where: { slug: { equals: getRouterParam(event, 'slug') } },
    // Let access rules decide, and show drafts to logged-in editors.
    overrideAccess: false,
    user,
    draft: user !== null,
    limit: 1,
  })
  return docs[0] ?? null
})
```

## Options

| Option | Default | |
|---|---|---|
| `configPath` | `easy-cms.config.ts` | Path to the Easy CMS config |
| `trustProxy` | `false` | The client IP for login rate limiting from `X-Forwarded-For`, its last address (the one your proxy added). The CSRF origin check then also trusts `X-Forwarded-Host`. Only behind a proxy you control; Vercel and Netlify are recognized without it. |
| `generator` | `true` | Adds `<meta name="generator" content="Easy CMS">` to your pages, without a version, so tools that detect a site's software recognize it. `false` turns it off. A `generator` in your own `app.head.meta` is kept instead. |

## Notes

- The module connects at server start: schema problems (pending migrations) show up in the log
  immediately.
- The admin's static files are Nitro public assets, so on platforms with a CDN they are served
  from it.
- With `admin: { enabled: false }` ([Turning the admin off](./admin#turning-it-off)) the build
  has no admin. It is read when the app builds: a value from an environment variable needs that
  variable at build time. A server started with it off while the build had the admin answers 404
  there.
- **Nuxt's production server does not read `.env`.** Set `EASY_CMS_SECRET` on the host, or start
  with `node --env-file=.env .output/server/index.mjs`. See
  [Environment variables](./deployment#environment-variables).
- The production build ships the database driver's native files (libSQL). Build on the same OS
  and architecture you deploy to, and start the server from the project root.

See the [Nuxt example](https://github.com/maritonx/easy-cms/tree/main/examples/nuxt-blog).

## Next steps

- [Local API](./local-api): read and write content in server routes.
- [Live preview](./live-preview): show unsaved changes on your pages.
