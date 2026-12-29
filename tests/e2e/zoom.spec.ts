import type { Locator, Page } from '@playwright/test'
import { expect, test } from './test.ts'

const viewport = { width: 1000, height: 700 }
test.use({ viewport })

const zoom = (page: Page) => page.getByRole('dialog', { name: '拡大表示' })
const box = async (locator: Locator) => (await locator.boundingBox())!
const selectedText = (page: Page) => page.evaluate(() => getSelection()!.toString())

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

test.describe('図', () => {
  test('クリックで開き、拡大しても図として描き直す', async ({ page, workspace }) => {
    const nodes = Array.from({ length: 12 }, (_, i) => `n${i}[項目${i}] --> n${i + 1}`)
    const file = workspace.write('a.md', ['```mermaid', 'flowchart LR', ...nodes, '```'].join('\n'))
    await page.goto((await workspace.open(file)).url)

    await page.locator('.diagram svg').click()
    const drawing = zoom(page).locator('svg')
    const initial = await box(drawing)
    expect(initial.x).toBeGreaterThan(0)
    expect(initial.x + initial.width).toBeLessThan(viewport.width)
    await expect(zoom(page).getByText('項目5')).toBeInViewport()

    await page.mouse.move(500, 350)
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -400)
    // clientWidthは、描いた後に引き伸ばしただけでは変わらない。
    await expect.poll(() => drawing.evaluate((svg) => svg.clientWidth)).toBeGreaterThan(viewport.width * 5)

    await page.keyboard.press('Escape')
    await expect(zoom(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: '図を拡大' })).toBeFocused()
  })

  test('キーボードだけで開いて閉じられる', async ({ page, workspace }) => {
    const file = workspace.write('a.md', '```mermaid\npie\n"犬" : 3\n"猫" : 1\n```\n')
    await page.goto((await workspace.open(file)).url)
    const opener = page.getByRole('button', { name: '図を拡大' })
    await expect(opener).toHaveCount(1)

    await page.keyboard.press('Tab')
    await expect(opener).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(zoom(page).getByText('犬')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(zoom(page)).toHaveCount(0)
    await expect(opener).toBeFocused()
  })

  test('本文の文字を選んだままでも、ボタンと図のどちらからも開く', async ({ page, workspace }) => {
    const file = workspace.write('a.md', 'word another\n\n```mermaid\nflowchart LR\nA[left] --> B[right]\n```\n')
    await page.goto((await workspace.open(file)).url)
    const button = page.getByRole('button', { name: '図を拡大' })

    for (const enlarge of [
      () => button.click(),
      () => button.press('Enter'),
      () => page.locator('.diagram rect').first().click({ position: { x: 5, y: 5 } }),
    ]) {
      await page.getByText('word another').dblclick({ position: { x: 10, y: 10 } })
      expect(await selectedText(page)).toContain('word')
      await enlarge()
      await expect(zoom(page)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(zoom(page)).toHaveCount(0)
    }
  })

  test('図の中の文字を選ぶドラッグと、図の左右の余白のクリックでは開かない', async ({ page, workspace }) => {
    const file = workspace.write('a.md', '```mermaid\nflowchart LR\nA[word another word] --> B\n```\n')
    await page.goto((await workspace.open(file)).url)
    const label = await box(page.locator('.diagram text').first())
    const drawing = await box(page.locator('.diagram svg'))

    await page.mouse.move(label.x + label.width * 0.2, label.y + label.height / 2)
    await page.mouse.down()
    await page.mouse.move(label.x + label.width * 0.8, label.y + label.height / 2, { steps: 5 })
    await page.mouse.up()
    expect(await selectedText(page)).toContain('another')
    await expect(zoom(page)).toHaveCount(0)

    await page.mouse.click(drawing.x - 20, drawing.y + drawing.height / 2)
    await expect(zoom(page)).toHaveCount(0)
    await page.mouse.click(drawing.x + 3, drawing.y + 3)
    await expect(zoom(page)).toBeVisible()
  })

  test.describe('指での操作', () => {
    test.use({ hasTouch: true })

    test('タップの間に指が少しずれても開く', async ({ browserName, page, workspace }) => {
      test.skip(browserName !== 'chromium', '指の動きを送れるのは、Chromiumだけ')
      const file = workspace.write('a.md', '```mermaid\nflowchart LR\nA[項目] --> B\n```\n')
      await page.goto((await workspace.open(file)).url)
      const { x, y, width, height } = await box(page.locator('.diagram svg'))
      const cdp = await page.context().newCDPSession(page)
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number }[]) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints })

      await touch('touchStart', { x: x + width / 2, y: y + height / 2 })
      await touch('touchMove', { x: x + width / 2 + 10, y: y + height / 2 })
      await touch('touchEnd')

      await expect(zoom(page)).toBeVisible()
    })
  })

  test('拡大したまま「戻る」で同じ文書の中を戻ると、閉じて元の位置を見せる', async ({ page, workspace }) => {
    const text = '段落\n\n'.repeat(60)
    const file = workspace.write('a.md', `# 文書\n\n[節へ](#節)\n\n${text}## 節\n\n\`\`\`mermaid\npie\n"犬" : 1\n\`\`\`\n\n${text}`)
    await page.goto((await workspace.open(file)).url)
    const [top, section] = [page.getByRole('heading', { name: '文書' }), page.getByRole('heading', { name: '節' })]
    await page.getByRole('link', { name: '節へ' }).click()
    await expect(section).toBeInViewport()
    await page.getByRole('button', { name: '図を拡大' }).click()
    await expect(zoom(page)).toBeVisible()

    await page.goBack()
    await expect(zoom(page)).toHaveCount(0)
    await expect(top).toBeInViewport()
    await expect(section).not.toBeInViewport()
  })

  test('拡大した図のリンクは、つかんで動かしても開かず、押せば閉じて移る', async ({ page, workspace }) => {
    const file = workspace.write(
      'a.md',
      `\`\`\`mermaid\nflowchart LR\nA[節へ] --> B\nclick A "#節"\n\`\`\`\n\n${'段落\n\n'.repeat(60)}## 節\n\n${'段落\n\n'.repeat(60)}`,
    )
    await page.goto((await workspace.open(file)).url)
    const { x, y, width, height } = await box(page.locator('.diagram svg'))
    await page.mouse.click(x + width / 2, y + height - 2)
    const link = zoom(page).getByRole('link', { name: '節へ' })

    const before = await box(link)
    await page.mouse.move(before.x + 20, before.y + 10)
    await page.mouse.down()
    await page.mouse.move(before.x + 80, before.y + 50, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => (await box(link)).x - before.x).toBeCloseTo(60)
    expect(new URL(page.url()).hash).toBe('')

    await link.click()
    await expect(zoom(page)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: '節' })).toBeInViewport()
    expect(await page.evaluate(() => document.activeElement!.closest('h2')?.textContent)).toBe('節')
  })
})
