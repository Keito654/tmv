import type { Locator, Page } from '@playwright/test'
import { expect, nextFrame, test } from './test.ts'

const flowchart = (...lines: string[]) => ['```mermaid', 'flowchart LR', ...lines, '```'].join('\n')

/** 縦に長い図。 */
const tall = `\`\`\`mermaid\nflowchart TD\n${Array.from({ length: 12 }, (_, i) => `n${i} --> n${i + 1}`).join('\n')}\n\`\`\``

const drawn = (page: Page) => expect(page.locator('[aria-busy]')).toHaveCount(0)

test('Mermaidの資産は、図を含む文書でだけ読み込む', { tag: '@all-os' }, async ({ page, workspace }) => {
  workspace.copySamples()
  const assets: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/assets/')) assets.push(request.url())
  })

  await page.goto((await workspace.open('basic.md')).url, { waitUntil: 'networkidle' })
  const html = await page.content()
  expect(assets).not.toHaveLength(0)
  expect(assets.filter((url) => !html.includes(new URL(url).pathname))).toEqual([])

  const common = assets.length
  assets.length = 0
  await page.goto((await workspace.open('mermaid.md')).url)
  await expect(page.locator('.diagram').first().getByText('文書を読み込む')).toBeVisible()
  expect(assets.length).toBeGreaterThan(common)
})

test('画面の明暗を変えると、描いた後の図の色も変わる', async ({ page, workspace }) => {
  const file = workspace.write('a.md', flowchart('A[図]'))
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto((await workspace.open(file)).url)
  const box = page.locator('.diagram rect')
  const label = page.locator('.diagram text')
  await expect(box).toHaveCSS('fill', 'rgb(240, 241, 254)')
  await expect(label).toHaveCSS('fill', 'rgb(31, 34, 64)')

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(box).toHaveCSS('fill', 'rgb(35, 37, 74)')
  await expect(label).toHaveCSS('fill', 'rgb(232, 233, 247)')

  await page.evaluate(() => (document.documentElement.style.colorScheme = 'light'))
  await expect(box).toHaveCSS('fill', 'rgb(240, 241, 254)')
})

test('暗い画面でも、下の色と掛け合わせて描く帯が見える', async ({ page, workspace }) => {
  const file = workspace.write('a.md', '```mermaid\nsankey\nA,B,10\n```\n')
  await page.goto((await workspace.open(file)).url)
  await page.evaluate(() => (document.documentElement.style.colorScheme = 'dark'))

  /** 図の中央にある帯の明るさ。地の色は23。 */
  const brightness = async (drawing: Locator) => {
    const screenshot = (await drawing.screenshot()).toString('base64')
    return page.evaluate(async (png) => {
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const context = new OffscreenCanvas(1, 1).getContext('2d')!
      context.drawImage(image, -image.width / 2, -image.height / 2)
      return Math.max(...context.getImageData(0, 0, 1, 1).data.slice(0, 3))
    }, screenshot)
  }
  expect(await brightness(page.locator('.diagram svg'))).toBeGreaterThan(70)
  await page.getByRole('button', { name: '図を拡大' }).click()
  expect(await brightness(page.getByRole('dialog').locator('svg'))).toBeGreaterThan(70)
})

test('図を描く前に移った位置を、描いた後も保つ', async ({ page, workspace }) => {
  const text = (count: number) => '段落\n\n'.repeat(count)
  const file = workspace.write('a.md', `# 文書A\n\n${tall}\n\n${tall}\n\n## 節\n\n[次へ](b.md)\n\n${text(3)}${tall}\n`)
  workspace.write('b.md', '# 文書B\n')
  // 図を描き始める前に、本文だけを見せる。
  await page.route(/\/assets\/mermaid-/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300))
    await route.continue()
  })
  const session = await workspace.open(file)
  const heading = page.getByRole('heading', { name: '節' })
  const distance = async (top: number) =>
    Math.abs((await heading.evaluate((element) => element.getBoundingClientRect().top)) - top)

  await page.goto(`${session.url}#節`)
  await expect(page.locator('[aria-busy]')).toHaveCount(3)
  await drawn(page)
  await expect.poll(() => distance(16)).toBeLessThan(2)

  await page.evaluate(() => scrollBy(0, -200))
  await page.getByRole('link', { name: '次へ' }).click()
  await expect(page.getByRole('heading', { name: '文書B' })).toBeVisible()
  await page.goBack()
  await expect(page.locator('[aria-busy]')).toHaveCount(3)
  await drawn(page)
  await expect.poll(() => distance(216)).toBeLessThan(2)
})

test('画面の上端をまたぐコードが、低い図に置き換わっても、下の文章は動かない', async ({ page, workspace }) => {
  const text = '段落\n\n'.repeat(40)
  const chain = Array.from({ length: 16 }, (_, i) => `a${i} --> a${i + 1}`).join('\n')
  const file = workspace.write('a.md', `${text}\`\`\`mermaid\nflowchart LR\n${chain}\n\`\`\`\n\n## 読んでいる節\n\n${text}`)
  const { promise: scrolled, resolve: draw } = Promise.withResolvers<void>()
  await page.route(/\/assets\/mermaid-/, async (route) => {
    await scrolled
    await route.continue()
  })
  await page.goto((await workspace.open(file)).url)
  const heading = page.getByRole('heading', { name: '読んでいる節' })
  await heading.evaluate((element) => scrollBy(0, element.getBoundingClientRect().top - 200))
  await nextFrame(page)

  draw()
  await drawn(page)

  const top = () => heading.evaluate((element) => element.getBoundingClientRect().top)
  await expect.poll(async () => Math.abs((await top()) - 200)).toBeLessThan(2)
})

test('図の中のリンクは、本文のリンクと同じように開く', async ({ page, workspace }) => {
  workspace.copySamples()
  await page.goto((await workspace.open('mermaid.md')).url)

  await page.getByRole('link', { name: '構文エラーの節' }).click()
  await expect(page.getByRole('heading', { name: '構文エラー' })).toBeInViewport()

  await page.getByText('スクリプトのリンク').click()
  await expect(page).toHaveTitle('mermaid.md')
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: 'GitHub記法の見本' }).click()
  await expect(page.getByRole('heading', { name: 'GitHub記法' })).toBeVisible()
})
