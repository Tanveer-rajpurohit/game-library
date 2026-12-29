import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  assetsInclude: ['**/*.car', '**/*.body', '**/*.clip'],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        site: 'index.html',
        downhill: 'downhill/index.html',
        pirates: 'pirates/index.html',
        chase: 'chase/index.html',
        kites: 'kites/index.html',
      },
    },
  },
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 120000 },
})
