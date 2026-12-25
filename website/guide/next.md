# Next.js

::: info What you'll learn
How the Next.js route handlers mount the admin and the API, and how to read content in server components.

**Before this page:** [Getting started](./getting-started).
:::

`@easy-cms/next` supports the App Router in Next.js 15 and later.

## Setup

`npx create-easy-cms` does these steps for you.

**1. Wrap `next.config.ts`**, so the server build keeps the admin files, migrations and database
drivers (it sets `serverExternalPackages` and `outputFileTracingIncludes`):

```ts
import type { NextConfig } from 'next'
import { withEasyCMS } from '@easy-cms/next/config'

const nextConfig: NextConfig = {}
export default withEasyCMS(nextConfig)
```

`withEasyCMS(nextConfig, options)` takes these options:

| Option | Default | |
|---|---|---|
| `configPath` | `easy-cms.config.ts` | Path to the Easy CMS config. |
| `generator` | `true` | Sends `X-Generator: Easy CMS`, without a version, so tools that detect a site's software recognize it. `false` turns it off. A static export (`output: 'export'`) never sends it. |

**2. Add the route handlers.** Their paths must match `routes.api` and `admin.path`:

```ts
// app/api/cms/[[...path]]/route.ts
import { createRouteHandlers } from '@easy-cms/next'
import config from '@/easy-cms.config'
export const { GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS } = createRouteHandlers(config)
```

```ts
// app/admin/[[...path]]/route.ts
import { createAdminRouteHandlers } from '@easy-cms/next'
import config from '@/easy-cms.config'
export const { GET, HEAD } = createAdminRouteHandlers(config)
```

`createRouteHandlers(config, options)` takes these options (`RouteHandlerOptions`, the same as
`ApiHandlerOptions`; both are exported):

| Option | Default | |
|---|---|---|
| `basePath` | `routes.api` | Where the API is mounted. |
| `getClientIp` | — | `(request) => string \| undefined`: the client's IP, for login rate limiting and the audit log. Wins over `trustProxy`. |
| `trustProxy` | `false` | Use the last address in `X-Forwarded-For` (see below), and trust `X-Forwarded-Host` in the CSRF origin check. Vercel and Netlify need nothing. |
| `waitUntil` | Next.js's `after` | `(task, request) => void`: keeps the function running for work after the response (a backup, emails, webhooks). |

## Reading content

```tsx
import { connection } from 'next/server'
import { Suspense } from 'react'
import { getEasyCMS, getEasyCMSUser } from '@easy-cms/next'
import config from '@/easy-cms.config'

type Params = Promise<{ slug: string }>

export default function PostPage({ params }: { params: Params }) {
  return (
    <Suspense>
      <Post params={params} />
    </Suspense>
  )
}

async function Post({ params }: { params: Params }) {
  await connection() // read on each request
  const { slug } = await params
  const cms = await getEasyCMS(config)
  const user = await getEasyCMSUser(config)
  const { docs } = await cms.find('posts', {
    where: { slug: { equals: slug } },
    overrideAccess: false,
    user,
    draft: user !== null,
    limit: 1,
  })
  // …
}
```

`getEasyCMS(config)` returns one instance per server that survives hot reloads. It can be used
in Server Components, Route Handlers and Server Actions.

## Things to know

- **Render CMS-backed pages per request**: call `await connection()` (from `next/server`) in an
  async component inside `<Suspense>`, as above. This works whether or not `cacheComponents` is on
  in `next.config.ts`; new apps from `create-next-app` have it on, and there `export const dynamic`
  is not allowed. Or cache on purpose with revalidation. Otherwise `next build` prerenders the pages
  and queries the database at build time.
- `notFound()` inside `<Suspense>` shows the not-found page with `noindex`, but the status stays
  `200`: Next.js has already started sending the page. `generateMetadata` can stay outside.
- Login rate limiting needs the client's IP. On Vercel and Netlify it is found by itself.
  Behind another proxy that adds to `X-Forwarded-For`, use `createRouteHandlers(config,
  { trustProxy: true })`: the last address in the header counts (the one your proxy added).
- **Edge runtime:** `getEasyCMS()` needs the Node.js runtime and says so under
  `export const runtime = 'edge'`. On the edge, read over REST with
  [`@easy-cms/core/client`](./rest-api#reading-from-edge-runtimes); the example's
  [`/edge` route](https://github.com/maritonx/easy-cms/blob/main/examples/next-blog/app/edge/route.ts)
  does. Pages under a layout that calls `getEasyCMS()` can't be edge pages.
- Next.js removes trailing slashes, so the admin lives at `/admin` (not `/admin/`).
- With `admin: { enabled: false }` ([Turning the admin off](./admin#turning-it-off)), leave out
  `app/admin/[[...path]]/route.ts`. If it is still there it answers 404 and logs that it can go.
- In `next dev`, changing fields or options reloads the CMS; after changing only the code of a
  hook, access rule or other function in the config, restart the dev server.

See the [Next.js example](https://github.com/maritonx/easy-cms/tree/main/examples/next-blog).

## Next steps

- [Local API](./local-api): read and write content in server code.
- [Live preview](./live-preview): show unsaved changes on your pages.
