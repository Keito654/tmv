import type { Page } from '@playwright/test'
import { rmSync } from 'node:fs'
import { expect, nextFrame, test } from './test.ts'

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

test('テーマで `<picture>` の高さが入れ替わっても、読んでいる所を保つ', async ({ page, workspace }) => {
  const sizes = { '前・明': 900, '前・暗': 100, '後・明': 100, '後・暗': 900 }
  for (const [name, height] of Object.entries(sizes)) {
    workspace.write(`${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="${height}"/>`)
  }
  const picture = (name: string) =>
    `<picture><source media="(prefers-color-scheme: dark)" srcset="${name}・暗.svg"><img src="${name}・明.svg" alt="${name}"></picture>\n\n`
  workspace.write('a.md', `${picture('前')}${picture('後')}${'段落\n\n'.repeat(60)}## 節\n\n${'段落\n\n'.repeat(5)}`)
  await page.goto((await workspace.open('a.md')).url)
  await expect(page.getByAltText('前')).toHaveJSProperty('naturalHeight', 900)
  await expect(page.getByAltText('後')).toHaveJSProperty('naturalHeight', 100)
  const heading = page.getByRole('heading', { name: '節' })
  const top = () => heading.evaluate((element) => Math.round(element.getBoundingClientRect().top))
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await nextFrame(page)
  const before = await top()

  // 低くなる画像が先に届き、高くなる画像が届くまで描画しない。
  await page.route('**/後・暗.svg', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300))
    await route.continue()
  })
  await page.evaluate(
    () =>
      document.startViewTransition(async () => {
        const loaded = [...document.images].map((image) => new Promise((resolve) => image.addEventListener('load', resolve, { once: true })))
        document.querySelector<HTMLElement>('[title="ダークテーマにする"]')!.click()
        await loaded[0]
        document.body.getBoundingClientRect()
        await loaded[1]
      }).finished,
  )

  expect(await top()).toBe(before)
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

