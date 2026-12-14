# สร้าง CRM {#build-a-crm}

::: info หน้านี้สอนอะไร
สร้าง CRM เล็ก ๆ จาก config เปล่า: บริษัท ผู้ติดต่อ และดีลที่เดินตามขั้นตอนการขาย บอร์ดของ pipeline
sales ที่เห็นตัวเลขของตัวเอง และผู้จัดการที่เห็นทั้งหมด จากนั้นเพิ่มการโทร การประชุม และบันทึกในแต่ละดีลและผู้ติดต่อ
กับปุ่มส่งใบเสนอราคาทางอีเมล ไม่ต้องเขียนโค้ดนอก config ใช้เวลาประมาณ 40 นาที

**ควรอ่านก่อน:** [เริ่มใช้งาน](./getting-started) หรือไม่ต้องอ่านอะไรเลยถ้าทำตามใน [Studio](./studio)
ซึ่งมี CRM ที่เสร็จแล้วเป็น [template CRM](https://studio.easycms.dev/?template=crm)
:::

แต่ละขั้นเพิ่มโค้ดลงใน `easy-cms.config.ts` บันทึกแล้วหน้าแอดมินจะเปลี่ยนตาม (ใน Studio เปลี่ยนตามที่พิมพ์)
config ทั้งหมดอยู่[ท้ายหน้า](#the-whole-config)

## 1. บริษัท ผู้ติดต่อ และดีล {#1-companies-contacts-and-deals}

collection สามตัวที่เชื่อมกันด้วย relationship:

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

หน้าแอดมินมีรายการและฟอร์มของแต่ละ collection และตอนเลือกบริษัทในดีลจะค้นหาบริษัทให้

## 2. pipeline ที่ข้ามขั้นไม่ได้ {#2-a-pipeline-that-cant-skip-a-step}

ดีลเดินจาก lead → qualified → proposal → won หรือ lost ระหว่างทาง [state machine](./state-machines)
เพิ่ม field `stage` และปุ่มหนึ่งปุ่มต่อหนึ่ง transition นอกจากปุ่มเหล่านี้ไม่มีทางอื่นที่เปลี่ยน stage ได้:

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

ตอนนี้หน้าดีลมีปุ่ม **Qualify** และ **Lose** ส่วน **Propose** จะเป็นสีจางจนกว่าดีลจะมีมูลค่าและผู้ติดต่อ
แถบข้างวาดแผนภาพของ pipeline พร้อมบอกว่าดีลอยู่ตรงไหน

## 3. pipeline บนบอร์ด {#3-the-pipeline-on-a-board}

```ts
admin: { board: { groupBy: 'stage', fields: ['company', 'value'] } },
```

หน้ารายการดีลจะมี **Board** คอลัมน์ละหนึ่ง stage ลากการ์ดคือการทำ transition และวางการ์ดในคอลัมน์ที่ไม่มี
transition ไปถึงไม่ได้ ดู[บอร์ด](./admin#board)

## 4. เมนูตามงาน และแบรนด์ของคุณ {#4-a-menu-by-work-and-your-brand}

แอดมินของ CRM ไม่ควรเรียกทุกอย่างว่า "เนื้อหา" ตั้งชื่อกลุ่มตามงาน ย้ายคลังสื่อไปไว้ใต้ตั้งค่า
และใส่ชื่อกับสีของคุณ:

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

ตัวเลขบนแดชบอร์ดจะอยู่ใต้หัวข้อ **Sales** และ **Customers** และแท็บของเบราว์เซอร์เป็น "Northwind CRM"
ส่วนอื่น ๆ ดูที่[คำบนหน้าจอ](./admin#words)

## 5. sales และดีลของแต่ละคน {#5-salespeople-and-their-deals}

เพิ่ม role อีกสอง role นอกจาก admin และใส่เจ้าของให้ทุกดีล โดยค่าเริ่มต้นเป็นคนที่สร้าง:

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

`'$me'` คือผู้ใช้ที่กำลังดู view **Mine** อันเดียวจึงแสดงบอร์ดของ sales แต่ละคน
([ฉัน ตอนนี้ และวันนี้](./local-api#where-values))

## 6. แดชบอร์ดของแต่ละ role {#6-a-dashboard-for-each-role}

แดชบอร์ดบอกสิ่งที่แต่ละคนต้องรู้ก่อน รายการที่มี `roles` แสดงเฉพาะ role เหล่านั้น:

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

sales เห็นดีลที่ยังเปิดของตัวเองและดีลที่ใกล้ปิด ผู้จัดการเห็นมูลค่า pipeline (ฐานข้อมูลรวมให้)
และดีลที่ปิดได้เดือนนี้ คลิกตัวเลขแล้วเปิดดีลชุดนั้น ดู[แดชบอร์ด](./admin#dashboard)

## 7. sales เปิดมาเจอบอร์ด {#7-salespeople-start-on-the-board}

```ts
admin: {
  home: ({ user }) => (user.role === 'sales' ? '/collections/deals?board=1' : undefined),
},
```

หลัง login sales จะเจอ pipeline ทันที ส่วนเมนู Home ยังเปิดแดชบอร์ดได้เสมอ ใน Studio ใช้ **View as**
เพื่อดูแอดมินในฐานะแต่ละ role

## 8. การโทร การประชุม และบันทึก {#8-calls-meetings-and-notes}

สิ่งที่เกิดขึ้นกับลูกค้าควรอยู่ในหน้าของลูกค้าคนนั้น collection `activities` เก็บการโทร การประชุม บันทึก
หรืออีเมลแต่ละครั้ง ผูกกับดีล ผู้ติดต่อ หรือทั้งสองอย่าง แล้ว field [`join`](./fields#join) จะแสดงรายการเหล่านี้ในหน้าดีลและหน้าผู้ติดต่อ
โดยเรียงจากใหม่ไปเก่า join ไม่เก็บข้อมูลเอง ตัวเชื่อมคือ relationship ของ activity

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

หน้าดีลจะมีรายการ **Activities** ปุ่ม **Create Activity** เปิดแผงที่กรอกดีลไว้ให้แล้ว และเมื่อมีเกินสิบรายการ
ปุ่ม **See all** จะเปิดรายการ activities ที่กรองเฉพาะดีลนี้ `index: true` ทำให้แต่ละหน้า query ได้เร็ว
ส่วน `validate` ของ `deal` เห็นทั้งเอกสาร จึงปฏิเสธ activity ที่ไม่มีทั้งดีลและผู้ติดต่อ

## 9. ส่งใบเสนอราคา {#9-send-a-quote}

ดีลที่อยู่ในขั้น proposal จะมีปุ่ม **Send quote** ซึ่งถามข้อความ ส่งอีเมลถึงผู้ติดต่อของดีล แล้วบันทึกอีเมลนั้นเป็น activity
ปุ่มนี้เป็น [action](./actions) ไม่ใช่ `effect` ของ transition `propose` เพราะใบเสนอราคาอาจต้องส่งมากกว่าหนึ่งครั้ง
เช่น ส่งใหม่หลังคุยโทรศัพท์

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

- `when` แสดงปุ่มเฉพาะในขั้น proposal ถ้าไม่มีผู้ติดต่อ หรือผู้ติดต่อไม่มีอีเมล `disabled` จะทำให้ปุ่มเป็นสีเทาพร้อมบอกเหตุผล
  และ server จะปฏิเสธด้วยเหตุผลเดียวกันเมื่อเรียกผ่าน REST
- `run` ได้ดีลที่ depth 0 ค่า `doc.contact` จึงเป็น id ต้องอ่านผู้ติดต่อเอง activity ถูกสร้างในนามคนที่กดปุ่ม (`{ user }`)
- `cms.sendEmail()` เข้าคิวอีเมลไว้ และลองส่งใหม่ถ้าส่งไม่สำเร็จ

`consoleEmail()` พิมพ์อีเมลแต่ละฉบับลง log ของ server (ใน Studio คือ console) แทนการส่งจริง ถ้าจะส่งจริง
ให้ติดตั้ง `@easy-cms/email-smtp` แล้วใช้ `smtp()` โดยใส่ค่าของ server ไว้ใน `.env`:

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

ตัวเลือกทั้งหมด และผู้ให้บริการที่เลือกได้จากหน้าแอดมิน อยู่ใน [อีเมล](./email)

## config ทั้งหมด {#the-whole-config}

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

## ขั้นต่อไป {#next-steps}

- เริ่มโปรเจกต์จากเทมเพลตนี้: `npm create easy-cms@latest -- my-crm --template crm` แล้วรัน `npm run seed`
  เพื่อใส่ข้อมูลตัวอย่างและผู้ใช้ของแต่ละ role ([เริ่มใช้งาน](./getting-started#from-a-template))
  ถ้าแก้ใน [Studio](https://studio.easycms.dev/?template=crm) แล้ว ปุ่ม **Use in a project** จะให้คำสั่ง
  `npm create easy-cms@latest -- --from "…"` ที่มีสิ่งที่คุณแก้
- ส่งอีเมลหาทีมเมื่อปิดดีลได้: ใส่ `effect` ใน transition `win` ([State machine](./state-machines#effects))
- ขั้นตอนที่ยาวกว่านั้น (ตัดบัตร รอชำระ แล้วส่งของ): [Workflows](./workflows)
- อีกระบบหนึ่งในหมวดนี้: [สร้างระบบจองคิว](./build-a-booking-system)
