import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results/e2e',
  timeout: 60000,
  // Each page fills a graphics card, so only two run side by side.
  workers: 1,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5231',
    channel: 'chrome',
    launchOptions: { args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: 'npx vite preview --port 5231 --strictPort',
    url: 'http://localhost:5231',
    reuseExistingServer: false,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 720 } } },
    { name: 'phone', testMatch: /phone/, use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
})
