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
