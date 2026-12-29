import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
    // As in the other packages: a busy CI runner took over the default 5 seconds.
    testTimeout: 90_000,
    hookTimeout: 90_000,
  },
})
