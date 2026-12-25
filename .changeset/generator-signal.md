---
"@easy-cms/next": minor
"@easy-cms/nuxt": minor
---

Your pages now say they run Easy CMS, so tools that detect a site's software can recognize it. Next.js sites wrapped in `withEasyCMS()` send `X-Generator: Easy CMS`, and Nuxt sites have `<meta name="generator" content="Easy CMS">`. Neither says the version.

It is on by default, for existing sites too. To turn it off: `withEasyCMS(nextConfig, { generator: false })` in Next.js, or `easyCms: { generator: false }` in `nuxt.config.ts`.
