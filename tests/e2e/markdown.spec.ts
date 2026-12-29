import { expect, test } from './test.ts'

test.beforeEach(({ workspace }) => workspace.copySamples())

test('OSの設定に合わせて、明暗を切り替える', async ({ page, workspace }) => {
  const session = await workspace.open('basic.md')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(session.url)
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(page.getByRole('article')).toHaveCSS('color', 'rgb(31, 35, 40)')

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(13, 17, 23)')
  await expect(page.getByRole('article')).toHaveCSS('color', 'rgb(240, 246, 252)')
})

test('ローカルの画像を、相対パス、../、絶対パスで表示する', { tag: '@all-os' }, async ({ page, workspace }) => {
  const absolute = `${workspace.folder.replaceAll('\\', '/')}/images/square.png`
  const file = workspace.write('下/画像.md', `![相対](../images/figure.svg)\n\n![絶対](<${absolute}>)\n\n<img src="絵 1.svg" alt="HTML">\n`)
  workspace.write('下/絵 1.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="7"/>')

  await page.goto((await workspace.open(file)).url)

  await expect(page.getByAltText('相対')).toHaveJSProperty('naturalWidth', 200)
  await expect(page.getByAltText('絶対')).toHaveJSProperty('naturalWidth', 96)
  await expect(page.getByAltText('HTML')).toHaveJSProperty('naturalWidth', 7)
})

test.describe('リンク', () => {
  test('存在しない文書は、その旨を表示し、「戻る」で戻れる', async ({ page, workspace }) => {
    await page.goto((await workspace.open('links.md')).url)

    await page.getByRole('link', { name: '存在しない文書' }).click()
    await expect(page.getByRole('alert')).toContainText('ファイルが見つかりません')
    await expect(page.getByRole('alert')).toContainText('ない文書.md')

    await page.goBack()
    await expect(page.getByRole('heading', { name: 'リンク', level: 1 })).toBeVisible()
  })

  test('Markdown以外のファイルを新しいタブで開き、HTMLとSVGのスクリプトは実行しない', async ({ page, workspace }) => {
    await page.goto((await workspace.open('links.md')).url)
    const open = async (name: string) => {
      const popup = page.waitForEvent('popup')
      await page.getByRole('link', { name, exact: true }).click()
      const tab = await popup
      await tab.waitForLoadState()
      expect(await tab.evaluate(() => window.opener)).toBeNull()
      return tab
    }

    await expect((await open('テキスト')).locator('body')).toHaveText('テキストファイルの見本です。')
    await expect((await open('存在しないファイル')).locator('body')).toContainText('ファイルが見つかりません')

    const html = await open('HTML')
    await expect(html.locator('p')).toHaveText('スクリプトは動きません。')
    await expect(html).toHaveTitle('HTMLの見本')
    await expect((await open('SVG')).locator('text')).toHaveText('スクリプトは動きません。')

    await expect(page.getByRole('heading', { name: 'リンク', level: 1 })).toBeVisible()
  })
})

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
