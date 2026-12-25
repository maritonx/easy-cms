import { oidc } from '@easy-cms/auth-oauth'
import { consoleEmail, defineConfig } from '@easy-cms/core'
import { postgres } from '@easy-cms/db-postgres'
import { sqlite } from '@easy-cms/db-sqlite'
import { smtp, smtpProvider } from '@easy-cms/email-smtp'
import { color } from '@easy-cms/fields'
import { aiPlugin } from '@easy-cms/plugin-ai'
import { backupsPlugin } from '@easy-cms/plugin-backups'
import { emailPlugin, emailProviders } from '@easy-cms/plugin-email'
import { formBuilderPlugin } from '@easy-cms/plugin-form-builder'
import { graphqlPlugin } from '@easy-cms/plugin-graphql'
import { mcpPlugin } from '@easy-cms/plugin-mcp'
import { nestedDocsPlugin } from '@easy-cms/plugin-nested-docs'
import { notifyPlugin } from '@easy-cms/plugin-notify'
import { redirectsPlugin } from '@easy-cms/plugin-redirects'
import { seoPlugin } from '@easy-cms/plugin-seo'
import { socialPlugin } from '@easy-cms/plugin-social'

/**
 * A post's or page's address on the site (English at ?locale=en), shared by the SEO and
 * redirects plugins. Posts without a slug, and pages without a path, have no page yet.
 */
function pageURL(collection: string, doc: Record<string, unknown>, locale: string | null) {
  const query = locale === 'en' ? '?locale=en' : ''
  if (collection === 'pages') return typeof doc.path === 'string' ? `/p${doc.path}${query}` : null
  return doc.slug ? `/posts/${doc.slug}${query}` : null
}

