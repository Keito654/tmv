import { expect, test } from './test.ts'

test.beforeEach(({ workspace }) => workspace.copySamples())

test('本文のHTMLは、スクリプトを実行せず、画面を覆わない', async ({ page, workspace }) => {
  await page.goto((await workspace.open('html.md')).url)
  await expect(page.getByText('画面を覆えない要素')).toBeVisible()
  await expect(page.getByAltText('onerrorの画像')).toHaveJSProperty('complete', true)

  await page.getByText('画面を覆えない要素').click()
  await page.getByText('スクリプトのリンク').click()

  await expect(page).toHaveTitle('html.md')
  await expect(page.getByText('画面を覆えない要素')).toHaveCSS('position', 'static')
  await expect(page.getByRole('heading', { name: '使えるHTML' })).toBeVisible()
  await expect(page.locator('iframe, form, button')).toHaveCount(0)
})
