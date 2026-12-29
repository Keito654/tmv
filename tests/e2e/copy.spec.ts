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
    '<details><summary>折りたたみ</summary>隠れた文</details>',
    '[^1]: 注',
  ].join('\n\n')
  workspace.write('a.md', source)
  await page.goto((await workspace.open('a.md')).url)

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
    '折りたたみ',
    '1. 注',
  ])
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
