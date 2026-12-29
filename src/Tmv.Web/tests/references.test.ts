import { describe, expect, test } from 'vitest'
import { attributes, show } from './show'

describe('リンク', () => {
  test.each([
    ['隣の文書', '[x](b.md)', '/token/view/docs/b.md'],
    ['見出しの付いた文書', '[x](sub/b.markdown#見出し)', '/token/view/docs/sub/b.markdown#%E8%A6%8B%E5%87%BA%E3%81%97'],
    ['上のフォルダー', '[x](../b.md)', '/token/view/b.md'],
    ['一番上を越えて上がる', '[x](../../../b.md)', '/token/view/b.md'],
    ['絶対パス', '[x](/Users/a/b.md)', '/token/view/Users/a/b.md'],
    ['空白と日本語', '[x](<別の 文書.md>)', '/token/view/docs/%E5%88%A5%E3%81%AE%20%E6%96%87%E6%9B%B8.md'],
    ['符号化した記号', '[x](a%23b%3Fc.md)', '/token/view/docs/a%23b%3Fc.md'],
    ['符号化されていない%', '[x](100%.md)', '/token/view/docs/100%25.md'],
    ['ページ内', '[x](#見出し)', '#%E8%A6%8B%E5%87%BA%E3%81%97'],
    ['メール', '[x](mailto:a@example.com)', 'mailto:a@example.com'],
  ])('同じタブで開く: %s', (_, source, href) => {
    const link = show(source).querySelector('a')!
    expect(link.getAttribute('href')).toBe(href)
    expect(link.target).toBe('')
  })

  test.each([
    ['Markdown以外のファイル', '[x](../a.pdf#page=2)', '/token/file/a.pdf#page=2'],
    ['拡張子のないファイル', '[x](LICENSE)', '/token/file/docs/LICENSE'],
    ['フォルダー', '[x](src/)', '/token/file/docs/src/'],
    ['外部のサイト', '[x](https://example.com/a.md)', 'https://example.com/a.md'],
    ['スキームを省いた外部のサイト', '[x](//example.com/a)', 'https://example.com/a'],
    ['生HTML', '<a href="https://example.com/" target="_self" rel="opener">x</a>', 'https://example.com/'],
  ])('新しいタブで開き、元のページを渡さない: %s', (_, source, href) => {
    const link = show(source).querySelector('a')!
    expect(link.getAttribute('href')).toBe(href)
    expect(link.target).toBe('_blank')
    expect(link.relList.contains('noopener')).toBe(true)
  })

  test.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'vbscript:x',
    'data:text/html,x',
    'file:///etc/hosts',
    'blob:http://127.0.0.1/x',
    'vscode://file/a',
  ])('開かせない: %s', (url) => {
    const article = show(`[markdown](<${url}>)\n\n<a href="${url}">html</a>`)
    expect(attributes(article, 'a', 'href')).toEqual([null, null])
  })
})

describe('画像', () => {
  test.each([
    ['相対パス', '![x](images/a.png)', '/token/file/docs/images/a.png'],
    ['上のフォルダー', '![x](../a.png?raw=true)', '/token/file/a.png?raw=true'],
    ['絶対パス', '![x](/tmp/a.png)', '/token/file/tmp/a.png'],
    ['https', '![x](https://image.invalid/a.png)', 'https://image.invalid/a.png'],
    ['data', '![x](data:image/svg+xml;base64,PHN2Zy8+)', 'data:image/svg+xml;base64,PHN2Zy8+'],
    ['生HTML', '<img src="a.png" width="10">', '/token/file/docs/a.png'],
  ])('表示する: %s', (_, source, src) => {
    expect(attributes(show(source), 'img', 'src')).toEqual([src])
  })

  test.each(['http://image.invalid/a.png', 'javascript:alert(1)', 'data:text/html,x', 'file:///a.png'])(
    '読み込まず、代わりの文字を残す: %s',
    (url) => {
      const image = show(`![代わり](${url})`).querySelector('img')!
      expect(image.hasAttribute('src')).toBe(false)
      expect(image.alt).toBe('代わり')
    },
  )

  test('pictureは、条件ごとの画像を保つ', () => {
    const article = show(
      '<picture><source media="(prefers-color-scheme: dark)" srcset="dark.png, ../dark@2x.png 2x, http://image.invalid/a.png 3x"><img src="light.png" srcset="https://image.invalid/b.png 2x"></picture>',
    )
    expect(attributes(article, 'source', 'srcset')).toEqual(['/token/file/docs/dark.png, /token/file/dark@2x.png 2x'])
    expect(attributes(article, 'source', 'media')).toEqual(['(prefers-color-scheme: dark)'])
    expect(attributes(article, 'img', 'srcset')).toEqual(['https://image.invalid/b.png 2x'])
  })
})

describe('Windowsのパス', () => {
  test.each([
    ['相対パス', '[x](b.md)', '/token/view/C:/docs/b.md'],
    ['一番上を越えて上がる', '[x](../../../b.md)', '/token/view/C:/b.md'],
    ['同じドライブの絶対パス', '[x](/b.md)', '/token/view/C:/b.md'],
    ['ドライブから書いた絶対パス', '[x](D:/b.md)', '/token/view/D:/b.md'],
  ])('%s', (_, source, href) => {
    expect(attributes(show(source, '/C:/docs/a.md'), 'a', 'href')).toEqual([href])
  })

  test('共有フォルダー', () => {
    expect(attributes(show('[x](../b.md)', '//server/share/docs/a.md'), 'a', 'href')).toEqual(['/token/view//server/share/b.md'])
  })
})
