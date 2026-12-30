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

  // 期待する結果は、GitHubの /markdown APIで確かめた。
  test.each([
    ['https://example.com/docs: を見る', 'https://example.com/docs', ': を見る'],
    ['https://example.com/a~ x', 'https://example.com/a', '~ x'],
    ['https://example.com/a:~: x', 'https://example.com/a', ':~: x'],
    ['https://example.com/a.: x', 'https://example.com/a', '.: x'],
    ['https://example.com/a* x', 'https://example.com/a', '* x'],
    ['https://example.com/a_ x', 'https://example.com/a', '_ x'],
    ['https://example.com/"a" x', 'https://example.com/"a', '" x'],
    ['https://example.com:8080: x', 'https://example.com:8080', ': x'],
    ['https://example.com/~user/a:b x', 'https://example.com/~user/a:b', ' x'],
    ['www.example.com/a~: x', 'www.example.com/a', '~: x'],
    ['~~https://example.com/a~~: x', 'https://example.com/a', ': x'],
  ])('末尾の記号はリンクに含めない: %s', (source, text, rest) => {
    const article = show(source)
    expect(texts(article, 'a')).toEqual([text])
    expect(article.textContent.trim()).toBe(text + rest)
    expect(attributes(article, 'a', 'href')).toEqual([new URL(text.replace(/^www/, 'http://www')).href])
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

  const references = (article: HTMLElement) => texts(article, '[data-footnote-ref]')
  const notes = (article: HTMLElement) =>
    texts(article, '[data-footnotes] li').map((text) => text.replace(/↩\ufe0e\d*/g, '').trim().split(/\s+/))

  // 期待する結果は、GitHubの /markdown APIで確かめた。
  test.each([
    ['小文字の定義', '[^Note]', '[^note]'],
    ['大文字の定義', '[^note]', '[^NOTE]'],
    ['全角の英字', '[^Ａｂｃ]', '[^ａＢＣ]'],
    ['ßとSS', '[^straße]', '[^STRASSE]'],
    ['ẞとss', '[^ẞ]', '[^ss]'],
    ['İ', '[^İ]', '[^i\u0307]'],
    ['語末のς', '[^ΟΔΟΣ]', '[^οδος]'],
    ['前後の空白', '[^\ta ]', '[^a]'],
    ['行の折り返し', '[^a\n]', '[^a]'],
    ['エスケープ', '[^a\\_b]', '[^a_b]'],
    ['実体参照', '[^a&amp;b]', '[^a&b]'],
    ['名前の中の ^', '[^1^]', '[^1^]'],
    ['組み込みのプロパティ', '[^__PROTO__]', '[^__proto__]'],
    ['組み込みの関数', '[^constructor]', '[^constructor]'],
  ])('参照を定義に結び付ける: %s', (_, reference, definition) => {
    const article = show(`本文${reference}。\n\n${definition}: 注です。\n\n    続く段落\n\n後の本文`)
    expect(references(article)).toEqual(['1'])
    expect(notes(article)).toEqual([['注です。', '続く段落']])
    expect(article.querySelector('p')!.textContent).toBe('本文1。')
  })

  // 期待する結果は、GitHubの /markdown APIで確かめた。
  test.each([
    ['ıとi', 'ı', 'i'],
    ['全角と半角', 'Ａ', 'A'],
    ['合成済みの文字', 'が', 'か\u3099'],
    ['名前の中の ^', '1^', '1'],
    ['組み込みのプロパティ', '__proto__', 'constructor'],
  ])('別の名前として扱う: %s', (_, one, other) => {
    const article = show(`本文[^${other}][^${one}]\n\n[^${one}]: 注1\n[^${other}]: 注2`)
    expect(references(article)).toEqual(['1', '2'])
    expect(notes(article)).toEqual([['注2'], ['注1']])
    expect(references(show(`本文[^${one}]\n\n[^${other}]: 注`))).toEqual([])
  })

  // 期待する結果は、GitHubの /markdown APIで確かめた。
  test.each([
    ['同じ名前', '本文[^a]\n\n[^a]: 注1\n\n    続き1\n\n[^a]: 注2\n\n    続き2', [['注1', '続き1']]],
    ['大文字と小文字が違う名前', '本文[^a]\n\n[^A]: 注1\n[^a]: 注2', [['注1']]],
    ['引用の中が先', '本文[^a]\n\n> [^a]: 注1\n\n[^a]: 注2', [['注1']]],
    ['後の定義だけが参照する脚注', '本文[^a]\n\n[^a]: 注1\n[^a]: 注2[^b]\n[^b]: 注3', [['注1'], ['注3']]],
  ])('2回定義した脚注は、最初の定義を表示する: %s', (_, source, expected) => {
    expect(notes(show(source))).toEqual(expected)
  })

  test('脚注、リスト、引用の中でも、名前の大文字と小文字を区別しない', () => {
    const article = show('- 一[^A]\n\n  [^a]: 注1[^B]\n\n> 二[^C][^a]\n>\n> [^c]: 注3\n\n[^b]: 注2')
    expect(references(article)).toEqual(['1', '3', '1', '2'])
    expect(notes(article)).toEqual([['注12'], ['注2'], ['注3']])
  })

  test('定義ではない所の ^ は、そのまま表示する', () => {
    const article = show('```\n[^a^b]: コード\n```\n\n<div>\n[^a^b]: HTML\n</div>\n\n本文\n    [^a^b]: 続き')
    expect(article.textContent.match(/\[\^a\^b\]: \S+/g)).toEqual(['[^a^b]: コード', '[^a^b]: HTML', '[^a^b]: 続き'])
  })
})

