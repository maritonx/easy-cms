// Studio's CRM template (#542): activities on a deal or a contact, listed on both by a `join`
// (ADR-0082), and "Send quote" on a deal in proposal, which emails its contact and logs it.
import { type AuthUser, consoleEmail, createRestHandler, defineConfig } from '@easy-cms/core'
import { describe, expect, it } from 'vitest'
import template from '../../../studio/src/templates/crm.config.ts'
import { db, open, SECRET } from './helpers.js'

async function setup() {
  // The template prints emails with consoleEmail(); this one keeps them, quietly.
  const email = consoleEmail({ log: () => {} })
  const cms = await open(defineConfig({ ...template, secret: SECRET, db: db(), email }))
  const sales = (await cms.create('users', {
    email: 'sales@x.test',
    password: 'a-long-test-pass',
    role: 'sales',
  } as never)) as unknown as AuthUser
  const company = await cms.create('companies', { name: 'Northwind' })
  const ann = await cms.create('contacts', {
    name: 'Ann Lee',
    email: 'ann@northwind.test',
    company: company.id,
  })
  /** A deal moved to proposal, as the pipeline would. */
  const proposal = async (contact: unknown = ann.id) => {
    const deal = await cms.create('deals', {
      name: 'Store rebuild',
      company: company.id,
      contact: ann.id,
      value: 480000,
    } as never)
    await cms.transition('deals', deal.id, 'qualify')
    await cms.transition('deals', deal.id, 'propose')
    if (contact !== ann.id) await cms.update('deals', deal.id, { contact } as never)
    return deal
  }
  const as = { user: sales }
  return { cms, email, sales, as, company, ann, proposal }
}

describe('the CRM template (#542)', () => {
  it('lists the activities of a deal and of its contact, newest first', async () => {
    const { cms, ann, proposal } = await setup()
    const deal = await proposal()
    await cms.create('activities', { type: 'call', subject: 'Intro call', deal: deal.id } as never)
    await cms.create('activities', {
      type: 'meeting',
      subject: 'Workshop',
      contact: ann.id,
    } as never)
    // On the deal: only its own. The contact gets the deal's too.
    const onDeal = await cms.findById('deals', deal.id, { depth: 1 })
    expect(onDeal?.activities).toMatchObject({ totalDocs: 1, docs: [{ subject: 'Intro call' }] })
    const onAnn = await cms.findById('contacts', ann.id, { depth: 1 })
    expect(onAnn?.activities).toMatchObject({
      totalDocs: 2,
      docs: [{ subject: 'Workshop' }, { subject: 'Intro call', contact: ann.id }],
    })
    await cms.destroy()
  })

  it('wants a deal, a contact or both on an activity', async () => {
    const { cms, company } = await setup()
    await expect(cms.create('activities', { type: 'note', subject: 'Lost' })).rejects.toThrow(
      /deal: Choose a deal, a contact or both/,
    )
    // A deal without a contact: on the deal only.
    const deal = await cms.create('deals', { name: 'Kiosk', company: company.id } as never)
    const note = await cms.create('activities', { subject: 'Idea', deal: deal.id } as never)
    expect(note).toMatchObject({ type: 'note', contact: null })
    // Saved again without either: refused.
    expect(await cms.update('activities', note.id, { notes: 'More' })).toMatchObject({
      notes: 'More',
    })
    await expect(cms.update('activities', note.id, { deal: null } as never)).rejects.toThrow(
      /Choose a deal, a contact or both/,
    )
    await cms.destroy()
  })

  it('emails the quote to the contact and logs it as an activity', async () => {
    const { cms, email, as, ann, proposal } = await setup()
    const deal = await proposal()
    const result = await cms.runAction(
      'deals',
      'send-quote',
      { id: deal.id },
      {
        ...as,
        input: { message: 'Our quote is attached.' },
      },
    )
    expect(result).toEqual({ message: 'Quote sent to Ann Lee' })
    await cms.flushEmails()
    expect(email.sent).toEqual([
      expect.objectContaining({
        to: 'ann@northwind.test',
        subject: 'Quote: Store rebuild',
        text: 'Our quote is attached.',
      }),
    ])
    const logged = await cms.findById('deals', deal.id, { depth: 1 })
    expect(logged?.activities).toMatchObject({
      totalDocs: 1,
      docs: [
        {
          type: 'email',
          subject: 'Quote sent: Store rebuild',
          contact: ann.id,
          notes: 'Our quote is attached.',
        },
      ],
    })
    // A quote may go again: there is no effect that ran once.
    await cms.runAction(
      'deals',
      'send-quote',
      { id: deal.id },
      { ...as, input: { message: 'Again' } },
    )
    expect(await cms.count('activities', { where: { deal: { equals: deal.id } } })).toBe(2)
    await cms.destroy()
  })

  it('asks for a message, and only offers the quote in proposal', async () => {
    const { cms, as, company, proposal } = await setup()
    const deal = await proposal()
    await expect(
      cms.runAction('deals', 'send-quote', { id: deal.id }, { ...as, input: {} }),
    ).rejects.toThrow(/message/)
    const lead = await cms.create('deals', { name: 'Early', company: company.id } as never)
    await expect(
      cms.runAction('deals', 'send-quote', { id: lead.id }, { ...as, input: { message: 'Hi' } }),
    ).rejects.toThrow()
    expect(await cms.count('activities')).toBe(0)
    await cms.destroy()
  })

  it('greys out "Send quote" with why when there is no contact or no email', async () => {
    const { cms, sales, as, company, proposal } = await setup()
    const handle = createRestHandler(cms)
    const token = (await cms.auth.createSession(sales.id as number)).token
    const access = async (id: unknown) =>
      (await (
        await handle(
          new Request(`http://cms.test/api/cms/admin/ui/access/deals/${id}`, {
            headers: { authorization: `Bearer ${token}` },
          }),
        )
      ).json()) as { actions: string[]; disabled: Record<string, string> }

    const noEmail = await cms.create('contacts', { name: 'Ben', company: company.id })
    const withoutEmail = await proposal(noEmail.id)
    const withoutContact = await proposal(null)
    expect(await access(withoutEmail.id)).toMatchObject({
      actions: ['send-quote', 'win', 'lose'],
      disabled: { 'send-quote': 'Ben has no email address' },
    })
    expect(await access(withoutContact.id)).toMatchObject({
      disabled: { 'send-quote': 'Add a contact to send the quote to' },
    })
    // Pressed anyway (over REST, from code): refused with the same reason, nothing sent.
    await expect(
      cms.runAction(
        'deals',
        'send-quote',
        { id: withoutContact.id },
        {
          ...as,
          input: { message: 'Hi' },
        },
      ),
    ).rejects.toThrow('Add a contact to send the quote to')
    expect(await cms.count('activities')).toBe(0)

    // Not in proposal: no button at all.
    const lead = await cms.create('deals', { name: 'Early', company: company.id } as never)
    expect((await access(lead.id)).actions).not.toContain('send-quote')
    await cms.destroy()
  })
})
