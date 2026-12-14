// Studio's Booking template (#543): confirming a booking holds its staff member's time in
// `slot-holds` (unique per staff member, a row per 15 minutes), inside the transition's
// transaction, so two overlapping bookings can't both be confirmed, on every database.
import { type AuthUser, defineConfig } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import template from '../../../studio/src/templates/booking.config.ts'
import { db, open, SECRET } from './helpers.js'

const config = defineConfig({ ...template, secret: SECRET, db: db() })

/** 10:00 in Bangkok, on a day well ahead. */
const AT = (time: string) => `2030-01-07T${time}:00.000+07:00`
const iso = (time: string) => new Date(AT(time)).toISOString()

async function setup() {
  const cms = await open(config)
  const desk = (await cms.create('users', {
    email: 'desk@x.test',
    password: 'a-long-test-pass',
    role: 'reception',
  } as never)) as unknown as AuthUser
  const haircut = await cms.create('services', { name: 'Haircut', minutes: 45 })
  const colour = await cms.create('services', { name: 'Colour', minutes: 120 })
  const maya = await cms.create('staff', { name: 'Maya' })
  const sam = await cms.create('staff', { name: 'Sam' })
  const book = (startsAt: string, service = haircut.id, staff: unknown = maya.id) =>
    cms.create('bookings', {
      customer: 'Ann',
      phone: '089 555 0101',
      service,
      staff,
      startsAt: AT(startsAt),
    } as never)
  const holds = () => cms.count('slot-holds')
  const as = { user: desk }
  return { cms, desk, as, haircut, colour, maya, sam, book, holds }
}

describe('the Booking template (#543)', () => {
  it('works out when a booking ends from its service', async () => {
    const { cms, book, colour } = await setup()
    const booking = await book('10:00')
    expect(booking).toMatchObject({ status: 'requested', endsAt: iso('10:45') })
    const longer = await cms.update('bookings', booking.id, { service: colour.id } as never)
    expect(longer.endsAt).toBe(iso('12:00'))
    await cms.destroy()
  })

  it('takes times on the quarter hour and services in multiples of 15 minutes', async () => {
    const { cms, book } = await setup()
    await expect(book('10:05')).rejects.toThrow(/startsAt: Start on the quarter hour/)
    await expect(cms.create('services', { name: 'Trim', minutes: 50 })).rejects.toThrow(
      /minutes: Use a multiple of 15 minutes/,
    )
    await cms.destroy()
  })

  it('holds a slot per 15 minutes on confirm, and lets one of two overlapping confirms win', async () => {
    const { cms, as, book, holds, colour } = await setup()
    // 10:00–10:45 and 09:30–11:30, both with Maya.
    const a = await book('10:00')
    const b = await book('09:30', colour.id)
    const results = await Promise.allSettled([
      cms.transition('bookings', a.id, 'confirm', as),
      cms.transition('bookings', b.id, 'confirm', as),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(failed.reason).toMatchObject({
      name: 'ActionError',
      message: 'This time is already booked for this staff member',
    })
    const won = results[0].status === 'fulfilled' ? a : b
    const lost = won === a ? b : a
    // The loser stays requested, and none of its slots stay held.
    expect((await cms.findById('bookings', lost.id))?.status).toBe('requested')
    expect(await holds()).toBe(won === a ? 3 : 8)
    expect(await cms.transitionHistory('bookings', lost.id)).toEqual([])
    await cms.destroy()
  })

  it('undoes the slots a confirm held before it hit a taken one', async () => {
    const { cms, as, book, holds, colour } = await setup()
    // Both requested first: a request for held time is refused at once.
    const a = await book('10:00')
    const b = await book('09:30', colour.id)
    await cms.transition('bookings', a.id, 'confirm', as)
    expect(await holds()).toBe(3)
    // 09:30 and 09:45 are free; 10:00 isn't: the two held first are rolled back.
    await expect(cms.transition('bookings', b.id, 'confirm', as)).rejects.toThrow(
      'This time is already booked for this staff member',
    )
    expect(await holds()).toBe(3)
    await cms.destroy()
  })

  it('frees the slots on cancel, so the time can be booked again', async () => {
    const { cms, as, book, holds, colour } = await setup()
    const a = await book('10:00')
    const b = await book('09:30', colour.id)
    await cms.transition('bookings', a.id, 'confirm', as)
    await expect(cms.transition('bookings', b.id, 'confirm', as)).rejects.toThrow()
    const cancelled = await cms.transition('bookings', a.id, 'cancel', {
      ...as,
      input: { reason: 'Customer called' },
    })
    expect(cancelled.status).toBe('cancelled')
    expect(await holds()).toBe(0)
    expect((await cms.transition('bookings', b.id, 'confirm', as)).status).toBe('confirmed')
    expect(await holds()).toBe(8)
    // Done keeps its time held; a deleted booking gives it back.
    await cms.transition('bookings', b.id, 'complete', as)
    expect(await holds()).toBe(8)
    await cms.delete('bookings', b.id)
    expect(await holds()).toBe(0)
    await cms.destroy()
  })

  it("refuses a request for a staff member's held time, and keeps others apart", async () => {
    const { cms, as, book, sam } = await setup()
    const a = await book('10:00')
    await cms.transition('bookings', a.id, 'confirm', as)
    await expect(book('10:30')).rejects.toThrow(
      /startsAt: This time is already booked for this staff member/,
    )
    // Another staff member, no staff member yet, or right after: fine.
    await book('10:30', undefined, sam.id)
    const later = await book('10:45')
    const open = await book('10:30', undefined, null)
    // A staff member's time can't be taken by moving a request into it either.
    await expect(cms.update('bookings', later.id, { startsAt: AT('10:15') })).rejects.toThrow(
      /already booked/,
    )
    await expect(cms.transition('bookings', open.id, 'confirm', as)).rejects.toThrow(
      'Fill in staff first',
    )
    await cms.destroy()
  })

  it('locks a confirmed booking, and lets only the front desk move it', async () => {
    const { cms, desk, as, book, sam } = await setup()
    const a = await book('10:00')
    const stranger = { ...desk, role: 'guest' } as AuthUser
    await expect(
      cms.transition('bookings', a.id, 'confirm', { user: stranger }),
    ).rejects.toMatchObject({ status: 403 })
    await cms.transition('bookings', a.id, 'confirm', as)
    await expect(
      cms.update('bookings', a.id, { staff: sam.id } as never, { ...as, overrideAccess: false }),
    ).rejects.toThrow(/staff: can't change while "confirmed"/)
    await cms.destroy()
  })

  it('holds the time of a booking saved as confirmed straight away (the samples)', async () => {
    const { cms, maya, haircut, holds } = await setup()
    await cms.create('bookings', {
      customer: 'Pim',
      phone: '086 777 1212',
      service: haircut.id,
      staff: maya.id,
      startsAt: AT('10:00'),
      status: 'confirmed',
    } as never)
    expect(await holds()).toBe(3)
    await cms.destroy()
  })
})
