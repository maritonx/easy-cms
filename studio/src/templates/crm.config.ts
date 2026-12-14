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
