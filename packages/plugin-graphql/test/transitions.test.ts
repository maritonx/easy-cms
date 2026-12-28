import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEasyCMS, createRestHandler, defineConfig, silentLogger } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { expect, it } from 'vitest'
import { graphqlPlugin } from '../src/index.js'

it('moves documents through state machine transitions (ADR-0076)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'easy-cms-graphql-sm-'))
  const cms = await createEasyCMS(
    defineConfig({
      secret: 'x'.repeat(32),
      db: sqlite({ url: 'file:./cms.db' }),
      collections: [
        {
          slug: 'tickets',
          access: { read: () => true },
          fields: [{ name: 'title', type: 'text' }],
          stateMachine: {
            initial: 'open',
            states: { open: {}, closed: {} },
            transitions: {
              close: {
                from: 'open',
                to: 'closed',
                fields: [{ name: 'why', type: 'text', required: true }],
              },
            },
          },
        },
      ],
      plugins: [graphqlPlugin()],
    }),
    { cwd: dir, schema: 'push', logger: silentLogger },
  )
  try {
    await cms.create('users', { email: 'ed@x.co', password: 'password123', role: 'editor' })
    const { token } = await cms.auth.login({ email: 'ed@x.co', password: 'password123' })
    const ticket = await cms.create('tickets', { title: 'Broken link' })
    const handle = createRestHandler(cms)
    const run = async (query: string, variables: Record<string, unknown>) =>
      (await (
        await handle(
          new Request('http://cms.test/api/cms/graphql', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
            body: JSON.stringify({ query, variables }),
          }),
        )
      ).json()) as { data?: Record<string, { state: string }>; errors?: { message: string }[] }
    const mutation = `mutation ($id: ID!, $input: JSON) {
      transitionTicket(id: $id, name: close, input: $input) { id state }
    }`
    const refused = await run(mutation, { id: String(ticket.id) })
    expect(refused.errors?.[0]?.message).toMatch(/why/)
    const closed = await run(mutation, { id: String(ticket.id), input: { why: 'Fixed' } })
    expect(closed.data?.transitionTicket?.state).toBe('closed')
    // A name that isn't a transition is refused before anything runs.
    const unknown = await run(
      'mutation ($id: ID!) { transitionTicket(id: $id, name: shut) { id } }',
      { id: String(ticket.id) },
    )
    expect(unknown.errors?.[0]?.message).toMatch(/TicketTransition/)
    // `updateTicket` can't set the state.
    const update = await run(
      `mutation ($id: ID!) { updateTicket(id: $id, data: { state: "open" }) { id } }`,
      { id: String(ticket.id) },
    )
    expect(update.errors?.[0]?.message).toMatch(/state/)
  } finally {
    await cms.destroy()
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch {
      // Windows may still hold the SQLite file; the OS cleans temp.
    }
  }
})
