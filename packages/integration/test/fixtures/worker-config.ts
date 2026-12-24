import { defineConfig, type StorageAdapter } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

const files = new Map<string, Uint8Array>()
const storage: StorageAdapter = {
  name: 'memory',
  apiVersion: 1,
  async put(key, data) {
    files.set(key, data)
  },
  async get(key) {
    const body = files.get(key)
    return body ? { body, size: body.byteLength } : null
  },
  async delete(key) {
    files.delete(key)
  },
}

/** The config of the Worker in workers-runtime.test.ts, also used to prepare its database. */
export const workerConfig = (url: string) =>
  defineConfig({
    secret: 'worker-test-secret-0123456789abcdef',
    db: sqlite({ url }),
    upload: { storage },
    rateLimit: {},
    collections: [
      {
        slug: 'posts',
        access: { read: () => true, create: () => true },
        fields: [{ name: 'title', type: 'text' }],
      },
    ],
    endpoints: [
      {
        // A project's own mistake: it answers while its write goes on, and Workers stops it.
        path: '/leave-a-write',
        method: 'post',
        handler: async ({ cms }) => {
          void cms.create('posts', { title: 'left behind' }).catch(() => {})
          await new Promise((resolve) => setTimeout(resolve, 100))
          return new Response('left')
        },
      },
    ],
  })
