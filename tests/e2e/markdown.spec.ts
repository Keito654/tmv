import type { Page } from '@playwright/test'
import { expect, nextFrame, test } from './test.ts'

test.beforeEach(({ workspace }) => workspace.copySamples())

test('見本を表示し、本文の外部画像のほかは外部と通信しない', async ({ context, page, workspace }) => {
  const external: string[] = []
  const problems: string[] = []
  await context.route(
    ({ hostname }) => hostname !== '127.0.0.1',
    (route) => {
      external.push(route.request().url())
      return route.abort()
    },
  )
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) problems.push(message.text())
  })

  for (const [file, heading] of [
    ['basic.md', '基本記法'],
    ['github.md', 'GitHub記法'],
    ['alerts.md', 'GitHub Alerts'],
    ['code.md', 'コード'],
    ['html.md', '生HTML'],
    ['links.md', 'リンク'],
    ['mermaid.md', 'Mermaid'],
    ['frontmatter.md', 'frontmatter'],
  ] as const) {
    const session = await workspace.open(file)
    await page.goto(session.url, { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible()
    await expect(page.locator('[aria-busy]')).toHaveCount(0)
    await expect(page).toHaveTitle(file)
  }

  expect(external).toEqual(['https://img.example.com/badge.svg'])
  expect(problems).toEqual([])
})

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
  test('別の文書へ同じタブで移り、「戻る」で読んでいた位置に戻る', { tag: '@all-os' }, async ({ page, workspace }) => {
    const filler = (name: string) => Array.from({ length: 80 }, (_, i) => `${name}の段落 ${i}\n`).join('\n')
    workspace.write('a.md', `![図](images/figure.svg)\n\n${filler('前')}\n[次へ](別のフォルダー/b.md#目的の節)\n\n${filler('後')}`)
    workspace.write('別のフォルダー/b.md', `# 文書B\n\n${filler('B')}\n## 目的の節\n\n[上のフォルダーへ](../a.md)\n\n${filler('C')}`)
    await page.goto((await workspace.open('a.md')).url)
    const link = page.getByRole('link', { name: '次へ' })
    const top = () => link.evaluate((element) => element.getBoundingClientRect().top)
    await link.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    const before = await top()

    await link.click()
    await expect(page.getByRole('heading', { name: '目的の節' })).toBeInViewport()
    await expect(page.getByRole('heading', { name: '文書B' })).not.toBeInViewport()

    await page.goBack()
    await expect(page.getByAltText('図')).toHaveJSProperty('complete', true)
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThan(2)

    await page.goForward()
    await expect(page.getByRole('heading', { name: '目的の節' })).toBeInViewport()
    await page.getByRole('link', { name: '上のフォルダーへ' }).click()
    await expect(page.getByAltText('図')).toBeInViewport()
    expect(page.context().pages()).toHaveLength(1)
  })

  test('見出しを付けたURLを直接開くと、その位置を表示する', async ({ page, workspace }) => {
    const session = await workspace.open('github.md')

    await page.goto(`${session.url}#重複-1`)

    await expect(page.getByRole('heading', { name: '重複' }).nth(1)).toBeInViewport()
    await expect(page.getByRole('heading', { name: 'GitHub記法' })).not.toBeInViewport()
  })

  test('ページ内リンクで移動し、「戻る」で戻る', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1000, height: 300 })
    await page.goto((await workspace.open('github.md')).url)
    const top = page.getByRole('heading', { name: 'GitHub記法' })
    const link = page.getByRole('link', { name: '折りたたみの中' })
    const target = page.getByRole('heading', { name: '折りたたみの中の見出し' })
    await expect(target).toBeHidden()

    await link.click()
    await expect(target).toBeInViewport()

    await page.goBack()
    await expect(top).toBeInViewport()
    await page.goForward()
    await expect(target).toBeInViewport()

    // URLが変わらない、2回目の同じリンク。
    await page.evaluate(() => scrollTo(0, 0))
    await expect(top).toBeInViewport()
    await link.click()
    await expect(target).toBeInViewport()
  })

  test('動かした直後に目次で移っても、「戻る」で離れた位置に戻る', async ({ page, workspace }) => {
    const text = '段落\n\n'.repeat(60)
    const file = workspace.write('a.md', `[節へ](#節)\n\n${text}## 節\n\n${text}`)
    await page.goto((await workspace.open(file)).url)
    const section = page.getByRole('heading', { name: '節' })

    await page.getByRole('link', { name: '節へ' }).evaluate((link: HTMLElement) => {
      scrollTo(0, 300)
      link.click()
    })
    await expect(section).toBeInViewport()
    await page.goBack()

    await expect.poll(() => page.evaluate(() => scrollY)).toBe(300)
  })

  test('見出しから動かした位置に、「戻る」の後の「進む」で戻る', async ({ page, workspace }) => {
    const text = '段落\n\n'.repeat(60)
    const file = workspace.write('a.md', `[節へ](#節)\n\n${text}## 節\n\n${text}`)
    await page.goto((await workspace.open(file)).url)
    const link = page.getByRole('link', { name: '節へ' })
    const top = () => page.getByRole('heading', { name: '節' }).evaluate((element) => Math.round(element.getBoundingClientRect().top))
    await link.click()
    await expect.poll(top).toBe(16)

    await page.evaluate(() => scrollBy(0, 200))
    await page.waitForTimeout(500)
    await page.goBack()
    await expect(link).toBeInViewport()
    await page.goForward()

    await expect.poll(top).toBe(-184)
  })

  test('ブラウザーが、取っておいた文書を先頭から見せても、離れた位置に戻す', async ({ page, workspace }) => {
    await page.goto((await workspace.open('github.md')).url)
    await page.getByRole('heading', { name: '脚注' }).scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
    const left = await page.evaluate(() => scrollY)
    expect(left).toBeGreaterThan(0)

    // Safariの「戻る」。ほかのブラウザーでは起こせない。
    await page.evaluate(() => {
      scrollTo(0, 0)
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })

    expect(Math.abs((await page.evaluate(() => scrollY)) - left)).toBeLessThan(2)
  })

  test('見出しに着いた後、下の本文が伸びるのと同時に動かしても、スクロールを止めない', async ({ page, workspace }) => {
    const text = '段落\n\n'.repeat(60)
    // 前の見出しの高さで、目的の見出しの位置に端数を付ける。
    const file = workspace.write(
      'a.md',
      `${'## 前\n\n'.repeat(4)}${text}## 節\n\n<details><summary>下</summary>\n\n${text}</details>\n\n${text}`,
    )
    const session = await workspace.open(file)
    await page.goto(`${session.url}#節`)
    const heading = page.getByRole('heading', { name: '節' })
    await expect(heading).toBeInViewport()
    const top = () => heading.evaluate((element) => element.getBoundingClientRect().top)
    const before = await top()

    await page.evaluate(() => {
      document.querySelector('details')!.open = true
      scrollBy({ top: 500, behavior: 'smooth' })
    })

    await expect.poll(async () => Math.round(before - (await top()))).toBe(500)
  })

  test('見出しに着いた後、下の本文が一度縮んでも、元の高さになれば見出しの位置に戻る', async ({ page, workspace }) => {
    const text = '段落\n\n'.repeat(60)
    const file = workspace.write('a.md', `${text}## 節\n\n<details open><summary>下</summary>\n\n${text}</details>\n`)
    const session = await workspace.open(file)
    await page.goto(`${session.url}#節`)
    const top = () => page.getByRole('heading', { name: '節' }).evaluate((element) => Math.round(element.getBoundingClientRect().top))
    await expect.poll(top).toBe(16)
    // 高いコードが低い図に置き換わると、続きを描くまで本文が短くなる。
    const open = (value: boolean) => page.locator('details').evaluate((details: HTMLDetailsElement, value) => {
      details.open = value
      return scrollY
    }, value)

    await open(false)
    await nextFrame(page)
    expect(await top()).toBeGreaterThan(100)
    await open(true)

    await expect.poll(top).toBe(16)
  })

  test('見出しに着いた後、上の本文が縮んでから同じフレームで元の高さに戻っても、見出しを見せ続ける', async ({ page, workspace }) => {
    const text = '段落\n\n'.repeat(60)
    const file = workspace.write('a.md', `<div>\n\n${text}</div>\n\n${text}## 節\n\n${text}`)
    await page.goto(`${(await workspace.open(file)).url}#節`)
    const top = () => page.getByRole('heading', { name: '節' }).evaluate((element) => Math.round(element.getBoundingClientRect().top))
    await expect.poll(top).toBe(16)

    // 図が次々に描かれるときと同じように、中身を入れ替え、続きを入れる前に大きさを測る。
    await page.evaluate(async () => {
      const above = document.querySelector('article div')!
      const content = [...above.children]
      above.replaceChildren()
      document.body.getBoundingClientRect()
      await null
      above.replaceChildren(...content)
    })
    await nextFrame(page)

    expect(await top()).toBe(16)
  })

  test('1 pxずつゆっくり動かしても、引き戻さない', async ({ page, workspace }) => {
    await page.goto((await workspace.open('github.md')).url)
    await expect(page.getByRole('heading', { name: 'GitHub記法' })).toBeVisible()

    const moved = await page.evaluate(async () => {
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => {
          addEventListener('scrollend', resolve, { once: true })
          scrollBy(0, 1)
        })
      }
      return scrollY
    })

    expect(moved).toBe(5)
  })

  test('スクロールが終わる前に再読み込みしても、離れたときの位置に戻る', async ({ page, workspace }) => {
    await page.goto((await workspace.open('github.md')).url)
    await expect(page.getByRole('heading', { name: 'GitHub記法' })).toBeVisible()

    // キーで末尾へ移ると、WebKitは止まるまでに1秒より長くかかる。
    const reloaded = page.waitForEvent('load')
    const left = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
          requestAnimationFrame(function wait() {
            if (scrollY < 100) return requestAnimationFrame(wait)
            resolve(scrollY)
            return location.reload()
          })
        }),
    )
    await reloaded

    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(Math.floor(left))
  })

  test('画像を読み込む前に移った位置を、読み込んだ後も保つ', async ({ page, workspace }) => {
    workspace.write('高い.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="900"/>')
    const images = Array.from({ length: 3 }, (_, i) => `![図${i}](高い.svg)\n`).join('\n')
    const file = workspace.write('a.md', `# 文書A\n\n<div>\n\n${images}\n</div>\n\n## 節\n\n[次へ](b.md)\n\n${images}`)
    workspace.write('b.md', '# 文書B\n')
    await page.route('**/file/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300))
      await route.continue()
    })
    const session = await workspace.open(file)
    const heading = page.getByRole('heading', { name: '節' })
    const top = () => heading.evaluate((element) => Math.round(element.getBoundingClientRect().top))
    const loaded = () => expect(page.getByAltText('図2').last()).toHaveJSProperty('naturalHeight', 900)

    await page.goto(`${session.url}#節`)
    await loaded()
    await expect.poll(top).toBe(16)

    await page.evaluate(() => scrollBy(0, -200))
    await page.getByRole('link', { name: '次へ' }).click()
    await expect(page.getByRole('heading', { name: '文書B' })).toBeVisible()
    await page.goBack()
    await loaded()
    await expect.poll(top).toBe(216)
  })

  test.describe('画像が次々に届く間', () => {
    const count = 40
    const text = '段落\n\n'.repeat(60)

    test.beforeEach(async ({ page, workspace }) => {
      workspace.write('絵.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="300"/>')
      const images = Array.from({ length: count }, (_, i) => `![図${i}](絵.svg?${i})\n`).join('\n')
      // 前の見出しの高さで、目的の見出しの位置に端数を付ける。
      const file = workspace.write('a.md', `[節へ](#節)\n\n${'## 前\n\n'.repeat(4)}${images}\n${text}## 節\n\n${text}`)
      await page.route('**/file/**', async (route) => {
        const index = Number(new URL(route.request().url()).search.slice(1))
        await new Promise((resolve) => setTimeout(resolve, 50 + index * 10))
        await route.continue()
      })
      await page.goto((await workspace.open(file)).url, { waitUntil: 'commit' })
      await page.getByRole('link', { name: '節へ' }).click()
    })

    const top = (page: Page) => page.getByRole('heading', { name: '節' }).evaluate((element) => element.getBoundingClientRect().top)
    const loaded = (page: Page) => expect(page.getByAltText(`図${count - 1}`)).toHaveJSProperty('naturalHeight', 300)

    test('目次を押すと、押した見出しに着く', async ({ page }) => {
      await loaded(page)

      await expect.poll(async () => Math.abs((await top(page)) - 16)).toBeLessThan(2)
    })

    test('ホイールを回すと、回した分だけ動く', async ({ page }) => {
      await expect(page.getByRole('heading', { name: '節' })).toBeInViewport()
      for (let i = 0; i < 10; i++) {
        await page.mouse.wheel(0, -50)
        await page.waitForTimeout(40)
      }
      await loaded(page)

      await expect.poll(async () => Math.abs((await top(page)) - 516)).toBeLessThan(5)
    })

    test('キーで動かすと、読み込みが終わった後と同じだけ動く', async ({ page }) => {
      await page.keyboard.press('PageDown')
      await loaded(page)
      await page.waitForTimeout(500)
      const first = await top(page)
      await page.keyboard.press('PageDown')

      await expect.poll(async () => Math.abs((await top(page)) - first - (first - 16))).toBeLessThan(5)
      expect(first).toBeLessThan(-300)
    })
  })

  test.describe('読んでいる所より上の本文が、後から伸び縮みするとき', () => {
    const text = `${'文章。'.repeat(60)}\n\n`.repeat(30)
    const top = (page: Page) => page.getByRole('heading', { name: '節' }).evaluate((element) => Math.round(element.getBoundingClientRect().top))
    /** 画像や図が届いたときのように、上の本文を伸ばすか縮める。 */
    const resizeAbove = async (page: Page, open: boolean) => {
      await page.locator('details').first().evaluate((details: HTMLDetailsElement, open) => {
        details.open = open
      }, open)
      await nextFrame(page)
    }

    test.beforeEach(async ({ page, workspace }) => {
      const file = workspace.write(
        'a.md',
        `# 題\n\n[節へ](#節)\n\n<details><summary>上</summary>\n\n${text}</details>\n\n${text}## 節\n\n前の段落\n\n後の段落\n\n${text}終わり\n`,
      )
      await page.goto(`${(await workspace.open(file)).url}#節`)
      await expect.poll(() => top(page)).toBe(16)
    })

    const presses = {
      '段落の間を押した': (page: Page, x: number, y: number) => page.mouse.click(x, y),
      '段落をまたいで文字を選んだ': async (page: Page, x: number, y: number) => {
        await page.mouse.move(x, y - 20)
        await page.mouse.down()
        await page.mouse.move(x + 40, y + 20, { steps: 5 })
        await page.mouse.up()
        expect(await page.evaluate(() => getSelection()!.toString())).toContain('段落')
      },
    }
    for (const [name, press] of Object.entries(presses)) {
      test(`${name}後も、読んでいる所を動かさない`, async ({ page }) => {
        const { x, y, height } = (await page.getByText('前の段落').boundingBox())!
        await press(page, x + 10, y + height + 8)

        await resizeAbove(page, true)
        expect(await top(page)).toBe(16)
        await page.setViewportSize({ width: 600, height: 720 })
        await expect.poll(() => top(page)).toBe(16)
      })
    }

    test('上へ通り過ぎた折りたたみを、残ったフォーカスからSpaceで開いても、読んでいる所を動かさない', async ({ page }) => {
      await page.locator('summary').evaluate((summary) => summary.focus({ preventScroll: true }))

      await page.keyboard.press('Space')

      await expect(page.locator('details')).toHaveAttribute('open')
      await nextFrame(page)
      expect(await top(page)).toBe(16)
    })

    test.describe('動かし続けている間', () => {
      const wheel = async (page: Page, by: number, each = async () => {}) => {
        for (let i = 0; i < 40; i++) {
          await page.mouse.wheel(0, by)
          await nextFrame(page)
          await each()
        }
      }
      const title = (page: Page) => page.getByRole('heading', { name: '題' })

      test('伸びても、ホイールを回し続ければ、本文の先頭まで動く', async ({ page }) => {
        await page.mouse.wheel(0, -10)
        await resizeAbove(page, true)
        await wheel(page, -500)

        await expect(title(page)).toBeInViewport()
      })

      test('伸びても、Homeで本文の先頭まで動き、続けて目次から移れる', async ({ page }) => {
        await page.mouse.wheel(0, -10)
        await resizeAbove(page, true)
        await page.keyboard.press('Home')

        await expect(title(page)).toBeInViewport()
        await page.getByRole('link', { name: '節へ' }).click()
        await expect.poll(() => top(page)).toBe(16)
      })

      test('伸びても縮んでも、本文の端より外の空白を見せない', async ({ page }) => {
        const article = page.getByRole('article')
        const blanks: number[] = []
        const measure = async () => {
          const { above, below } = await article.evaluate((element) => {
            const { top, bottom } = element.getBoundingClientRect()
            return { above: top, below: innerHeight - bottom }
          })
          // 本文の外側の余白は、上が32 px、下が64 px。
          blanks.push(above - 32, below - 64)
        }

        await page.mouse.wheel(0, 10)
        await resizeAbove(page, true)
        await wheel(page, 500, measure)
        await resizeAbove(page, false)
        await wheel(page, -500, measure)

        expect(Math.max(...blanks)).toBeLessThan(2)
      })
    })
  })

  test('画面の上端で切れた折りたたみを開くと、中身がその下に見える', async ({ page, workspace }) => {
    const text = '段落\n\n'.repeat(60)
    const file = workspace.write('a.md', `${text}<details><summary>見出し</summary>\n\n最初の行\n\n${text}</details>\n\n${text}`)
    await page.goto((await workspace.open(file)).url)
    const summary = page.getByText('見出し')
    const { x, height } = await summary.evaluate((element) => {
      scrollTo(0, scrollY + element.getBoundingClientRect().top + 10)
      return element.getBoundingClientRect()
    })
    await nextFrame(page)

    await page.mouse.click(x + 30, height - 15)

    await expect(page.getByText('最初の行')).toBeInViewport()
  })

  test('文字のない見出しがあっても、文書と「#」へのリンクは先頭から表示し、「戻る」で元の位置に戻る', async ({ page, workspace }) => {
    const filler = Array.from({ length: 80 }, (_, i) => `段落 ${i}\n`).join('\n')
    workspace.write('a.md', `# 文書\n\n${filler}\n## ![図](a.png)\n\n## 🎉\n\n## \n\n${filler}\n[先頭へ](#)\n`)
    await page.goto((await workspace.open('a.md')).url)
    const top = page.getByRole('heading', { name: '文書' })
    const link = page.getByRole('link', { name: '先頭へ' })
    await expect(top).toBeInViewport()

    await link.scrollIntoViewIfNeeded()
    await expect(top).not.toBeInViewport()
    await link.click()
    await expect(top).toBeInViewport()

    // 「#」だけのリンクは、前後のURLの `location.hash` がどちらも空になる。
    await page.goBack()
    await expect(link).toBeInViewport()
    await expect(top).not.toBeInViewport()
    await page.goForward()
    await expect(top).toBeInViewport()
  })

  test('横に長い表の、見えない列にある目印へ移ると、その列を見せる', async ({ page, workspace }) => {
    const row = (first: string, cell = first, last = cell) => `| ${first} |${` ${cell} |`.repeat(30)} ${last} |\n`
    const table = row('列の見出し') + row('---') + row('<a id="左">左端</a>', '長い中身の列', '[左端へ](#左) <a id="右">右端</a>')
    const file = workspace.write('a.md', `[右端へ](#右)\n\n${'段落\n\n'.repeat(60)}${table}\n${'段落\n\n'.repeat(60)}`)
    await page.goto((await workspace.open(file)).url)
    const [left, right] = [page.getByText('左端', { exact: true }), page.getByText('右端', { exact: true })]

    await page.getByRole('link', { name: '右端へ' }).click()
    await expect(right).toBeInViewport()
    await expect(left).not.toBeInViewport()
    await page.getByRole('link', { name: '左端へ' }).click()
    await expect(left).toBeInViewport()
  })

  test('脚注と本文を往復する', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1000, height: 300 })
    await page.goto((await workspace.open('github.md')).url)
    const reference = page.getByRole('link', { name: '[2]' })
    const note = page.getByRole('listitem').filter({ hasText: '名前を付けた脚注です' })

    await reference.click()
    await expect(note).toBeInViewport()
    await expect(reference).not.toBeInViewport()

    // 移動した先から、キーボードで続けて戻れる。
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(reference).toBeInViewport()
    await expect(note).not.toBeInViewport()
  })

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
  await expect(page.getByRole('article').locator('iframe, form, button')).toHaveCount(0)
})
