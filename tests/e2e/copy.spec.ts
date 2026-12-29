import type { Page } from '@playwright/test'
import { expect, test } from './test.ts'

// ヘッドレスのブラウザーは、OSのクリップボードではなく、自分のメモリに書き込む。
test.use({ colorScheme: 'dark', permissions: ['clipboard-read', 'clipboard-write'] })

async function copy(page: Page, format: string) {
  await page.getByRole('button', { name: 'コピー' }).click()
  await page.getByRole('button', { name: format }).click()
  await expect(page.getByText(new RegExp(`${format}.*をコピーしました`))).toBeVisible()
}

const clipboardText = (page: Page) => page.evaluate(() => navigator.clipboard.readText())

test('Markdownは、ファイルの内容をそのままコピーする', async ({ page, workspace }) => {
  const source = '---\ntitle: 題名\n---\n\n# 文書A\r\n\n- [x] <b>項目</b>  \n\n\n[^1]: 使わない脚注\n'
  workspace.write('a.md', `\u{feff}${source}`)
  await page.goto((await workspace.open('a.md')).url)

  await copy(page, 'Markdown')

  expect(await clipboardText(page)).toBe(source)
})

test('テキストは、画面に見える文字だけをコピーする', async ({ page, workspace }) => {
  const source = [
    '# 見出し',
    '**強調** と [リンク](b.md) と脚注[^1]',
    '- 項目\n- [x] 済み\n  1. 一つ目\n  2. 二つ目',
    '| 列A | 列B |\n|---|---|\n| 1 | 2 |',
    '```js\nconst a = 1\n```',
    '前 ![ない画像](ない.png) 後 ![ある画像](images/square.png)',
    '<ol reversed><li>上</li><li>下</li></ol>',
    '<ol reversed start="9"><li>上</li><li value="5">中</li><li>下</li></ol>',
    '<details><summary>折りたたみ</summary>隠れた文</details>',
    '[^1]: 注',
  ].join('\n\n')
  workspace.copySamples()
  workspace.write('a.md', source)
  await page.goto((await workspace.open('a.md')).url)
  await expect(page.getByAltText('ない画像')).toHaveJSProperty('complete', true)

  await copy(page, 'テキスト')

  const lines = (await clipboardText(page)).split('\n').map((line) => line.trimEnd()).filter(Boolean)
  expect(lines).toEqual([
    '見出し',
    '強調 と リンク と脚注[1]',
    '• 項目',
    '☑ 済み',
    '  1. 一つ目',
    '  2. 二つ目',
    '列A\t列B',
    '1\t2',
    'const a = 1',
    '前 ない画像 後',
    '2. 上',
    '1. 下',
    '9. 上',
    '5. 中',
    '4. 下',
    '折りたたみ',
    '1. 注',
  ])
})

