# Build a CRM

::: info What you'll learn
Build a small CRM from an empty config: companies, contacts and deals that move through a
pipeline, a board for it, salespeople who see their own numbers, and a manager who sees them all.
Then the calls, meetings and notes on each deal and contact, and a button that emails a quote.
No code outside the config, about 40 minutes.

**Before this page:** [Getting started](./getting-started), or nothing if you follow along in
[Studio](./studio), where the finished CRM is the [CRM template](https://studio.easycms.dev/?template=crm).
:::

Each step adds to `easy-cms.config.ts`; save it and the admin follows (in Studio, as you type).
The whole config is [at the end](#the-whole-config).

## 1. Companies, contacts and deals

Three collections, linked by relationships:

```ts [easy-cms.config.ts]
import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  db: sqlite({ url: 'file:./cms.db' }),
  collections: [
    {
      slug: 'companies',
      useAsTitle: 'name',
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'website', type: 'text' },
        { name: 'industry', type: 'select', options: ['retail', 'software', 'health', 'education'] },
      ],
    },
    {
      slug: 'contacts',
      useAsTitle: 'name',
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'email', type: 'email' },
        { name: 'company', type: 'relationship', to: 'companies' },
        { name: 'title', type: 'text' },
      ],
    },
    {
      slug: 'deals',
      useAsTitle: 'name',
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'company', type: 'relationship', to: 'companies', required: true },
        { name: 'contact', type: 'relationship', to: 'contacts' },
        { name: 'value', type: 'number', min: 0 },
        { name: 'closeDate', type: 'date' },
      ],
    },
  ],
})
```

The admin has a list and a form for each, and picking a company on a deal searches the companies.

## 2. A pipeline that can't skip a step

A deal goes lead → qualified → proposal → won, or lost on the way. A [state machine](./state-machines)
adds the `stage` field and one button per transition; nothing else changes the stage:

```ts
{
  slug: 'deals',
  // …fields
  stateMachine: {
    field: 'stage',
    initial: 'lead',
    states: {
      lead: {},
      qualified: {},
      proposal: { lock: ['value'] }, // the quoted value stays as quoted
      won: { lock: true, final: true },
      lost: {},
    },
    transitions: {
      qualify: { from: 'lead', to: 'qualified' },
      propose: { from: 'qualified', to: 'proposal', requires: ['value', 'contact'] },
      win: { from: 'proposal', to: 'won', confirm: true },
      lose: { from: ['lead', 'qualified', 'proposal'], to: 'lost', confirm: { danger: true } },
      reopen: { from: 'lost', to: 'lead' },
    },
  },
}
```

A deal's page now has **Qualify** and **Lose**; **Propose** is greyed out until the deal has a value
and a contact. The side panel draws the pipeline, with where the deal is.

## 3. The pipeline on a board

```ts
admin: { board: { groupBy: 'stage', fields: ['company', 'value'] } },
```

The deals list gets **Board**: a column per stage. Dragging a card makes the transition, and a card
won't drop where no transition leads. See [Board](./admin#board).

## 4. A menu by work, and your brand

A CRM's admin shouldn't say "Content". Name the groups after the work, put the media library
under Settings, and give the admin your name and colour:

```ts
admin: {
  brand: { name: 'Northwind CRM', color: '#1d4ed8' },
  nav: [
    { id: 'sales', label: { en: 'Sales', th: 'งานขาย' }, icon: 'briefcase', order: 0 },
    { id: 'customers', label: { en: 'Customers', th: 'ลูกค้า' }, icon: 'building', order: 1 },
  ],
},
collections: [
  { slug: 'companies', admin: { group: 'customers' }, /* … */ },
  { slug: 'contacts', admin: { group: 'customers' }, /* … */ },
  { slug: 'deals', admin: { group: 'sales', /* board */ }, /* … */ },
  { slug: 'media', admin: { group: 'settings' }, fields: [] },
],
```

The dashboard's numbers are headed **Sales** and **Customers**, and the browser tab says
"Northwind CRM". [Words on the screen](./admin#words) has the rest.

## 5. Salespeople and their deals

Two roles besides admin, and an owner on each deal, set to whoever makes it:

```ts
auth: { roles: ['admin', 'manager', 'sales'] },
// on deals:
fields: [
  // …
  { name: 'owner', type: 'relationship', to: 'users', admin: { position: 'sidebar' } },
],
hooks: {
  beforeChange: [
    ({ data, operation, user }) =>
      operation === 'create' && !data.owner && user ? { ...data, owner: user.id } : data,
  ],
},
admin: {
  // …
  views: [{ id: 'mine', label: 'Mine', where: { owner: { equals: '$me' } }, board: true }],
},
```

`'$me'` is the user looking, so one **Mine** view shows each salesperson their own board
([Me, now and today](./local-api#where-values)).

## 6. A dashboard for each role

The dashboard says what each person needs first. Entries with `roles` are for those roles only:

```ts
admin: {
  dashboard: [
    { type: 'stat', label: 'My open deals', collection: 'deals',
      where: { owner: { equals: '$me' }, stage: { not_in: ['won', 'lost'] } } },
    { type: 'stat', label: 'Pipeline value', collection: 'deals', sum: 'value',
      where: { stage: { not_in: ['won', 'lost'] } }, roles: ['admin', 'manager'] },
    { type: 'stat', label: 'Won this month', collection: 'deals',
      where: { stage: { equals: 'won' }, updatedAt: { gte: '$startOfMonth' } }, roles: ['admin', 'manager'] },
    { type: 'list', label: 'My deals, closing next', collection: 'deals',
      where: { owner: { equals: '$me' }, closeDate: { gte: '$today' } }, sort: 'closeDate',
      fields: ['company', 'closeDate', 'stage'], roles: ['sales'] },
    { panel: 'recent', roles: ['admin', 'manager'] },
    'collections',
  ],
},
```

A salesperson sees their open deals and what closes next; a manager, the pipeline's value (added
up by the database) and what was won this month. A number opens its deals. See
[The dashboard](./admin#dashboard).

## 7. Salespeople start on the board

```ts
admin: {
  home: ({ user }) => (user.role === 'sales' ? '/collections/deals?board=1' : undefined),
},
```

After signing in, salespeople land on the pipeline; the menu's Home still opens the dashboard.
In Studio, **View as** shows the admin as each role.

## 8. Calls, meetings and notes

What happened with a customer belongs on their page. An `activities` collection holds each call,
meeting, note or email, on a deal, a contact or both, and a [`join`](./fields#join) field lists
them on the deal's and the contact's pages, newest first. A join stores nothing: the activity's
relationship is the link.

```ts
const idOf = (value: unknown) =>
  value && typeof value === 'object' ? (value as { id: string | number }).id : value

// on contacts, and on deals with on: 'deal':
fields: [
  // …
  { name: 'activities', type: 'join', collection: 'activities', on: 'contact' },
],

// a collection of its own:
{
  slug: 'activities',
  useAsTitle: 'subject',
  labels: { singular: 'Activity', plural: 'Activities' },
  admin: { group: 'sales', icon: 'message-square' },
  fields: [
    {
      name: 'type',
      type: 'select',
      required: true,
      defaultValue: 'note',
      options: ['call', 'meeting', 'note', 'email'],
    },
    { name: 'subject', type: 'text', required: true },
    {
      name: 'deal',
      type: 'relationship',
      to: 'deals',
      index: true,
      validate: (value, { data }) =>
        value != null || data.contact != null || 'Choose a deal, a contact or both',
    },
    { name: 'contact', type: 'relationship', to: 'contacts', index: true },
    { name: 'notes', type: 'textarea' },
  ],
  hooks: {
    // An activity on a deal is its contact's too, so it shows on both pages.
    beforeChange: [
      async ({ data, cms }) => {
        if (!data.deal || data.contact) return data
        const deal = await cms.findById('deals', idOf(data.deal) as string | number)
        return deal?.contact ? { ...data, contact: idOf(deal.contact) } : data
      },
    ],
  },
},
```

A deal's page now lists its activities under **Activities**. **Create Activity** opens a panel with
the deal filled in, and **See all** opens the activities list filtered to the deal once there are
more than ten. `index: true` keeps each page's query fast. The `validate` on `deal` sees the whole
document, so an activity saved with neither a deal nor a contact is refused.

## 9. Send a quote

A deal in proposal gets a **Send quote** button: it asks for a message, emails it to the deal's
contact and logs the email as an activity. It is an [action](./actions), not an `effect` of the
`propose` transition, because a quote may go more than once, e.g. after a call.

```ts
import { ActionError, consoleEmail, defineConfig, type EasyCMS } from '@easy-cms/core'

/** Who a deal's quote goes to: its contact, or why it can't go. */
async function quoteTo(cms: EasyCMS, deal: Record<string, unknown>) {
  if (!deal.contact) return 'Add a contact to send the quote to'
  const contact = await cms.findById('contacts', idOf(deal.contact) as string | number)
  if (!contact?.email) return `${contact?.name ?? 'The contact'} has no email address`
  return contact as { id: string | number; name: string; email: string }
}

export default defineConfig({
  // Emails are printed in the server's log: send them with smtp() from @easy-cms/email-smtp.
  email: consoleEmail(),
  collections: [
    {
      slug: 'deals',
      // …
      actions: [
        {
          name: 'send-quote',
          label: 'Send quote',
          on: ['document'],
          primary: true,
          when: ({ doc }) => doc.stage === 'proposal',
          disabled: async ({ doc, cms }) => {
            const to = await quoteTo(cms, doc)
            return typeof to === 'string' ? to : false
          },
          fields: [{ name: 'message', type: 'textarea', required: true }],
          confirm: { text: "Emails the quote to the deal's contact and logs it in its activities." },
          run: async ({ doc, cms, input, user }) => {
            const contact = await quoteTo(cms, doc)
            if (typeof contact === 'string') throw new ActionError(contact)
            const message = String(input.message)
            await cms.sendEmail({ to: contact.email, subject: `Quote: ${doc.name}`, text: message })
            await cms.create(
              'activities',
              { type: 'email', subject: `Quote sent: ${doc.name}`, deal: doc.id, contact: contact.id, notes: message },
              { user },
            )
            return { message: `Quote sent to ${contact.name}` }
          },
        },
      ],
    },
  ],
})
```

- `when` shows the button only in proposal. Without a contact, or when the contact has no email,
  `disabled` greys it out and says why; the server refuses it with the same reason over REST.
- `run` gets the deal at depth 0: `doc.contact` is an id, so it reads the contact. The activity is
  made as the person who pressed the button (`{ user }`).
- `cms.sendEmail()` queues the email and retries it if sending fails.

`consoleEmail()` prints each email in the server's log (in Studio, its console) instead of sending
it. To send for real, install `@easy-cms/email-smtp` and use `smtp()` with your server's settings
in `.env`:

```ts
import { smtp } from '@easy-cms/email-smtp'

email: process.env.SMTP_HOST ? smtp({ from: 'Northwind Sales <sales@example.com>' }) : consoleEmail(),
```

```bash [.env]
SMTP_HOST=smtp.resend.com
SMTP_PORT=465
SMTP_USER=resend
SMTP_PASSWORD=re_…
```

[Email](./email) has the options, and providers you can pick in the admin instead.

## The whole config {#the-whole-config}

::: details easy-cms.config.ts

<!-- template: crm -->
```ts
import { ActionError, consoleEmail, defineConfig, type EasyCMS } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

// A small CRM: companies, the people in them, and deals moving through a pipeline (a state
// machine, on a board), with the calls, meetings, notes and emails on each. A deal in proposal
// emails its quote to its contact. Salespeople open on the board and see their own numbers;
// managers see the whole pipeline. View the admin as each role with "View as".

const idOf = (value: unknown) =>
  value && typeof value === 'object' ? (value as { id: string | number }).id : value

/** Who a deal's quote goes to: its contact, or why it can't go. */
async function quoteTo(cms: EasyCMS, deal: Record<string, unknown>) {
  if (!deal.contact) return 'Add a contact to send the quote to'
  const contact = await cms.findById('contacts', idOf(deal.contact) as string | number)
  if (!contact?.email) return `${contact?.name ?? 'The contact'} has no email address`
  return contact as { id: string | number; name: string; email: string }
}

export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  db: sqlite({ url: 'file:./cms.db' }),
  // Emails are printed in the server's log: send them with smtp() from @easy-cms/email-smtp.
  email: consoleEmail(),
  auth: { roles: ['admin', 'manager', 'sales'] },
  admin: {
    brand: { name: 'Northwind CRM', color: '#1d4ed8' },
    // The menu by work, not "Content"; the media library under Settings.
    nav: [
      { id: 'sales', label: { en: 'Sales', th: 'งานขาย' }, icon: 'briefcase', order: 0 },
      { id: 'customers', label: { en: 'Customers', th: 'ลูกค้า' }, icon: 'building', order: 1 },
    ],
    dashboard: [
      {
        type: 'stat',
        label: { en: 'My open deals', th: 'ดีลของฉันที่ยังเปิด' },
        collection: 'deals',
        where: { owner: { equals: '$me' }, stage: { not_in: ['won', 'lost'] } },
      },
      {
        type: 'stat',
        label: { en: 'Pipeline value', th: 'มูลค่า pipeline' },
        collection: 'deals',
        sum: 'value',
        where: { stage: { not_in: ['won', 'lost'] } },
        roles: ['admin', 'manager'],
      },
      {
        type: 'stat',
        label: { en: 'Won this month', th: 'ปิดได้เดือนนี้' },
        collection: 'deals',
        where: { stage: { equals: 'won' }, updatedAt: { gte: '$startOfMonth' } },
        roles: ['admin', 'manager'],
      },
      {
        type: 'list',
        label: { en: 'My deals, closing next', th: 'ดีลของฉันที่ใกล้ปิด' },
        collection: 'deals',
        where: { owner: { equals: '$me' }, closeDate: { gte: '$today' } },
        sort: 'closeDate',
        fields: ['company', 'closeDate', 'stage'],
        roles: ['sales'],
      },
      {
        type: 'list',
        label: { en: 'Closing next', th: 'ใกล้ปิด' },
        collection: 'deals',
        where: { closeDate: { gte: '$today' } },
        sort: 'closeDate',
        fields: ['company', 'owner', 'closeDate', 'stage'],
        roles: ['admin', 'manager'],
      },
      { panel: 'recent', roles: ['admin', 'manager'] },
      'collections',
    ],
    // Salespeople start on the pipeline itself.
    home: ({ user }) => (user.role === 'sales' ? '/collections/deals?board=1' : undefined),
  },
  collections: [
    {
      slug: 'companies',
      useAsTitle: 'name',
      admin: { group: 'customers', icon: 'building' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'website', type: 'text' },
        {
          name: 'industry',
          type: 'select',
          options: ['retail', 'software', 'health', 'education'],
        },
      ],
    },
    {
      slug: 'contacts',
      useAsTitle: 'name',
      admin: { group: 'customers', icon: 'users' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'email', type: 'email' },
        { name: 'company', type: 'relationship', to: 'companies' },
        { name: 'title', type: 'text' },
        // Their calls, meetings, notes and emails, newest first: stored on the activities.
        { name: 'activities', type: 'join', collection: 'activities', on: 'contact' },
      ],
    },
    {
      slug: 'deals',
      useAsTitle: 'name',
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'company', type: 'relationship', to: 'companies', required: true },
        { name: 'contact', type: 'relationship', to: 'contacts' },
        { name: 'value', type: 'number', min: 0 },
        { name: 'closeDate', type: 'date' },
        { name: 'owner', type: 'relationship', to: 'users', admin: { position: 'sidebar' } },
        { name: 'activities', type: 'join', collection: 'activities', on: 'deal' },
      ],
      hooks: {
        // A new deal is its maker's unless they pick someone.
        beforeChange: [
          ({ data, operation, user }) =>
            operation === 'create' && !data.owner && user ? { ...data, owner: user.id } : data,
        ],
      },
      // The pipeline: a stage changes only by these transitions (a button each in the admin).
      stateMachine: {
        field: 'stage',
        initial: 'lead',
        states: {
          lead: {},
          qualified: {},
          proposal: { lock: ['value'] },
          won: { lock: true, final: true },
          lost: {},
        },
        transitions: {
          qualify: { from: 'lead', to: 'qualified' },
          propose: { from: 'qualified', to: 'proposal', requires: ['value', 'contact'] },
          win: { from: 'proposal', to: 'won', confirm: true },
          lose: { from: ['lead', 'qualified', 'proposal'], to: 'lost', confirm: { danger: true } },
          reopen: { from: 'lost', to: 'lead' },
        },
      },
      actions: [
        {
          // Not an effect of `propose`: a quote may be sent again, e.g. after a call.
          name: 'send-quote',
          label: { en: 'Send quote', th: 'ส่งใบเสนอราคา' },
          on: ['document'],
          primary: true,
          when: ({ doc }) => doc.stage === 'proposal',
          disabled: async ({ doc, cms }) => {
            const to = await quoteTo(cms, doc)
            return typeof to === 'string' ? to : false
          },
          fields: [
            {
              name: 'message',
              type: 'textarea',
              required: true,
              label: { en: 'Message', th: 'ข้อความ' },
            },
          ],
          confirm: {
            text: {
              en: "Emails the quote to the deal's contact and logs it in its activities.",
              th: 'ส่งใบเสนอราคาทางอีเมลถึงผู้ติดต่อของดีล และบันทึกไว้ในกิจกรรม',
            },
          },
          run: async ({ doc, cms, input, user }) => {
            const contact = await quoteTo(cms, doc)
            if (typeof contact === 'string') throw new ActionError(contact)
            const message = String(input.message)
            await cms.sendEmail({ to: contact.email, subject: `Quote: ${doc.name}`, text: message })
            await cms.create(
              'activities',
              {
                type: 'email',
                subject: `Quote sent: ${doc.name}`,
                deal: doc.id,
                contact: contact.id,
                notes: message,
              },
              { user },
            )
            return { message: `Quote sent to ${contact.name}` }
          },
        },
      ],
      admin: {
        group: 'sales',
        icon: 'briefcase',
        board: { groupBy: 'stage', fields: ['company', 'value', 'owner'] },
        views: [
          {
            id: 'mine',
            label: { en: 'Mine', th: 'ของฉัน' },
            where: { owner: { equals: '$me' } },
            board: true,
          },
        ],
      },
    },
    {
      // A call, meeting, note or email: on a deal, a contact or both, and listed on their pages.
      slug: 'activities',
      useAsTitle: 'subject',
      labels: {
        singular: { en: 'Activity', th: 'กิจกรรม' },
        plural: { en: 'Activities', th: 'กิจกรรม' },
      },
      admin: { group: 'sales', icon: 'message-square' },
      fields: [
        {
          name: 'type',
          type: 'select',
          required: true,
          defaultValue: 'note',
          options: [
            { value: 'call', label: { en: 'Call', th: 'โทร' } },
            { value: 'meeting', label: { en: 'Meeting', th: 'ประชุม' } },
            { value: 'note', label: { en: 'Note', th: 'บันทึก' } },
            { value: 'email', label: { en: 'Email', th: 'อีเมล' } },
          ],
        },
        { name: 'subject', type: 'text', required: true },
        {
          name: 'deal',
          type: 'relationship',
          to: 'deals',
          index: true,
          validate: (value, { data }) =>
            value != null || data.contact != null || 'Choose a deal, a contact or both',
        },
        { name: 'contact', type: 'relationship', to: 'contacts', index: true },
        { name: 'notes', type: 'textarea' },
      ],
      hooks: {
        // An activity on a deal is its contact's too, so it shows on both pages.
        beforeChange: [
          async ({ data, cms }) => {
            if (!data.deal || data.contact) return data
            const deal = await cms.findById('deals', idOf(data.deal) as string | number)
            return deal?.contact ? { ...data, contact: idOf(deal.contact) } : data
          },
        ],
      },
    },
    // The media library: under Settings, where a CRM keeps it.
    { slug: 'media', admin: { group: 'settings' }, fields: [] },
  ],
})
```

:::

## Next steps

- Start a project from it: `npm create easy-cms@latest -- my-crm --template crm`, then `npm run seed`
  for the sample data and a user per role ([Getting started](./getting-started#from-a-template)).
  After changing it in [Studio](https://studio.easycms.dev/?template=crm), **Use in a project** gives
  `npm create easy-cms@latest -- --from "…"` with your changes.
- Email the team when a deal is won: an `effect` on the `win` transition ([State machines](./state-machines#effects)).
- A longer process (charge, wait for payment, ship): [Workflows](./workflows).
- The other system of this section: [Build a booking system](./build-a-booking-system).
