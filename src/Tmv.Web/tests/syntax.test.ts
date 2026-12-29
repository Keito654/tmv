import { describe, expect, test } from 'vitest'
import { attributes, show, texts } from './show'

test('表は、列の揃えを保つ', () => {
  const article = show('| a | b | c | d |\n|:--|:-:|--:|---|\n| 1 | 2 | 3 | **4** |')

  expect(texts(article, 'th')).toEqual(['a', 'b', 'c', 'd'])
  expect(attributes(article, 'td', 'align')).toEqual(['left', 'center', 'right', null])
  expect(getComputedStyle(article.querySelector('td:nth-child(3)')!).textAlign).toMatch(/right/)
  expect(article.querySelector('td strong')?.textContent).toBe('4')
})

test('タスクリストは、操作できないチェックボックスになる', () => {
  const article = show('- [x] 済み\n- [ ] **まだ**\n  - [X] 入れ子\n- ふつう\n\n1. [ ] 番号付き\n\n   段落')

  const boxes = [...article.querySelectorAll<HTMLInputElement>('li input')]
  expect(boxes.map((box) => box.checked)).toEqual([true, false, true, false])
  expect(boxes.every((box) => box.disabled && box.type === 'checkbox')).toBe(true)
  expect(boxes.map((box) => box.ariaLabel)).toContain('完了したタスク')
  expect(texts(article, 'li:not(:has(li))').map((text) => text.trim())).toEqual(['済み', '入れ子', 'ふつう', '番号付き\n段落'])
})

test.each(['- [ ]', '- [x]詰めた', '- [y] 違う文字', '[x] リストの外', '- 途中の [x] 印'])(
  'タスクリストにしない: %s',
  (source) => {
    expect(show(source).querySelector('input')).toBeNull()
  },
)

// 期待する結果は、GitHubの /markdown APIで確かめた。
test.each([
  ['~~two~~ と ~one~', ['two', 'one']],
  ['10~20、30~40', ['20、30']],
  ['~~a~b~~', ['a~b']],
  ['~~x ~y~ z~~', ['x y z', 'y']],
  ['~a~~ ~~~three~~~ ~ a ~', []],
  ['`~code~` \\~escaped~', []],
])('打ち消し線: %s', (source, expected) => {
  expect(texts(show(source), 's')).toEqual(expected)
})

describe('裸のURL', () => {
  test.each([
    ['https://example.com/a_(b)_c、続き', 'https://example.com/a_(b)_c'],
    ['詳細はhttps://example.com/?q=1&r=2。', 'https://example.com/?q=1&r=2'],
    ['http://localhost:3000/', 'http://localhost:3000/'],
    ['(www.example.com/path)', 'http://www.example.com/path'],
    ['mail@example.com', 'mailto:mail@example.com'],
    ['<https://example.com/>', 'https://example.com/'],
  ])('リンクになる: %s', (source, href) => {
    expect(attributes(show(source), 'a', 'href')).toEqual([href])
  })

  test.each(['README.md を example.com に置く', '`https://example.com`', 'ftp://example.com', '//example.com', 'awww.example.com'])(
    'リンクにならない: %s',
    (source) => {
      expect(show(source).querySelector('a')).toBeNull()
    },
  )

  test('リンクの文字は、二重にリンクしない', () => {
    const article = show('[https://a.example/](https://b.example/) <a href="https://c.example/">https://d.example/</a>')
    expect(attributes(article, 'a', 'href')).toEqual(['https://b.example/', 'https://c.example/'])
  })
})

describe('脚注', () => {
  const article = () => show('本文[^b]と[^a]と[^b]。\n\n[^a]: 注A\n[^b]: 注B\n\n    続き\n[^c]: 使わない注')

  test('参照した順に番号を付け、使わない注は出さない', () => {
    expect(texts(article(), '[data-footnote-ref]')).toEqual(['1', '2', '1'])
    expect(texts(article(), '[data-footnotes] li p')).toEqual(['注B', expect.stringMatching(/^続き ↩/), expect.stringMatching(/^注A ↩/)])
  })

  test('本文と注を往復できる', () => {
    const root = article()
    const targetOf = (link: Element) => root.querySelector(link.getAttribute('href')!.replace('#', '#user-content-'))

    const references = [...root.querySelectorAll('[data-footnote-ref]')]
    expect(references.map((reference) => targetOf(reference)?.localName)).toEqual(['li', 'li', 'li'])

    const returns = [...root.querySelectorAll('[data-footnote-backref]')]
    expect(returns.map(targetOf)).toEqual([references[0], references[2], references[1]])
  })

  test('定義のない参照と、GitHubにない書き方は、そのまま表示する', () => {
    expect(show('本文[^ない]と^[ここに書く注]').textContent.trim()).toBe('本文[^ない]と^[ここに書く注]')
  })
})
