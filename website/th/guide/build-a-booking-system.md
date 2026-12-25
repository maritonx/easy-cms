# สร้างระบบจองคิว {#build-a-booking-system}

::: info หน้านี้สอนอะไร
สร้างระบบหลังบ้านของร้านเสริมสวยหรือคลินิกจาก config เปล่า: บริการ พนักงาน และการจองที่ใครก็จองได้แต่เฉพาะพนักงานที่เห็น
การจองที่เดินจากขอจอง → ยืนยัน → เสร็จ เวลาของพนักงานที่สองการจองใช้ร่วมกันไม่ได้ ปฏิทินตามเวลาของร้าน
และเคาน์เตอร์ต้อนรับที่เปิดมาเจอคิววันนี้ ใช้เวลาประมาณ 45 นาที

**ควรอ่านก่อน:** [เริ่มใช้งาน](./getting-started) หรือไม่ต้องอ่านอะไรเลยถ้าทำตามใน [Studio](./studio)
ซึ่งมีระบบที่เสร็จแล้วเป็น [template Booking](https://studio.easycms.dev/?template=booking)
:::

แต่ละขั้นเพิ่มโค้ดลงใน `easy-cms.config.ts` บันทึกแล้วหน้าแอดมินจะเปลี่ยนตาม (ใน Studio เปลี่ยนตามที่พิมพ์)
config ทั้งหมดอยู่[ท้ายหน้า](#the-whole-config)

## 1. บริการ พนักงาน และการจอง {#1-services-staff-and-bookings}

```ts [easy-cms.config.ts]
import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  db: sqlite({ url: 'file:./cms.db' }),
  collections: [
    {
      slug: 'services',
      useAsTitle: 'name',
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'minutes', type: 'number', required: true, min: 15 },
        { name: 'price', type: 'number', min: 0 },
      ],
    },
    {
      slug: 'staff',
      useAsTitle: 'name',
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'services', type: 'relationship', to: 'services', hasMany: true },
      ],
    },
    {
      slug: 'bookings',
      useAsTitle: 'customer',
      fields: [
        { name: 'customer', type: 'text', required: true },
        { name: 'phone', type: 'text', required: true },
        { name: 'service', type: 'relationship', to: 'services', required: true },
        { name: 'staff', type: 'relationship', to: 'staff' },
        { name: 'startsAt', type: 'date', required: true },
        { name: 'notes', type: 'textarea' },
      ],
    },
  ],
})
```

การจองยังไม่มี field สถานะ ขั้นที่ 3 จะเพิ่มให้

## 2. ใครก็จองได้ แต่เฉพาะพนักงานที่เห็นการจอง {#2-anyone-may-book-only-staff-see-the-bookings}

ฟอร์มจองบนเว็บสร้างการจองได้โดยไม่ต้อง login และแสดงบริการกับพนักงานให้เลือก ส่วนตัวการจองเห็นได้เฉพาะพนักงานที่ login แล้ว:

```ts
{ slug: 'services', access: { read: () => true }, /* … */ },
{ slug: 'staff', access: { read: () => true }, /* … */ },
{
  slug: 'bookings',
  access: { create: () => true, read: ({ user }) => !!user },
  // …
},
```

ฟอร์มส่งไปที่ `POST /api/cms/bookings` ([REST API](./rest-api)) ดู[กำหนดสิทธิ์](./access-control)

## 3. ขอจอง ยืนยัน เสร็จ {#3-requested-confirmed-done}

การจองเริ่มจากคำขอ เคาน์เตอร์ต้อนรับยืนยันพร้อมเลือกพนักงาน กดเสร็จหลังลูกค้ามาใช้บริการ หรือยกเลิก
[state machine](./state-machines) เพิ่ม field `status` และปุ่มหนึ่งปุ่มต่อหนึ่ง transition นอกจากปุ่มเหล่านี้ไม่มีทางอื่นที่เปลี่ยนสถานะได้:

```ts
const frontDesk = ({ user }: { user: { role?: unknown } | null }) =>
  user?.role === 'admin' || user?.role === 'reception'

// on bookings:
stateMachine: {
  field: 'status',
  initial: 'requested',
  states: {
    requested: {},
    confirmed: { lock: ['startsAt', 'staff', 'service'] },
    done: { lock: true, final: true },
    cancelled: { lock: true, final: true },
  },
  transitions: {
    confirm: { from: 'requested', to: 'confirmed', requires: ['staff'], access: frontDesk },
    complete: { from: 'confirmed', to: 'done', access: frontDesk },
    cancel: {
      from: ['requested', 'confirmed'],
      to: 'cancelled',
      access: frontDesk,
      confirm: { danger: true },
      fields: [{ name: 'reason', type: 'text' }],
    },
  },
},
```

คำขอมีปุ่ม **Confirm** ซึ่งเป็นสีจางจนกว่าจะเลือกพนักงาน และปุ่ม **Cancel** สีแดงที่ถามเหตุผล (เก็บไว้ในประวัติของการจอง)
เมื่อยืนยันแล้ว เวลา พนักงาน และบริการจะแก้ไม่ได้ ถ้าจะเลื่อนให้ยกเลิกแล้วจองใหม่ `frontDesk` คือ role `reception`
ในขั้นที่ 8 และแอดมิน

## 4. การจองจบเมื่อไร {#4-when-a-booking-ends}

การจองใช้เวลาเท่ากับบริการ [computed field](./computed-fields) คำนวณเวลาจบทุกครั้งที่บันทึกแล้วเก็บไว้
ปฏิทินจึงวาดได้และรายการเรียงตามเวลาจบได้:

```ts
const endOf = async (cms: EasyCMS, startsAt: unknown, service: unknown) => {
  if (!startsAt || !service) return null
  const found = await cms.findById('services', service as string | number)
  const minutes = Number(found?.minutes ?? 0)
  return new Date(new Date(String(startsAt)).getTime() + minutes * 60_000).toISOString()
}

// on bookings, after startsAt:
{
  name: 'endsAt',
  type: 'date',
  computed: {
    mode: 'stored',
    deps: ['startsAt', 'service'],
    compute: ({ data, cms }) => endOf(cms, data.startsAt, data.service),
  },
},
```

ขั้นต่อไปนับเวลาเป็นช่องละ 15 นาที การจองจึงต้องเริ่มตรงช่อง และบริการต้องยาวเป็นจำนวนช่องเต็ม:

```ts
const SLOT = 15 * 60_000
// startsAt:
validate: (value) =>
  value == null ||
  new Date(value).getTime() % SLOT === 0 ||
  'Start on the quarter hour (:00, :15, :30 or :45)',
// a service's minutes:
validate: (value) => value == null || value % 15 === 0 || 'Use a multiple of 15 minutes',
```

## 5. ไม่มีสองคิวในเวลาเดียวกัน {#5-no-two-bookings-at-once}

พนักงานต้อนรับสองคนอาจกดยืนยันสองการจองของพนักงานคนเดียวกันในเวลาเดียวกัน การค้นหาคิวที่ทับกันก่อนบันทึกกันเรื่องนี้ไม่ได้
เพราะทั้งสองคนค้นแล้วไม่เจอทั้งคู่ แล้วก็บันทึกทั้งคู่ แต่ unique index กันได้ เพราะฐานข้อมูลตรวจทุกครั้งที่เขียน
การยืนยันจึงเขียนแถวละ 15 นาทีของการจองลงใน collection ของมันเอง ซึ่งไม่ซ้ำกันภายในพนักงานแต่ละคน:

```ts
{
  // The time confirmed bookings hold, a row per 15 minutes: no menu entry, no API.
  slug: 'slot-holds',
  access: { read: () => false, create: () => false, update: () => false, delete: () => false },
  admin: { group: false },
  fields: [
    { name: 'booking', type: 'relationship', to: 'bookings', required: true },
    { name: 'staff', type: 'relationship', to: 'staff', required: true },
    { name: 'block', type: 'number', required: true, unique: true, uniqueWithin: 'staff' },
  ],
},
```

`block` คือเลขของช่อง นับจากปี 1970 เวลา 10:00–10:45 คือสามช่อง `before` ของ transition ทำงานใน
[transaction](./local-api#transactions) ของมัน เมื่อช่องใดช่องหนึ่งมีคนจองแล้ว แถวที่เขียนไปแล้วและการเปลี่ยนสถานะจะถูกยกเลิกพร้อมกัน
และพนักงานต้อนรับจะเห็นเหตุผล:

```ts
const slotOf = (date: unknown) => Math.floor(new Date(String(date)).getTime() / SLOT)

async function holdSlots(cms: EasyCMS, booking: Record<string, unknown>) {
  try {
    for (let block = slotOf(booking.startsAt); block < slotOf(booking.endsAt); block++)
      await cms.create('slot-holds', { booking: booking.id, staff: booking.staff, block })
  } catch (error) {
    const taken = error instanceof ValidationError && error.errors.some((e) => e.field === 'block')
    throw taken ? new ActionError('This time is already booked for this staff member') : error
  }
}

async function freeSlots(cms: EasyCMS, booking: unknown) {
  const holds = await cms.find('slot-holds', { where: { booking: { equals: booking } }, limit: 1000 })
  for (const hold of holds.docs) await cms.delete('slot-holds', hold.id)
}

// the transitions:
confirm: { /* … */ before: async ({ doc, cms }) => { await holdSlots(cms, doc); return undefined } },
cancel: { /* … */ before: async ({ doc, cms }) => { await freeSlots(cms, doc.id); return undefined } },
```

ในสองการยืนยันที่ทับกัน จะสำเร็จแค่ตัวเดียว อีกตัวยังเป็นคำขออยู่ การยกเลิกคืนเวลา และการลบการจองก็คืนเวลาเช่นกัน
([hook](./hooks) `afterDelete`)

คำขอที่ขอเวลาที่มีคนจองไว้แล้วถูกปฏิเสธได้ทันที ลูกค้าจะได้เลือกเวลาอื่น การตรวจนี้เป็นแค่คำเตือน
สองคำขออาจยังทับกันได้ และการยืนยันตัวหนึ่งจะกันอีกตัวไว้เอง

```ts
hooks: {
  beforeChange: [
    async ({ data, cms, slug }) => {
      if (data.status !== 'requested' || !data.staff || !data.endsAt) return data
      const held = await cms.count('slot-holds', {
        where: {
          staff: { equals: data.staff },
          block: { gte: slotOf(data.startsAt), lt: slotOf(data.endsAt) },
        },
        max: 1,
      })
      if (held > 0)
        throw new ValidationError(slug, [
          { field: 'startsAt', message: 'This time is already booked for this staff member' },
        ])
      return data
    },
  ],
  afterDelete: [({ id, cms }) => freeSlots(cms, id)],
},
```

template ยังกันเวลาของการจองที่บันทึกเป็น confirmed ตั้งแต่แรก เช่นข้อมูลตัวอย่างหรือข้อมูลที่ import มา
(hook `afterChange` ดู[config ทั้งหมด](#the-whole-config))

## 6. ปฏิทินตามเวลาของร้าน {#6-a-calendar-in-the-salons-time}

```ts
timeZone: 'Asia/Bangkok',
// on bookings:
admin: { calendar: { start: 'startsAt', end: 'endsAt', color: 'status' } },
```

หน้ารายการการจองจะมี **Calendar** แบบเดือน สัปดาห์ วัน และ agenda แต่ละการจองยาวเท่าบริการและแยกสีตาม status
เมื่อตั้ง `timeZone` การจองเวลา 10:00 จะเป็น 10:00 สำหรับทุกคนไม่ว่าเบราว์เซอร์อยู่เขตไหน และ "วันนี้" ในขั้นต่อไปคือวันนี้ของร้าน
ลากคำขอไปเวลาอื่นได้ ซึ่งบันทึกเหมือนในหน้าแก้ไข ส่วนการจองที่ยืนยันแล้วจะอยู่ที่เดิม ดู[ปฏิทิน](./admin#calendar)

## 7. เมนูตามงาน และแบรนด์ของคุณ {#7-a-menu-by-work-and-your-brand}

```ts
admin: {
  brand: { name: 'Lotus Salon', color: '#9d174d' },
  nav: [
    { id: 'bookings', label: { en: 'Bookings', th: 'การจอง' }, icon: 'calendar-days', order: 0 },
    { id: 'salon', label: { en: 'Services & staff', th: 'บริการและพนักงาน' }, icon: 'store', order: 1 },
  ],
},
collections: [
  { slug: 'services', admin: { group: 'salon' }, /* … */ },
  { slug: 'staff', admin: { group: 'salon' }, /* … */ },
  { slug: 'bookings', admin: { group: 'bookings', /* calendar */ }, /* … */ },
  { slug: 'media', admin: { group: 'settings' }, fields: [] },
],
```

## 8. role ของเคาน์เตอร์ต้อนรับ {#8-a-role-for-the-front-desk}

```ts
auth: { roles: ['admin', 'reception'] },
// on bookings:
admin: {
  // …
  views: [{
    id: 'to-confirm', label: 'To confirm', sort: 'startsAt',
    where: { status: { equals: 'requested' }, startsAt: { gte: '$today' } },
  }],
},
```

`'$today'` คือเที่ยงคืนต้นวันนี้ตาม `timeZone` view **To confirm** จึงหมายถึงคำขอที่ยังไม่ถึงเวลาเสมอ
([ฉัน ตอนนี้ และวันนี้](./local-api#where-values))

## 9. วันนี้บนแดชบอร์ด {#9-today-on-the-dashboard}

```ts
admin: {
  dashboard: [
    { type: 'stat', label: 'To confirm', collection: 'bookings',
      where: { status: { equals: 'requested' }, startsAt: { gte: '$today' } } },
    { type: 'stat', label: 'Coming up', collection: 'bookings',
      where: { startsAt: { gte: '$today' }, status: { not_in: ['cancelled'] } } },
    { type: 'stat', label: 'Done this month', collection: 'bookings',
      where: { status: { equals: 'done' }, startsAt: { gte: '$startOfMonth' } }, roles: ['admin'] },
    { type: 'list', label: 'Queue from today', collection: 'bookings',
      where: { startsAt: { gte: '$today' }, status: { not_in: ['cancelled'] } },
      sort: 'startsAt', limit: 8, fields: ['startsAt', 'service', 'staff', 'status'], width: 'full' },
    { panel: 'recent', roles: ['admin'] },
    'collections',
  ],
},
```

เคาน์เตอร์ต้อนรับเห็นคำขอที่ต้องยืนยันและคิวตั้งแต่วันนี้เรียงจากเร็วสุด เจ้าของร้านเห็นการจองที่เสร็จในเดือนนี้เพิ่ม
คลิกตัวเลขแล้วเปิดการจองชุดนั้น ดู[แดชบอร์ด](./admin#dashboard)

## 10. เคาน์เตอร์ต้อนรับเปิดมาเจอวันนี้ {#10-the-front-desk-starts-on-today}

```ts
admin: {
  home: ({ user }) =>
    user.role === 'reception' ? '/collections/bookings?calendar=day' : undefined,
},
```

หลัง login พนักงานต้อนรับจะเจอปฏิทินของวันนี้ทันที ส่วนเมนู Home ยังเปิดแดชบอร์ดได้เสมอ ใน Studio ใช้
**View as** เพื่อดูแอดมินในฐานะแต่ละ role

## config ทั้งหมด {#the-whole-config}

::: details easy-cms.config.ts

<!-- template: booking -->
```ts
import { ActionError, defineConfig, type EasyCMS, ValidationError } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

// Bookings for a clinic or salon: services with a length and price, staff, and bookings.
// Anyone may book; only signed-in staff see the bookings. A booking moves from requested to
// confirmed to done (or cancelled), and confirming holds the staff member's time, so two
// bookings never overlap. The front desk opens on today's calendar; view the admin as each
// role with "View as".

/** Times are booked in slots of 15 minutes: a slot's number counts them from 1970. */
const SLOT = 15 * 60_000
const slotOf = (date: unknown) => Math.floor(new Date(String(date)).getTime() / SLOT)
const idOf = (value: unknown) =>
  value && typeof value === 'object' ? (value as { id: string | number }).id : value

/** When a booking ends: its start plus its service's minutes. */
async function endOf(cms: EasyCMS, startsAt: unknown, service: unknown) {
  if (!startsAt || !service) return null
  const found = await cms.findById('services', idOf(service) as string | number)
  const minutes = Number(found?.minutes ?? 0)
  return new Date(new Date(String(startsAt)).getTime() + minutes * 60_000).toISOString()
}

/** Gives a booking's time back. */
async function freeSlots(cms: EasyCMS, booking: unknown) {
  const holds = await cms.find('slot-holds', {
    where: { booking: { equals: booking } },
    limit: 1000,
  })
  for (const hold of holds.docs) await cms.delete('slot-holds', hold.id)
}

/**
 * Holds a confirmed booking's time: a row per slot, which `slot-holds` keeps unique per staff
 * member. In a transition's transaction, a slot already held stops the whole confirm.
 */
async function holdSlots(cms: EasyCMS, booking: Record<string, unknown>) {
  const end = booking.endsAt ?? (await endOf(cms, booking.startsAt, booking.service))
  try {
    for (let block = slotOf(booking.startsAt); block < slotOf(end); block++)
      await cms.create('slot-holds', { booking: booking.id, staff: idOf(booking.staff), block })
  } catch (error) {
    const taken = error instanceof ValidationError && error.errors.some((e) => e.field === 'block')
    throw taken ? new ActionError('This time is already booked for this staff member') : error
  }
}

const frontDesk = ({ user }: { user: { role?: unknown } | null }) =>
  user?.role === 'admin' || user?.role === 'reception'

export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  db: sqlite({ url: 'file:./cms.db' }),
  // The hooks below hold and free a booking's time before the save answers, not after it.
  outbox: false,
  timeZone: 'Asia/Bangkok',
  auth: { roles: ['admin', 'reception'] },
  admin: {
    brand: { name: 'Lotus Salon', color: '#9d174d' },
    nav: [
      { id: 'bookings', label: { en: 'Bookings', th: 'การจอง' }, icon: 'calendar-days', order: 0 },
      {
        id: 'salon',
        label: { en: 'Services & staff', th: 'บริการและพนักงาน' },
        icon: 'store',
        order: 1,
      },
    ],
    dashboard: [
      {
        type: 'stat',
        label: { en: 'To confirm', th: 'รอยืนยัน' },
        collection: 'bookings',
        where: { status: { equals: 'requested' }, startsAt: { gte: '$today' } },
      },
      {
        type: 'stat',
        label: { en: 'Coming up', th: 'ตั้งแต่วันนี้' },
        collection: 'bookings',
        where: { startsAt: { gte: '$today' }, status: { not_in: ['cancelled'] } },
      },
      {
        type: 'stat',
        label: { en: 'Done this month', th: 'เสร็จเดือนนี้' },
        collection: 'bookings',
        where: { status: { equals: 'done' }, startsAt: { gte: '$startOfMonth' } },
        roles: ['admin'],
      },
      {
        type: 'list',
        label: { en: 'Queue from today', th: 'คิวตั้งแต่วันนี้' },
        collection: 'bookings',
        where: { startsAt: { gte: '$today' }, status: { not_in: ['cancelled'] } },
        sort: 'startsAt',
        limit: 8,
        fields: ['startsAt', 'service', 'staff', 'status'],
        width: 'full',
      },
      { panel: 'recent', roles: ['admin'] },
      'collections',
    ],
    // The front desk starts on today's bookings.
    home: ({ user }) =>
      user.role === 'reception' ? '/collections/bookings?calendar=day' : undefined,
  },
  collections: [
    {
      slug: 'services',
      useAsTitle: 'name',
      access: { read: () => true },
      admin: { group: 'salon', icon: 'star' },
      fields: [
        { name: 'name', type: 'text', required: true },
        {
          name: 'minutes',
          type: 'number',
          required: true,
          min: 15,
          validate: (value) => value == null || value % 15 === 0 || 'Use a multiple of 15 minutes',
        },
        { name: 'price', type: 'number', min: 0 },
      ],
    },
    {
      slug: 'staff',
      useAsTitle: 'name',
      access: { read: () => true },
      admin: { group: 'salon', icon: 'users' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'services', type: 'relationship', to: 'services', hasMany: true },
      ],
    },
    {
      slug: 'bookings',
      useAsTitle: 'customer',
      access: {
        // The booking form on the site creates them; only staff read them.
        create: () => true,
        read: ({ user }) => !!user,
      },
      admin: {
        group: 'bookings',
        icon: 'calendar',
        calendar: { start: 'startsAt', end: 'endsAt', color: 'status' },
        views: [
          {
            id: 'to-confirm',
            label: { en: 'To confirm', th: 'รอยืนยัน' },
            where: { status: { equals: 'requested' }, startsAt: { gte: '$today' } },
            sort: 'startsAt',
          },
        ],
      },
      fields: [
        { name: 'customer', type: 'text', required: true },
        { name: 'phone', type: 'text', required: true },
        { name: 'service', type: 'relationship', to: 'services', required: true },
        { name: 'staff', type: 'relationship', to: 'staff' },
        {
          name: 'startsAt',
          type: 'date',
          required: true,
          validate: (value) =>
            value == null ||
            new Date(value).getTime() % SLOT === 0 ||
            'Start on the quarter hour (:00, :15, :30 or :45)',
        },
        {
          name: 'endsAt',
          type: 'date',
          computed: {
            mode: 'stored',
            deps: ['startsAt', 'service'],
            compute: ({ data, cms }) => endOf(cms, data.startsAt, data.service),
          },
        },
        { name: 'notes', type: 'textarea' },
      ],
      hooks: {
        beforeChange: [
          // A request for a staff member's time that a confirmed booking holds is refused at
          // once. Only a hint: two requests may still overlap; confirming one stops the other.
          async ({ data, cms, slug }) => {
            if (data.status !== 'requested' || !data.staff || !data.endsAt) return data
            const held = await cms.count('slot-holds', {
              where: {
                staff: { equals: idOf(data.staff) },
                block: { gte: slotOf(data.startsAt), lt: slotOf(data.endsAt) },
              },
              max: 1,
            })
            if (held > 0)
              throw new ValidationError(slug, [
                { field: 'startsAt', message: 'This time is already booked for this staff member' },
              ])
            return data
          },
        ],
        afterChange: [
          // Saved as confirmed straight away (the sample data, an import): hold its time too.
          async ({ doc, operation, cms }) => {
            if (operation === 'create' && doc.status === 'confirmed' && doc.staff)
              await holdSlots(cms, doc)
          },
        ],
        // A deleted booking gives its time back too.
        afterDelete: [({ id, cms }) => freeSlots(cms, id)],
      },
      // A booking's status changes only by these transitions (a button each in the admin).
      stateMachine: {
        field: 'status',
        initial: 'requested',
        states: {
          requested: {},
          confirmed: { lock: ['startsAt', 'staff', 'service'] },
          done: { lock: true, final: true },
          cancelled: { lock: true, final: true },
        },
        transitions: {
          confirm: {
            from: 'requested',
            to: 'confirmed',
            requires: ['staff'],
            access: frontDesk,
            // In the transition's transaction: a slot already held undoes the confirm.
            before: async ({ doc, cms }) => {
              await holdSlots(cms, doc)
              return undefined
            },
          },
          complete: { from: 'confirmed', to: 'done', access: frontDesk },
          cancel: {
            from: ['requested', 'confirmed'],
            to: 'cancelled',
            access: frontDesk,
            confirm: { danger: true },
            fields: [{ name: 'reason', type: 'text' }],
            // Frees the time. To move a booking, cancel it and book again.
            before: async ({ doc, cms }) => {
              await freeSlots(cms, doc.id)
              return undefined
            },
          },
        },
      },
    },
    {
      // The time confirmed bookings hold, a row per 15 minutes: no menu entry, no API; only the
      // code above writes it.
      slug: 'slot-holds',
      access: { read: () => false, create: () => false, update: () => false, delete: () => false },
      admin: { group: false },
      fields: [
        { name: 'booking', type: 'relationship', to: 'bookings', required: true },
        { name: 'staff', type: 'relationship', to: 'staff', required: true },
        { name: 'block', type: 'number', required: true, unique: true, uniqueWithin: 'staff' },
      ],
    },
    // The media library: under Settings; a salon rarely opens it.
    { slug: 'media', admin: { group: 'settings' }, fields: [] },
  ],
})
```

:::

## ขั้นต่อไป {#next-steps}

- เริ่มโปรเจกต์จากเทมเพลตนี้: `npm create easy-cms@latest -- my-salon --template booking` แล้วรัน `npm run seed`
  เพื่อใส่ข้อมูลตัวอย่างและผู้ใช้ของแต่ละ role ([เริ่มใช้งาน](./getting-started#from-a-template))
  ถ้าแก้ใน [Studio](https://studio.easycms.dev/?template=booking) แล้ว ปุ่ม **Use in a project** จะให้คำสั่ง
  `npm create easy-cms@latest -- --from "…"` ที่มีสิ่งที่คุณแก้
- ให้ฟอร์มจองแสดงเฉพาะเวลาว่าง: [endpoint](./plugins#endpoints) ที่อ่าน `slot-holds` ของพนักงานในวันหนึ่ง
  แล้วส่งช่องที่ยังว่างกลับไป template ไม่มีให้ เพราะเวลาเปิดร้านและเวลาพักต่างกันไปในแต่ละร้าน
- ส่ง SMS หาลูกค้าเมื่อยืนยันการจอง: [`effect`](./state-machines#effects) ของ transition `confirm`
  ซึ่งทำงานหลัง commit และลองใหม่ให้เองถ้าบริการ SMS ล่ม
- เตือนลูกค้าก่อนหนึ่งวัน: [workflow](./workflows) ที่พักรอจนถึงเวลานั้น
- อีกระบบหนึ่งในหมวดนี้: [สร้าง CRM](./build-a-crm)
