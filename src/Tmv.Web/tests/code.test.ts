import { expect, test } from 'vitest'
import { show, texts } from './show'

test.each([
  ['言語名', 'ts', 'const'],
  ['大文字の言語名', 'JS', 'const'],
  ['別名', 'csharp', 'const'],
  ['ファイル名', 'ts:src/a.ts', 'const'],
  ['続く情報', 'rust,ignore title="x"', 'const'],
])('コードを色分けする: %s', (_, info, keyword) => {
  const article = show(`\`\`\`${info}\nconst x = 1;\n\`\`\``)

  expect(texts(article, '.hljs-keyword')).toEqual([keyword])
  expect(article.querySelector('pre code')?.textContent).toBe('const x = 1;\n')
})

test('文字列とコメントは、キーワードと違う色になる', () => {
  const article = show('```js\nconst a = "b" // c\n```')
  const color = (selector: string) => getComputedStyle(article.querySelector(selector)!).color
  const colors = ['pre', '.hljs-keyword', '.hljs-string', '.hljs-comment'].map(color)
  expect(new Set(colors).size).toBe(4)
})

test.each([
  ['未対応の言語', '```brainfuck\n+[<b>x</b>]\n```', '+[<b>x</b>]\n'],
  ['言語なし', '```\n  <b>x</b>\n```', '  <b>x</b>\n'],
  ['字下げ', '    <b>x</b>', '<b>x</b>\n'],
  ['Mermaid', '```mermaid\ngraph TD; A-->B\n```', 'graph TD; A-->B\n'],
  ['閉じていない', '```\na', 'a'],
])('そのまま表示する: %s', (_, source, text) => {
  const code = show(source).querySelector('pre code')!
  expect(code.textContent).toBe(text)
  expect(code.children).toHaveLength(0)
})

test('コードの中のHTMLは、色分けしても要素にならない', () => {
  const article = show('```html\n<img src=x onerror="alert(1)">\n```')
  expect(article.querySelector('img')).toBeNull()
  expect(article.querySelector('code')?.textContent).toBe('<img src=x onerror="alert(1)">\n')
})
