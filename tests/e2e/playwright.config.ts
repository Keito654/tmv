import { defineConfig, devices } from '@playwright/test'

// 同時に動く別の実行のtmvを数えたり止めたりしないよう、一時フォルダーの名前を実行ごとに変える。
// ワーカーは環境変数を引き継ぐので、同じ値になる。
process.env.TMV_E2E_PREFIX ??= `tmv-e2e${process.pid}-`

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