test.describe('書式付き', () => {
  /** CSSのない白いページの編集欄に貼り付ける。 */
  async function paste(page: Page) {
    const target = await page.context().newPage()
    await target.setContent('<!doctype html><div contenteditable></div>')
    const editor = target.locator('[contenteditable]')
    await editor.focus()
    await target.keyboard.press('ControlOrMeta+V')
    await expect(editor).not.toBeEmpty()
    return editor
  }

  test('CSSのない所に貼っても、見出し、表の罫線、コードの色が、白地に合う配色で残る', async ({ page, workspace }) => {
    const source = '# 見出し\n\n本文\n\n| 列A |\n|---|\n| `code` |\n\n```js\nconst a = 1\n```\n\n> [!NOTE]\n> 注意\n'
    workspace.write('a.md', source)
    await page.goto((await workspace.open('a.md')).url)

    await copy(page, '書式付き')
    const pasted = await paste(page)

    await expect(pasted.locator('h1')).toHaveText('見出し')
    await expect(pasted.locator('h1')).toHaveCSS('font-size', '32px')
    await expect(pasted.locator('td')).toHaveCSS('border-left', '1px solid rgb(209, 217, 224)')
    await expect(pasted.locator('td code')).toHaveCSS('background-color', 'rgb(240, 241, 243)')
    await expect(pasted.locator('pre')).toHaveCSS('background-color', 'rgb(246, 248, 250)')
    await expect(pasted.locator('pre')).toHaveText('const a = 1')
    await expect(pasted.getByText('const')).toHaveCSS('color', 'rgb(207, 34, 46)')
    await expect(pasted.getByText('注意').locator('..')).toHaveCSS('border-left', '4px solid rgb(9, 105, 218)')
    const html = await pasted.innerHTML()
    expect(html).not.toMatch(/light-dark|var\(/)
    expect(await clipboardText(page)).toContain('列A')
  })

  test('ダークテーマからでも、明るい画面で見える画像をコピーする', async ({ page, workspace }) => {
    const draw = (width: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20"/>`
    for (const [name, width] of [['明', 40], ['暗', 50], ['予備', 60]] as const) workspace.write(`${name}.svg`, draw(width))
    const light = '(prefers-color-scheme: light)'
    const dark = '(prefers-color-scheme: dark)'
    const external = 'https://img.example.com'
    const pictures = [
      `<source media="${light}" srcset="明.svg"><img alt="明だけ" src="暗.svg">`,
      `<source media="${dark}" srcset="暗.svg"><source media="${light}" srcset="明.svg"><img alt="両方" src="予備.svg">`,
      `<source media="${light} and (width < 1px)" srcset="予備.svg"><source media="${light} and (width >= 1px)" srcset="明.svg"><img alt="ほかの条件" src="暗.svg">`,
      `<source type="image/x-unknown" srcset="予備.svg"><source media="${light}" type="image/svg+xml" srcset="明.svg"><img alt="種類" src="暗.svg">`,
      `<source media="${light}" srcset="明.svg 2x"><img alt="密度" src="暗.svg" srcset="暗.svg 2x">`,
      `<source media="${light}" srcset="予備.svg 1w, 明.svg 4000w" sizes="1000px"><img alt="幅" src="暗.svg">`,
      `<source media="${light}" srcset="${external}/light.png"><img alt="外部" src="${external}/dark.png">`,
    ]
    workspace.write('a.md', ['# 見出し', ...pictures.map((picture) => `<picture>${picture}</picture>`)].join('\n\n'))
    // 外部の画像が応答しなくても、選ぶ画像は変わらない。
    await page.context().route(`${external}/**`, () => {})
    await page.goto((await workspace.open('a.md')).url, { waitUntil: 'commit' })

    await copy(page, '書式付き')
    const pasted = await paste(page)

    const width = (name: string) => pasted.getByAltText(name, { exact: true }).evaluate((image: HTMLImageElement) => image.width)
    for (const name of ['明だけ', '両方', 'ほかの条件', '種類']) expect(await width(name), name).toBe(40)
    expect(await width('密度')).toBe(20)
    expect(await width('幅')).toBe(10)
    await expect(pasted.getByAltText('外部')).toHaveAttribute('src', `${external}/light.png`)
  })

  test('テーマで色が変わるSVGも、明るい画面の色でコピーする', async ({ page, workspace }) => {
    const style = 'rect { fill: #010203 } @media (prefers-color-scheme: dark) { rect { fill: #ffffff } }'
    workspace.write('ロゴ.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><style>${style}</style><rect width="40" height="40"/></svg>`)
    workspace.write('a.md', '# 見出し\n\n![ロゴ](ロゴ.svg)\n')
    await page.goto((await workspace.open('a.md')).url)

    await copy(page, '書式付き')
    const pasted = await paste(page)

    const color = await pasted.getByAltText('ロゴ').evaluate(async (image: HTMLImageElement) => {
      await image.decode()
      const context = document.createElement('canvas').getContext('2d')!
      context.drawImage(image, 0, 0)
      return [...context.getImageData(10, 10, 1, 1).data]
    })
    expect(color).toEqual([1, 2, 3, 255])
  })

  test('`<picture>` の中の文字と要素も残す', async ({ page, workspace }) => {
    workspace.write('明.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>')
    const source = [
      '- どの <picture> 要素にも <img src="ない.png" alt="代わり"> が **必要**\n- 次の項目',
      '<picture>\n<source media="(prefers-color-scheme: dark)" srcset="明.svg">\n<img src="明.svg" alt="ロゴ">',
      '閉じ忘れた後の段落 <img src="明.svg" alt="後の画像">\n\n## 後の見出し',
    ]
    workspace.write('a.md', source.join('\n\n'))
    await page.goto((await workspace.open('a.md')).url)

    await copy(page, '書式付き')
    const pasted = await paste(page)

    await expect(pasted.getByRole('listitem')).toHaveText([/^どの\s+要素にも\s+代わり\s+が 必要$/, '次の項目'])
    await expect(pasted.getByText('必要')).toHaveCSS('font-weight', '600')
    await expect(pasted.getByText('閉じ忘れた後の段落')).toBeVisible()
    await expect(pasted.getByRole('heading')).toHaveText('後の見出し')
    for (const name of ['ロゴ', '後の画像']) await expect(pasted.getByAltText(name)).toHaveJSProperty('width', 40)
  })

  test('大きすぎて画像にできない図があっても、残りをコピーし、欠けた所が分かる', async ({ page, workspace }) => {
    const figure = (lines: number) => `\`\`\`mermaid\nflowchart TD\nA["${'行<br>'.repeat(lines)}"]\n\`\`\``
    workspace.write('a.md', ['前の文', figure(3000), '間の文', figure(9000), '後の文'].join('\n\n'))
    await page.goto((await workspace.open('a.md')).url)
    await expect(page.locator('.diagram svg')).toHaveCount(2)

    await copy(page, '書式付き')
    const pasted = await paste(page)

    for (const text of ['前の文', '間の文', '後の文']) await expect(pasted.getByText(text)).toBeVisible()
    await expect(pasted.getByText('図をコピーできませんでした')).toHaveCount(1)
    const figures = await pasted.getByAltText('図').evaluateAll((images) =>
      images.map((image) => [(image as HTMLImageElement).height, (image as HTMLImageElement).naturalHeight]),
    )
    expect(figures).toHaveLength(1)
    // 画面と同じ大きさで、文字が読める細かさのまま残る。
    expect(figures[0]![0]).toBeGreaterThan(40_000)
    expect(figures[0]![1]).toBeGreaterThanOrEqual(figures[0]![0]!)
  })

  test('画像と図を埋め込み、ローカルのファイルのURLを残さない', async ({ page, workspace }) => {
    workspace.copySamples()
    workspace.write('明.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>')
    workspace.write('暗.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"/>')
    const picture = '<picture><source media="(prefers-color-scheme: dark)" srcset="暗.svg"><img src="明.svg" alt="ロゴ"></picture>'
    workspace.write(
      'a.md',
      `![画像](images/square.png) ${picture} ![ない画像](ない.png) ![外部の画像](https://img.example.com/a.png)\n\n` +
        '```mermaid\nflowchart LR\nA[図] --> B\nclick A "links.md"\n```\n\n[文書](links.md) [ページ内](#見出し) [外部](https://example.com/)\n',
    )
    await page.route('https://img.example.com/**', (route) => route.abort())
    const { url } = await workspace.open('a.md')
    await page.goto(url)
    await expect(page.locator('.diagram svg')).toBeVisible()

    await copy(page, '書式付き')
    const pasted = await paste(page)

    for (const [name, width] of [['画像', 96], ['ロゴ', 40]] as const) {
      await expect(pasted.getByAltText(name, { exact: true })).toHaveJSProperty('width', width)
      await expect(pasted.getByAltText(name, { exact: true })).toHaveJSProperty('naturalWidth', width * 2)
    }
    expect((await pasted.getByAltText('図').boundingBox())!.width).toBeGreaterThan(100)
    await expect(pasted).toContainText('ない画像')
    await expect(pasted.getByRole('link')).toHaveText(['外部'])
    const sources = await pasted.locator('img').evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src.slice(0, 29)))
    expect(sources.sort()).toEqual(['data:image/png;base64,iVBORw0', 'data:image/png;base64,iVBORw0', 'data:image/png;base64,iVBORw0', 'https://img.example.com/a.png'])
    const html = await page.evaluate(async () => (await (await navigator.clipboard.read())[0]!.getType('text/html')).text())
    expect(html).not.toContain(new URL(url).pathname.split('/')[1])
    expect(html).not.toContain('127.0.0.1')
    expect(html).not.toContain('<button')
  })
})

test('コピーできなければ、エラーを見せる', async ({ page, workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  await page.goto((await workspace.open('a.md')).url)
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('拒否された'))
  })

  await page.getByRole('button', { name: 'コピー' }).click()
  await page.getByRole('button', { name: 'Markdown' }).click()

  await expect(page.getByRole('alert')).toContainText('コピーできませんでした: 拒否された')
  await page.getByRole('button', { name: '閉じる' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('キーボードだけでコピーし、元のボタンに戻る', async ({ page, workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  await page.goto((await workspace.open('a.md')).url)
  const opener = page.getByRole('button', { name: 'コピー' })

  await opener.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')

  await expect(page.getByText('Markdownをコピーしました')).toBeVisible()
  await expect(opener).toBeFocused()
  await expect(page.getByRole('button', { name: 'テキスト' })).toBeHidden()
})