export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  // Plugins' hooks run in the request, as in 1.x; 2.0 turns the outbox on by default.
  outbox: false,
  // A Postgres server when DATABASE_URL is set; otherwise PGlite (Postgres in WebAssembly) in .pglite.
  db: process.env.DATABASE_URL?.startsWith('postgres')
    ? postgres({ url: process.env.DATABASE_URL })
    : postgres({ pglite: process.env.PGLITE_DIR ?? '.pglite' }),
  // The admin menu: posts first; users are listed under Settings.
  admin: {
    locale: 'th',
    // The site's public address (SITE_URL): the sitemap, robots.txt, llms.txt and Markdown pages
    // make their links absolute with it. Not from the request: a client can send any Host, and
    // these answers are cached.
    ...(process.env.SITE_URL ? { siteURL: process.env.SITE_URL } : {}),
    // Admin components written in React (.tsx), built by `easy-cms build:admin`.
    modules: ['./admin/dist/components.js'],
  },
  // API keys for scripts and AI assistants, managed under Settings → API keys.
  apiKeys: true,
  // Posts and the site name in Thai and English; the slug and other fields are shared.
  localization: { locales: ['th', 'en'], defaultLocale: 'th' },
  // "From a link" in the media library: the server downloads files from any public site.
  upload: { fromURL: { allowedHosts: ['*'] } },
  // Settings → Backups: every night, as a compressed SQLite file (Postgres is copied with sqlite).
  backups: { frequency: 'daily', at: '03:00', keep: 7, sqlite },
  // Settings → Audit log: who changed what and when, sign-ins and admin actions (a year).
  audit: true,
  // Settings → Roles: admins tick what each role may do; add roles there without code.
  auth: {
    rbac: true,
    // Single sign-on: google(), microsoft() or github() from @easy-cms/auth-oauth, or any
    // OpenID Connect provider. Here one is used when OIDC_ISSUER is set.
    providers: process.env.OIDC_ISSUER
      ? [
          oidc({
            id: 'sso',
            name: process.env.OIDC_NAME ?? 'SSO',
            issuer: process.env.OIDC_ISSUER,
            clientId: process.env.OIDC_CLIENT_ID ?? '',
            clientSecret: process.env.OIDC_CLIENT_SECRET,
          }),
        ]
      : [],
  },
  // Field types from packages; `type: 'color'` below.
  fieldTypes: [color],
  collections: [
    {
      slug: 'categories',
      // Small: create and edit in a panel over the list.
      labels: {
        singular: { en: 'Category', th: 'หมวดหมู่' },
        plural: { en: 'Categories', th: 'หมวดหมู่' },
      },
      admin: { order: 3, editIn: 'drawer', icon: 'tag' },
      useAsTitle: 'name',
      access: { read: () => true },
      fields: [
        { name: 'name', type: 'text', required: true, label: { en: 'Name', th: 'ชื่อ' } },
        { name: 'slug', type: 'slug', from: 'name', label: { en: 'Slug', th: 'Slug' } },
        // A field type from @easy-cms/fields: a color picker, and a swatch in the list.
        {
          name: 'color',
          type: 'color',
          presets: ['#2f6f5e', '#e8a33d', '#c2410c', '#2563eb', '#7c3aed'],
          label: { en: 'Color', th: 'สี' },
        },
      ],
    },
    {
      slug: 'posts',
      labels: { singular: { en: 'Post', th: 'บทความ' }, plural: { en: 'Posts', th: 'บทความ' } },
      drafts: true,
      // History and restore; drafts of a published post stay unpublished until published.
      versions: true,
      // Publish or unpublish at a set time (the server runs due jobs every minute).
      schedule: true,
      // Buttons that run code on a post (#386): on its page, its row and selected posts.
      actions: [
        {
          name: 'send-for-review',
          label: { en: 'Send for review', th: 'ส่งให้ตรวจ' },
          on: ['document', 'row', 'bulk'],
          // Anyone who may edit the post may send it.
          default: 'editors',
          when: ({ doc }) => doc.status !== 'published',
          fields: [
            {
              name: 'reviewer',
              type: 'email',
              required: true,
              label: { en: 'Reviewer’s email', th: 'อีเมลผู้ตรวจ' },
            },
            { name: 'note', type: 'textarea', label: { en: 'Note', th: 'หมายเหตุ' } },
          ],
          primary: true,
          run: async ({ doc, cms, input, user }) => {
            await cms.sendEmail({
              to: String(input.reviewer),
              subject: `Please review: ${String(doc.title)}`,
              text: `${user.email} asks you to review "${String(doc.title)}".\n\n${String(input.note ?? '')}`,
            })
            return { message: `Sent to ${String(input.reviewer)}` }
          },
        },
        {
          name: 'open-on-site',
          label: { en: 'Open on the site', th: 'เปิดบนเว็บ' },
          // Admins, and roles given it in Settings → Roles.
          when: ({ doc }) => doc.status === 'published' && typeof doc.slug === 'string',
          run: ({ doc }) => ({
            open: `${process.env.SITE_URL ?? 'http://localhost:3000'}/posts/${String(doc.slug)}`,
          }),
        },
      ],
      // Live preview in the admin: the page that shows a post.
      preview: ({ doc }) => (doc.slug ? `/posts/${doc.slug}` : null),
      // Apps may subscribe to changes: /live keeps its list up to date (ADR-0070).
      realtime: true,
      // Roles limited to their own posts (Settings → Roles) go by the author.
      admin: { order: 1, icon: 'newspaper', ownerField: 'author' },
      useAsTitle: 'title',
      access: {
        // Visitors see published posts; logged-in editors see drafts too.
        read: ({ user }) => (user ? true : { status: { equals: 'published' } }),
      },
      fields: [
        {
          name: 'title',
          type: 'text',
          label: { en: 'Title', th: 'ชื่อเรื่อง' },
          required: true,
          maxLength: 200,
          localized: true,
        },
        { name: 'slug', type: 'slug', from: 'title', label: { en: 'Slug', th: 'Slug' } },
        {
          name: 'excerpt',
          type: 'textarea',
          label: { en: 'Excerpt', th: 'คำโปรย' },
          maxLength: 300,
          localized: true,
          // Its length and "Use the title": admin/components/example-excerpt-tools.tsx.
          admin: { after: [{ tag: 'example-excerpt-tools', props: { max: 300 } }] },
        },
        {
          name: 'cover',
          type: 'upload',
          label: { en: 'Cover', th: 'รูปปก' },
          mimeTypes: ['image/*'],
        },
        {
          name: 'body',
          type: 'richText',
          label: { en: 'Body', th: 'เนื้อหา' },
          localized: true,
          // Blocks between paragraphs: "Insert block" in the toolbar, or "/" on an empty line.
          blocks: [
            {
              slug: 'card',
              labels: { singular: { en: 'Card', th: 'การ์ด' } },
              fields: [
                {
                  name: 'doc',
                  type: 'relationship',
                  to: ['posts', 'pages'],
                  required: true,
                  label: { en: 'Post or page', th: 'บทความหรือหน้า' },
                },
              ],
            },
            {
              slug: 'callout',
              labels: { singular: { en: 'Callout', th: 'กล่องข้อความ' } },
              // The card's text in the editor, worked out on the server.
              admin: {
                summary: ({ fields }) => `${String(fields.tone)}: ${String(fields.text ?? '')}`,
              },
              fields: [
                {
                  name: 'tone',
                  type: 'select',
                  options: ['info', 'warning'],
                  defaultValue: 'info',
                },
                { name: 'text', type: 'textarea', required: true },
              ],
            },
          ],
        },
        // Several images in the order editors arrange them, shown under the post.
        {
          name: 'gallery',
          type: 'upload',
          hasMany: true,
          maxRows: 12,
          mimeTypes: ['image/*'],
          label: { en: 'Gallery', th: 'แกลเลอรี' },
        },
        {
          name: 'sections',
          label: { en: 'Sections', th: 'ส่วนเนื้อหา' },
          type: 'blocks',
          blocks: [
            {
              slug: 'quote',
              labels: { singular: { en: 'Quote', th: 'คำพูด' } },
              fields: [
                { name: 'text', type: 'textarea', required: true, localized: true },
                { name: 'author', type: 'text' },
              ],
            },
            {
              slug: 'callout',
              labels: { singular: { en: 'Callout', th: 'กล่องข้อความ' } },
              fields: [
                {
                  name: 'tone',
                  type: 'select',
                  options: ['info', 'warning'],
                  defaultValue: 'info',
                },
                { name: 'text', type: 'text', required: true, localized: true },
              ],
            },
          ],
        },
        {
          name: 'category',
          type: 'relationship',
          to: 'categories',
          label: { en: 'Category', th: 'หมวดหมู่' },
          admin: { position: 'sidebar' },
        },
        {
          name: 'tags',
          type: 'select',
          options: ['nuxt', 'vue', 'cms', 'thai'],
          hasMany: true,
          label: { en: 'Tags', th: 'แท็ก' },
          admin: { position: 'sidebar' },
        },
        {
          name: 'author',
          type: 'relationship',
          to: 'users',
          label: { en: 'Author', th: 'ผู้เขียน' },
          admin: { position: 'sidebar' },
        },
        {
          name: 'publishedAt',
          type: 'date',
          label: { en: 'Published at', th: 'วันที่เผยแพร่' },
          admin: { position: 'sidebar' },
        },
      ],
    },
    {
      slug: 'pages',
      labels: { singular: { en: 'Page', th: 'หน้า' }, plural: { en: 'Pages', th: 'หน้า' } },
      admin: { order: 2, icon: 'file-text' },
      drafts: true,
      versions: true,
      useAsTitle: 'title',
      access: {
        read: ({ user }) => (user ? true : { status: { equals: 'published' } }),
      },
      // A parent, breadcrumbs and the full path (/about/team) come from nestedDocsPlugin below.
      fields: [
        {
          name: 'title',
          type: 'text',
          label: { en: 'Title', th: 'ชื่อหน้า' },
          required: true,
          localized: true,
        },
        // One slug per language, so the English path can differ: /about/team, /เกี่ยวกับ/ทีม.
        {
          name: 'slug',
          type: 'slug',
          from: 'title',
          label: { en: 'Slug', th: 'Slug' },
          localized: true,
        },
        { name: 'body', type: 'richText', label: { en: 'Body', th: 'เนื้อหา' }, localized: true },
      ],
    },
  ],
  globals: [
    {
      slug: 'site',
      label: { en: 'Site', th: 'ข้อมูลเว็บไซต์' },
      admin: { icon: 'house' },
      access: { read: () => true },
      fields: [
        {
          name: 'siteName',
          type: 'text',
          label: { en: 'Site name', th: 'ชื่อเว็บไซต์' },
          defaultValue: 'Easy CMS Blog',
          localized: true,
        },
        { name: 'tagline', type: 'text', label: { en: 'Tagline', th: 'คำโปรย' }, localized: true },
        // Links to posts or pages, each `{ relationTo, value }`.
        {
          name: 'featured',
          type: 'relationship',
          to: ['posts', 'pages'],
          hasMany: true,
          label: { en: 'Featured', th: 'แนะนำ' },
        },
      ],
    },
  ],
  // SEO fields on posts and the site, with a search preview and Generate buttons in the admin.
  // Form notifications: SMTP when SMTP_HOST is set, else printed in the server's log.
  email: process.env.SMTP_HOST ? smtp() : consoleEmail({ from: 'Easy CMS Blog <blog@localhost>' }),
  // Settings → Integrations: an account to connect from the admin. Plugins add their own
  // (Telegram, AI providers…); this one only checks the URL and keeps the token encrypted.
  integrations: [
    {
      id: 'status-webhook',
      label: { en: 'Status webhook', th: 'Webhook สถานะ' },
      category: 'automation',
      description: { en: 'Where the site reports its status', th: 'ที่ที่เว็บรายงานสถานะ' },
      kind: 'fields',
      fields: [
        { name: 'url', type: 'url', label: 'URL', required: true },
        { name: 'token', label: 'Token', secret: true, required: true },
      ],
      env: { token: 'STATUS_WEBHOOK_TOKEN' },
      test: ({ url }) => {
        try {
          return { ok: true, account: new URL(url ?? '').host }
        } catch {
          return { ok: false, message: 'Not a URL' }
        }
      },
    },
  ],
  plugins: [
    // Forms editors build in the admin (Forms), shown on the site with <easy-form>.
    formBuilderPlugin({ defaultTo: process.env.FORMS_TO ?? 'owner@localhost' }),
    // AI assistants (Claude, Cursor…) at /api/cms/mcp, with an API key.
    mcpPlugin(),
    // A GraphQL API at /api/cms/graphql (GraphiQL in the browser outside production).
    graphqlPlugin(),
    // Pages inside pages (About → Team): a tree in the admin, paths kept up to date.
    nestedDocsPlugin({ collections: ['pages'] }),
    // Telegram messages to admins when a form is sent or something fails (Settings →
    // Integrations).
    notifyPlugin(),
    // AI providers for the admin's AI features (Settings → Integrations, AI).
    aiPlugin(),
    // Backup destinations (Settings → Integrations → Backups): Google Drive and S3-compatible.
    backupsPlugin(),
    // Email providers (Settings → Integrations → Email): Resend, Postmark, Brevo or SMTP, chosen
    // in the admin instead of `email` above, with bounces kept off the list.
    emailPlugin({ providers: [...emailProviders, smtpProvider] }),
    // Social posts (Content): Share on a post writes one, sent to webhooks (Make, n8n…) set up in
    // Settings → Integrations.
    socialPlugin({
      collections: ['posts'],
      url: ({ doc, collection }) => {
        const path = pageURL(collection, doc, null)
        return path ? `${process.env.SITE_URL ?? 'http://localhost:3000'}${path}` : null
      },
    }),
    // Redirects under Settings in the admin; a post whose slug changes redirects from its old
    // address (served by the middleware in this example).
    // Pages redirect too, including the pages under one that moved.
    redirectsPlugin({
      collections: ['posts', 'pages'],
      url: ({ doc, collection, locale }) => pageURL(collection, doc, locale),
    }),
    seoPlugin({
      collections: ['posts', 'pages'],
      globals: ['site'],
      // Posts: "Title | Easy CMS Blog"; the site: its name.
      generateTitle: ({ doc, collection }) =>
        collection ? (doc.title ? `${doc.title} | Easy CMS Blog` : null) : (doc.siteName as string),
      generateDescription: ({ doc }) => doc.excerpt,
      generateImage: ({ doc }) => doc.cover,
      // A post's page (English at ?locale=en), for the search preview, the sitemap and
      // hreflang links. Posts without a slug have no page yet.
      generateURL: ({ doc, collection, locale }) =>
        collection ? pageURL(collection, doc, locale) : '/',
      // /llms.txt for AI assistants: a summary, then posts linked to their Markdown versions.
      llms: {
        description: 'A demo blog built with Easy CMS, in Thai and English.',
        markdownURL: ({ doc, collection }) =>
          collection === 'posts' && doc.slug ? `/posts/${doc.slug}.md` : null,
      },
      // Tell Bing and other IndexNow engines about published changes (public https sites only).
      ...(process.env.INDEXNOW_KEY ? { indexNow: { key: process.env.INDEXNOW_KEY } } : {}),
    }),
  ],
})
