import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEasyCMS, defineConfig, silentLogger } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { expect, it } from 'vitest'
import { mcpPlugin } from '../src/index.js'
import { buildTools } from '../src/tools.js'

it('offers a transition tool for a state machine, with its rules (ADR-0076)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'easy-cms-mcp-sm-'))
  const cms = await createEasyCMS(
    defineConfig({
      secret: 'x'.repeat(32),
      db: sqlite({ url: 'file:./cms.db' }),
      apiKeys: true,
      collections: [
        {
          slug: 'tickets',
          fields: [{ name: 'title', type: 'text' }],
          stateMachine: {
            initial: 'open',
            states: { open: {}, closed: {} },
            transitions: {
              close: { from: 'open', to: 'closed' },
              reopen: {
                from: 'closed',
                to: 'open',
                access: ({ user }) => user?.role === 'admin',
              },
            },
          },
        },
      ],
      plugins: [mcpPlugin()],
    }),
    { cwd: dir, schema: 'push', logger: silentLogger },
  )
  try {
    const editor = await cms.create('users', {
      email: 'ed@x.co',
      password: 'password123',
      role: 'editor',
    })
    const tools = buildTools(cms as never, editor as never)
    const tool = tools.find((t) => t.name === 'transition_tickets')
    expect(tool?.description).toContain('close: open → closed; reopen: closed → open')
    // Its input can't set the state: only the transition tool does.
    const update = tools.find((t) => t.name === 'update_tickets')
    const data = (update?.inputSchema.properties as { data: { properties: object } } | undefined)
      ?.data
    expect(Object.keys(data?.properties ?? {})).toContain('title')
    expect(Object.keys(data?.properties ?? {})).not.toContain('state')

    const ticket = await cms.create('tickets', { title: 'Typo' })
    expect(await tool?.run({ id: ticket.id, transition: 'close' })).toMatchObject({
      state: 'closed',
    })
    await expect(tool?.run({ id: ticket.id, transition: 'reopen' })).rejects.toMatchObject({
      status: 403,
    })
  } finally {
    await cms.destroy()
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch {
      // Windows may still hold the SQLite file; the OS cleans temp.
    }
  }
})