test.describe('読み直し', () => {
  const reload = (page: Page) => page.getByRole('button', { name: 'ファイルを読み直す' }).click()
  const paragraphs = (name: string) => Array.from({ length: 40 }, (_, i) => `${name}の段落 ${i}\n`).join('\n')
  const square = (size: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"/>`

  test('編集した文書と画像を表示し、上に段落が増えても、読んでいた所を保つ', { tag: '@all-os' }, async ({ page, workspace }) => {
    workspace.write('図.svg', square(30))
    workspace.write('a.md', `# 文書A\n\n![図](図.svg)\n\n${paragraphs('前')}\n## 読んでいる節\n\n${paragraphs('後')}`)
    await page.goto((await workspace.open('a.md')).url)
    await expect(page.getByAltText('図')).toHaveJSProperty('naturalWidth', 30)
    const heading = page.getByRole('heading', { name: '読んでいる節' })
    const top = () => heading.evaluate((element) => Math.round(element.getBoundingClientRect().top))
    await heading.evaluate((element) => element.scrollIntoView())
    const before = await top()

    workspace.write('図.svg', square(300))
    workspace.write('a.md', `# 文書A\n\n${paragraphs('増えた')}\n![図](図.svg)\n\n${paragraphs('前')}\n## 読んでいる節\n\n書き足した文\n\n${paragraphs('後')}`)
    await reload(page)

    await expect(page.getByText('書き足した文')).toBeInViewport()
    await expect(page.getByText('読み直しました')).toBeVisible()
    await expect(page.getByAltText('図')).toHaveJSProperty('naturalWidth', 300)
    await expect.poll(top).toBe(before)
  })

  for (const [result, image] of [
    ['届いて', '![図](図.svg)'],
    ['読み込めないと分かって', '<img src="ない.png" alt="図" height="300">'],
  ]) {
    test(`画像がすぐに${result}、本文が元の高さに戻っても、読んでいた所を保つ`, async ({ page, workspace }) => {
      workspace.write('図.svg', square(300))
      workspace.write('a.md', `${image}\n\n${paragraphs('前')}\n## 読んでいる節\n\n${paragraphs('後')}`)
      await page.goto((await workspace.open('a.md')).url)
      await expect(page.getByAltText('図')).toHaveJSProperty('complete', true)
      const heading = page.getByRole('heading', { name: '読んでいる節' })
      await heading.evaluate((element) => scrollBy(0, element.getBoundingClientRect().top - 100))
      await nextFrame(page)

      // 次のフレームより先に結果が出るように、それまで描画を止める。
      await page.evaluate(
        () =>
          document.startViewTransition(async () => {
            const finished = new Promise((resolve) => {
              for (const type of ['load', 'error']) document.addEventListener(type, resolve, { capture: true, once: true })
            })
            document.querySelector<HTMLElement>('[title="ファイルを読み直す"]')!.click()
            await finished
          }).finished,
      )

      const top = await heading.evaluate((element) => element.getBoundingClientRect().top)
      expect(Math.abs(top - 100)).toBeLessThan(2)
    })
  }

  test('同じ文章が繰り返される文書を、動かした直後に読み直しても、読んでいた所を保つ', async ({ page, workspace }) => {
    const sections = (name: string) => Array.from({ length: 30 }, (_, i) => `## ${name}${i}\n\n次のとおりです。\n\n${name}の説明 ${i}\n`).join('\n')
    workspace.write('a.md', sections('節'))
    await page.goto((await workspace.open('a.md')).url)
    const heading = page.getByRole('heading', { name: '節20' })
    await expect(heading).toBeVisible()
    workspace.write('a.md', sections('別の章') + sections('節'))

    // 画面の中で始まる最初の要素は、どの節にもある文章。
    // `scroll` が届くより先に本文が替わるように、それまで描画を止める。
    await heading.evaluate(
      (element) =>
        document.startViewTransition(async () => {
          const replaced = new Promise((resolve) => new MutationObserver(resolve).observe(element.parentElement!, { childList: true }))
          scrollBy(0, element.getBoundingClientRect().top + 10)
          document.querySelector<HTMLElement>('[title="ファイルを読み直す"]')!.click()
          await replaced
        }).finished,
    )

    await expect(page.getByText('読み直しました')).toBeVisible()
    await expect.poll(() => heading.evaluate((element) => Math.abs(element.getBoundingClientRect().top + 10))).toBeLessThan(2)
  })

  test('開いた折りたたみの中を読んでいて、その中の上に段落が増えても、読んでいた所を保つ', async ({ page, workspace }) => {
    const document = (above: string) => `${above}\n<details><summary>詳細</summary>\n\n${above}\n${paragraphs('中')}\n</details>\n\n${paragraphs('後')}`
    workspace.write('a.md', document('前の段落\n'))
    await page.goto((await workspace.open('a.md')).url)
    await page.getByText('詳細').click()
    const reading = page.getByText('中の段落 30')
    await reading.evaluate((element) => scrollBy(0, element.getBoundingClientRect().top - 100))
    await nextFrame(page)

    workspace.write('a.md', document(paragraphs('増えた')))
    await reload(page)

    await expect(page.getByText('読み直しました')).toBeVisible()
    await expect.poll(() => reading.evaluate((element) => Math.abs(element.getBoundingClientRect().top - 100))).toBeLessThan(2)
  })

  test('末尾を読んでいて、その段落が消えても、残った文書の末尾を見せる', async ({ page, workspace }) => {
    workspace.write('a.md', `${paragraphs('前')}\n${paragraphs('後')}`)
    await page.goto((await workspace.open('a.md')).url)
    await page.getByText('後の段落 39').scrollIntoViewIfNeeded()

    workspace.write('a.md', paragraphs('前'))
    await reload(page)

    await expect(page.getByText('後の段落')).toHaveCount(0)
    await expect(page.getByText('前の段落 39')).toBeInViewport()
  })

  test('ファイルがなくなっていれば、表示を残したままエラーを見せ、次に成功すれば消す', async ({ page, workspace }) => {
    const file = workspace.write('a.md', '# 文書A\n')
    await page.goto((await workspace.open('a.md')).url)
    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()

    rmSync(file)
    await reload(page)
    await expect(page.getByRole('alert')).toContainText('ファイルが見つかりません')
    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()

    workspace.write('a.md', '# 書き直した文書\n')
    await reload(page)
    await expect(page.getByRole('heading', { name: '書き直した文書' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('最初に開けなかったページでも、ファイルができれば表示する', async ({ page, workspace }) => {
    workspace.write('a.md', '[ない文書](b.md)\n')
    await page.goto((await workspace.open('a.md')).url)
    await page.getByRole('link', { name: 'ない文書' }).click()
    await expect(page.getByRole('alert')).toContainText('ファイルが見つかりません')

    workspace.write('b.md', '# 文書B\n')
    await reload(page)

    await expect(page.getByRole('heading', { name: '文書B' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})
