# Build a booking system

::: info What you'll learn
Build the back office of a salon or clinic from an empty config: services, staff and bookings
that anyone may make and only staff see, bookings that go from requested to confirmed to done,
a staff member's time that two bookings can't share, a calendar in the salon's time, and a front
desk that opens on today. About 45 minutes.

**Before this page:** [Getting started](./getting-started), or nothing if you follow along in
[Studio](./studio), where the finished system is the
[Booking template](https://studio.easycms.dev/?template=booking).
:::

Each step adds to `easy-cms.config.ts`; save it and the admin follows (in Studio, as you type).
The whole config is [at the end](#the-whole-config).

## 1. Services, staff and bookings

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

A booking has no status field yet: step 3 adds it.

## 2. Anyone may book; only staff see the bookings

The site's booking form creates bookings without signing in, and shows the services and staff to
choose from; the bookings themselves are for signed-in staff:

```ts
{ slug: 'services', access: { read: () => true }, /* … */ },
{ slug: 'staff', access: { read: () => true }, /* … */ },
{
  slug: 'bookings',
  access: { create: () => true, read: ({ user }) => !!user },
  // …
},
```

The form posts to `POST /api/cms/bookings` ([REST API](./rest-api)). See
[Access control](./access-control).

## 3. Requested, confirmed, done

A booking starts as a request. The front desk confirms it with a staff member, marks it done
after the visit, or cancels it. A [state machine](./state-machines) adds the `status` field and a
button per transition; nothing else changes the status:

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

A request has **Confirm**, greyed out until it has a staff member, and **Cancel**, red, which asks
for a reason (it is kept in the booking's history). Once confirmed, its time, staff member and
service can't change: to move a booking, cancel it and book again. `frontDesk` is the
`reception` role of step 8, and admins.

## 4. When a booking ends

A booking takes as long as its service. A [computed field](./computed-fields) works the end out on
every save and stores it, so the calendar can draw it and lists can sort by it:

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

The next step counts time in slots of 15 minutes, so bookings start on the quarter hour and
services last a whole number of slots:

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

## 5. No two bookings at once

Two receptionists may confirm two bookings for the same staff member at the same moment. Looking
for an overlap first doesn't stop that: both look, both find none, both save. A unique index does,
because the database checks it on every write. So confirming writes a row per 15 minutes of the
booking into a collection of its own, unique per staff member:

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

`block` is the slot's number, counted from 1970: 10:00–10:45 is three of them. A transition's
`before` runs in its [transaction](./local-api#transactions), so when one slot is taken, the rows
already written and the change of status are undone together, and the receptionist reads why:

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

Of two overlapping confirms, one wins and the other stays a request. Cancelling gives the time
back, and so does deleting a booking (an `afterDelete` [hook](./hooks)).

A request for a time that is held already can be refused at once, so the customer picks another.
That check is only a hint: two requests may still overlap, and confirming one stops the other.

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

The template also holds the time of a booking saved as confirmed straight away, as the sample data
and an import are (an `afterChange` hook; see [the whole config](#the-whole-config)).

## 6. A calendar in the salon's time

```ts
timeZone: 'Asia/Bangkok',
// on bookings:
admin: { calendar: { start: 'startsAt', end: 'endsAt', color: 'status' } },
```

The bookings list gets **Calendar**: month, week, day and agenda, each booking as long as its
service and coloured by status. With `timeZone`, a 10:00 booking is 10:00 for everyone, whatever
their browser's zone, and "today" below is the salon's today. Dragging a request to another time
saves it like the edit page; a confirmed booking stays put. See [Calendar](./admin#calendar).

## 7. A menu by work, and your brand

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

## 8. A role for the front desk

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

`'$today'` is midnight that starts today in `timeZone`, so **To confirm** always means the
requests still ahead ([Me, now and today](./local-api#where-values)).

## 9. Today on the dashboard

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

The front desk sees what to confirm and the queue from today, earliest first; the owner also sees
the month's done bookings. A number opens its bookings. See [The dashboard](./admin#dashboard).

## 10. The front desk starts on today

```ts
admin: {
  home: ({ user }) =>
    user.role === 'reception' ? '/collections/bookings?calendar=day' : undefined,
},
```

After signing in, reception lands on today's calendar; the menu's Home still opens the
dashboard. In Studio, **View as** shows the admin as each role.

## The whole config {#the-whole-config}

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

## Next steps

- Start a project from it: `npm create easy-cms@latest -- my-salon --template booking`, then `npm run seed`
  for the sample data and a user per role ([Getting started](./getting-started#from-a-template)).
  After changing it in [Studio](https://studio.easycms.dev/?template=booking), **Use in a project** gives
  `npm create easy-cms@latest -- --from "…"` with your changes.
- Show the booking form only the free times: an [endpoint](./plugins#endpoints) that reads a
  staff member's `slot-holds` for a day and returns the slots left. The template has none, as
  opening hours and breaks differ from salon to salon.
- Text the customer when a booking is confirmed: the `confirm` transition's
  [`effect`](./state-machines#effects), which runs after it commits and is retried if the SMS
  service is down.
- A reminder the day before: a [workflow](./workflows) that sleeps until then.
- The other system of this section: [Build a CRM](./build-a-crm).
