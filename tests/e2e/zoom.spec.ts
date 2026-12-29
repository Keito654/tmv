import type { Locator, Page } from '@playwright/test'
import { expect, test } from './test.ts'

const viewport = { width: 1000, height: 700 }
test.use({ viewport })

const zoom = (page: Page) => page.getByRole('dialog', { name: '拡大表示' })
const box = async (locator: Locator) => (await locator.boundingBox())!

/** `point` にある絵の部分。拡大の前後で変わらなければ、その点を中心に拡大している。 */
const partAt = (point: { x: number; y: number }, { x, y, width, height }: Awaited<ReturnType<typeof box>>) => [
  (point.x - x) / width,
  (point.y - y) / height,
]

test.describe('画像', () => {
  test.beforeEach(async ({ page, workspace }) => {
    workspace.copySamples()
    workspace.write('大きい.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="1500"><rect width="3000" height="1500" fill="teal"/></svg>')
    const file = workspace.write(
      'a.md',
      '# 画像\n\n![大きい図](大きい.svg)\n\n![小さい図](images/square.png)\n\n[![バッジ](images/figure.svg)](github.md)\n\n' +
        '<details><summary><img src="images/figure.svg" alt="見出しの画像"></summary>折りたたみの中</details>\n\n![ない画像](ない.png)\n\n' +
        '段落\n\n'.repeat(60),
    )
    await page.goto((await workspace.open(file)).url)
  })

  test('全体が収まる大きさで開き、ホイールで拡大し、ドラッグで動かし、Escで閉じる', async ({ page }) => {
    await page.getByAltText('大きい図').click()
    const image = zoom(page).getByAltText('大きい図')
    const initial = await box(image)
    expect(initial.x).toBeGreaterThan(0)
    expect(initial.y).toBeGreaterThan(0)
    expect(initial.x + initial.width).toBeLessThan(viewport.width)
    expect(initial.y + initial.height).toBeLessThan(viewport.height)
    expect(initial.width / initial.height).toBeCloseTo(2)

    const point = { x: 300, y: 250 }
    await page.mouse.move(point.x, point.y)
    await page.mouse.wheel(0, -300)
    await expect.poll(async () => (await box(image)).width).toBeGreaterThan(initial.width * 1.5)
    const enlarged = await box(image)
    const [before, after] = [partAt(point, initial), partAt(point, enlarged)]
    expect(after[0]).toBeCloseTo(before[0]!)
    expect(after[1]).toBeCloseTo(before[1]!)

    await page.mouse.down()
    await page.mouse.move(point.x - 90, point.y + 40, { steps: 5 })
    await page.mouse.up()
    const dragged = await box(image)
    expect(dragged.x - enlarged.x).toBeCloseTo(-90)
    expect(dragged.y - enlarged.y).toBeCloseTo(40)

    await page.mouse.wheel(0, 300)
    await expect.poll(async () => (await box(image)).width).toBeCloseTo(initial.width)

    await page.keyboard.press('Escape')
    await expect(zoom(page)).toHaveCount(0)
    expect(await page.evaluate(() => scrollY)).toBe(0)
  })

  test('キーボードだけで開き、操作し、閉じると元の画像にフォーカスが戻る', async ({ page }) => {
    const opener = page.getByRole('button', { name: '大きい図を拡大' })
    await expect(opener).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(opener).toBeFocused()

    await page.keyboard.press('Enter')
    const image = zoom(page).getByAltText('大きい図')
    const initial = await box(image)
    await page.keyboard.press('+')
    await expect.poll(async () => (await box(image)).width).toBeGreaterThan(initial.width)
    const enlarged = await box(image)
    await page.keyboard.press('ArrowRight')
    await expect.poll(async () => (await box(image)).x).toBeLessThan(enlarged.x)
    await page.keyboard.press('PageDown')
    await page.keyboard.press('0')
    await expect.poll(() => box(image)).toEqual(initial)

    await expect(zoom(page).getByRole('button', { name: '閉じる' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(zoom(page)).toHaveCount(0)
    await expect(opener).toBeFocused()
    expect(await page.evaluate(() => scrollY)).toBe(0)
  })

  test('小さい画像は、元の大きさで開く', async ({ page }) => {
    await page.getByRole('button', { name: '小さい図を拡大' }).click()
    expect(await box(zoom(page).getByAltText('小さい図'))).toMatchObject({ width: 96, height: 96 })
  })

  test('リンクと折りたたみの中の画像は元の動作を優先し、読み込めない画像は拡大しない', async ({ page }) => {
    await page.getByAltText('ない画像').click()
    await page.getByAltText('見出しの画像').click()
    await expect(page.getByText('折りたたみの中')).toBeVisible()
    await expect(zoom(page)).toHaveCount(0)

    await page.getByAltText('バッジ').click()
    await expect(page.getByRole('heading', { name: 'GitHub記法' })).toBeVisible()
  })
})
