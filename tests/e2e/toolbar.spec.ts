import type { Page } from '@playwright/test'
import { expect, test } from './test.ts'

const light = 'rgb(255, 255, 255)'
const dark = 'rgb(13, 17, 23)'

const expectBackground = (page: Page, color: string) => expect(page.locator('body')).toHaveCSS('background-color', color)

test.describe('テーマ', () => {
  test.use({ colorScheme: 'dark' })
  test.beforeEach(({ workspace }) => {
    workspace.write('a.md', '# 文書A\n')
    workspace.write('b.md', '# 文書B\n')
  })

  test('初めはOSに合わせ、ボタンで反対にし、次のセッションにも引き継ぐ', { tag: '@all-os' }, async ({ page, workspace }) => {
    await page.goto((await workspace.open('a.md')).url)
    await expectBackground(page, dark)

    await page.getByRole('button', { name: 'ライトテーマにする' }).click()
    await expectBackground(page, light)

    await page.goto((await workspace.open('b.md')).url)
    await expect(page.getByRole('heading', { name: '文書B' })).toBeVisible()
    await expectBackground(page, light)
    await page.getByRole('button', { name: 'ダークテーマにする' }).click()
    await expectBackground(page, dark)

    await page.emulateMedia({ colorScheme: 'light' })
    await expectBackground(page, dark)
  })

  test('選んだテーマと反対の色を、最初の描画でも見せない', async ({ context, page, workspace }) => {
    const { url } = await workspace.open('a.md')
    await context.addCookies([{ name: 'tmv-theme', value: 'light', url }])
    // 本体のスクリプトが届く前に、何度か描画させる。
    await page.route(/\/assets\/index-.*\.js$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300))
      await route.continue()
    })
    await page.addInitScript(() => {
      const probe = document.createElement('i')
      probe.style.color = 'light-dark(white, black)'
      const record = () => {
        document.documentElement.append(probe)
        performance.mark(getComputedStyle(probe).color)
        probe.remove()
        requestAnimationFrame(record)
      }
      requestAnimationFrame(record)
    })

    await page.goto(url)
    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()

    const frames = await page.evaluate(() => performance.getEntriesByType('mark').map(({ name }) => name))
    expect(frames.length).toBeGreaterThan(5)
    expect(new Set(frames)).toEqual(new Set([light]))
  })

  test('保存した値が壊れていれば、OSに合わせる', async ({ context, page, workspace }) => {
    const { url } = await workspace.open('a.md')
    await context.addCookies([{ name: 'tmv-theme', value: 'blue', url }])

    await page.goto(url)

    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
    await expectBackground(page, dark)
  })

  test('ダークテーマを選んでいても、印刷は明るい配色にし、ツールバーを出さない', async ({ context, page, workspace }) => {
    const { url } = await workspace.open('a.md')
    await context.addCookies([{ name: 'tmv-theme', value: 'dark', url }])
    await page.goto(url)
    await expect(page.getByRole('article')).toHaveCSS('color', 'rgb(240, 246, 252)')

    await page.emulateMedia({ media: 'print' })

    await expect(page.getByRole('article')).toHaveCSS('color', 'rgb(31, 35, 40)')
    await expect(page.getByRole('button')).toHaveCount(0)
  })
})

test('テーマで変わる `<picture>` を、選んだテーマに合わせる', async ({ page, workspace }) => {
  workspace.copySamples()
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto((await workspace.open('html.md')).url)
  const shown = () => page.getByAltText('明暗で変わる画像').evaluate((image: HTMLImageElement) => image.currentSrc)
  await expect.poll(shown).toMatch(/dark\.svg$/)

  await page.getByRole('button', { name: 'ライトテーマにする' }).click()
  await expect.poll(shown).toMatch(/light\.svg$/)

  await page.goto((await workspace.open('html.md')).url)
  await expect.poll(shown).toMatch(/light\.svg$/)
  await page.getByRole('button', { name: 'ダークテーマにする' }).click()
  await expect.poll(shown).toMatch(/dark\.svg$/)
})

test.describe('本文の幅', () => {
  const contentWidth = async (page: Page) => (await page.getByRole('article').boundingBox())!.width

  test('広げた幅を、次のセッションにも引き継ぐ', async ({ page, workspace }) => {
    workspace.write('a.md', '# 文書A\n')
    await page.setViewportSize({ width: 1600, height: 800 })
    await page.goto((await workspace.open('a.md')).url)
    await expect.poll(() => contentWidth(page)).toBe(864)

    await page.getByRole('button', { name: '本文を広くする' }).click()
    await expect.poll(() => contentWidth(page)).toBeGreaterThan(1400)

    await page.goto((await workspace.open('a.md')).url)
    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
    expect(await contentWidth(page)).toBeGreaterThan(1400)
    await page.getByRole('button', { name: '本文を狭くする' }).click()
    await expect.poll(() => contentWidth(page)).toBe(864)
  })

  for (const width of [320, 900, 1000]) {
    test(`ツールバーは、本文と重ならない: ${width}px`, async ({ page, workspace }) => {
      workspace.write('a.md', `# 文書A\n\n${'長い段落。'.repeat(200)}\n`)
      await page.setViewportSize({ width, height: 600 })
      await page.goto((await workspace.open('a.md')).url)
      const content = (await page.getByRole('article').boundingBox())!
      const toolbar = (await page.getByRole('banner').boundingBox())!

      expect(toolbar.x).toBeGreaterThan(content.x + content.width)
      expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(width)
    })
  }
})