describe('見出し', () => {
  // 期待する結果は、GitHubの /markdown APIで確かめた。
  test.each([
    ['# はじめに（概要）、①「節」 `code` 👍 A&B', ['はじめに概要節-code--ab']],
    ['# a\n# a\n# a-1\n# a', ['a', 'a-1', 'a-1-1', 'a-2']],
    ['## 重複\n## 重複', ['重複', '重複-1']],
    ['# x_y-z  two', ['x_y-z--two']],
    ['# ㈱々〆ヶ・ー〜～！？…—–‐', ['々〆ヶー']],
    ['# Ａｂｃ１２', ['ａｂｃ１２']],
    ['### a_b *c* `d.e` [l](x) ![alt](i.png) <b>h</b> &amp; "q" 1.2', ['a_b-c-de-l--h--q-12']],
    ['<h2 align="center">\n  HTMLの  見出し\n</h2>', ['--htmlの--見出し']],
  ])('GitHubと同じ名前のリンクを付ける: %s', (source, slugs) => {
    const article = show(source)
    expect(attributes(article, '.anchor', 'href')).toEqual(slugs.map((slug) => `#${slug}`))
    expect(attributes(article, '.anchor', 'id')).toEqual(slugs.map((slug) => `user-content-${slug}`))
  })

  test('本文のHTMLが付けたidも残す', () => {
    expect(show('<h2 id="old">新しい名前</h2>').querySelector('h2#user-content-old .anchor')?.id).toBe('user-content-新しい名前')
  })
})

describe('GitHub Alerts', () => {
  test.each([
    ['NOTE', 'Note'],
    ['TIP', 'Tip'],
    ['IMPORTANT', 'Important'],
    ['WARNING', 'Warning'],
    ['CAUTION', 'Caution'],
  ])('%s', (name, title) => {
    const article = show(`> [!${name}]\n> 本文 **強調**\n>\n> - 項目`)

    const alert = article.querySelector(`.markdown-alert-${name.toLowerCase()}`)!
    expect(Array.from(alert.children, (child) => child.textContent.trim())).toEqual([title, '本文 強調', '項目'])
    expect(article.querySelector('blockquote')).toBeNull()
  })

  test('種類ごとに色が違う', () => {
    const article = show(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'].map((name) => `> [!${name}]\n> x`).join('\n\n'))
    const colors = Array.from(article.querySelectorAll('.markdown-alert'), (alert) => getComputedStyle(alert).borderLeftColor)
    expect(new Set(colors).size).toBe(5)
  })

  // 期待する結果は、GitHubの /markdown APIで確かめた。
  test.each([
    ['小文字と行末の空白', '> [!note]  \n> 本文', '本文'],
    ['行末のバックスラッシュ', '> [!NOTE]\\\n> 本文', '本文'],
    ['空行の後の本文', '> [!NOTE]\n>\n> 本文', '本文'],
    ['印の直後の強調', '> [!NOTE]\n> **本文**', '本文'],
    ['リストだけ', '> [!NOTE]\n> - 本文', '本文'],
    ['生HTMLの引用', '<blockquote>\n\n[!NOTE]\n本文\n\n</blockquote>', '本文'],
  ])('変換する: %s', (_, source, body) => {
    const alert = show(source).querySelector('.markdown-alert-note')!
    expect(Array.from(alert.children, (child) => child.textContent.trim())).toEqual(['Note', body])
  })

  test.each([
    ['ない種類', '> [!TODO]\n> 本文'],
    ['組み込みのプロパティと同じ名前', '> [!constructor]\n> 本文'],
    ['印と同じ行の本文', '> [!NOTE] 本文'],
    ['印だけ', '> [!NOTE]'],
    ['途中の印', '> 本文\n> [!NOTE]\n> 続き'],
    ['強調した印', '> **[!NOTE]**\n> 本文'],
    ['リストの中', '- a\n\n  > [!NOTE]\n  > 本文'],
    ['折りたたみの中', '<details>\n\n> [!NOTE]\n> 本文\n\n</details>'],
  ])('変換しない: %s', (_, source) => {
    const article = show(source)
    expect(article.querySelector('.markdown-alert')).toBeNull()
    expect(article.querySelector('blockquote')?.textContent).toContain('[!')
  })
})

describe('frontmatter', () => {
  test.each([
    ['LF', '---\ntitle: "題名"\ntags: [a, <b>]\n---\n# 見出し\n'],
    ['CRLF', '---\r\ntitle: "題名"\r\ntags: [a, <b>]\r\n---\r\n# 見出し\r\n'],
    ['...で閉じる', '---  \ntitle: "題名"\ntags: [a, <b>]\n...\n\n# 見出し\n'],
  ])('YAMLを、開いた折りたたみにそのまま見せる: %s', (_, source) => {
    const article = show(source)

    const details = article.querySelector('details')!
    expect(details.open).toBe(true)
    expect(details.querySelector('summary')!.textContent).toContain('frontmatter')
    expect(texts(details, 'code')).toEqual(['title: "題名"\ntags: [a, <b>]\n'])
    expect(details.querySelector('.hljs-attr')!.textContent).toBe('title:')
    expect(texts(article, ':not(details) > h1')).toEqual(['見出し'])
  })

  test.each([
    ['閉じる行がない', '---\ntitle: 題名\n\n# 見出し\n'],
    ['先頭にない', '\n---\ntitle: 題名\n---\n'],
    ['引用の中', '> ---\n> title: 題名\n> ---\n'],
  ])('普通の本文として扱う: %s', (_, source) => {
    const article = show(source)

    expect(article.querySelector('details')).toBeNull()
    expect(article.querySelector('hr')).not.toBeNull()
    expect(article.textContent).toContain('title: 題名')
  })

  test('中身がなければ、何も見せない', () => {
    expect(show('---\n---\n\n本文\n').textContent.trim()).toBe('本文')
  })
})
