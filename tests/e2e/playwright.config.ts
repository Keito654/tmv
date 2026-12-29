import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: process.env.CI ? '100%' : undefined,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  globalTeardown: './globalTeardown.ts',
  use: {
    ...devices['Desktop Chrome'],
    locale: 'ja-JP',
    trace: 'retain-on-failure',
  },
})
