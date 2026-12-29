import { describe, expect, test } from 'vitest'
import { attributes, show, texts } from './show'

declare global {
  interface Window {
    attacked?: boolean
  }
}

test('GitHubで使えるHTMLを残す', () => {
  const article = show(`
<details open><summary>要約</summary>

**本文**

</details>

<p align="center"><img src="a.png" alt="図" width="120" height="40"></p>

<kbd>K</kbd> <sub>1</sub> <sup>2</sup> <mark>m</mark> <ins>i</ins> <del>d</del> <ruby>字<rt>じ</rt></ruby>

<table><tr><td colspan="2" align="right">c</td></tr></table>
`)

  expect(article.querySelector('details')?.open).toBe(true)
  expect(article.querySelector('details strong')?.textContent).toBe('本文')
  const image = article.querySelector('p[align=center] > img')!
  expect([image.getAttribute('width'), image.getAttribute('height'), image.getAttribute('alt')]).toEqual(['120', '40', '図'])
  expect(texts(article, 'kbd, sub, sup, mark, ins, del, rt')).toEqual(['K', '1', '2', 'm', 'i', 'd', 'じ'])
  expect(article.querySelector('td[colspan="2"][align=right]')).not.toBeNull()
})

test.each([
  '<script>window.attacked = true</script>',
  '<img src="data:image/png;base64,!" onerror="window.attacked = true">',
  '<svg onload="window.attacked = true"><script>window.attacked = true</script></svg>',
  '<details open ontoggle="window.attacked = true"><summary>x</summary></details>',
  '<iframe srcdoc="<script>parent.attacked = true</script>"></iframe>',
  '<a href="#x" onfocus="window.attacked = true" autofocus tabindex="0">x</a>',
  '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=window.attacked=true&gt;">',
  '<noscript><p title="</noscript><img src=x onerror=window.attacked=true>">',
  '<svg></p><style><a id="</style><img src=1 onerror=window.attacked=true>">',
  '<a href="&#1;javascript:window.attacked=true">x</a>',
  '<a href="java&#x0A;script:window.attacked=true">x</a>',
  '![x](a.png"onerror="window.attacked=true)',
  '```"onmouseover="window.attacked=true\nx\n```',
])('スクリプトを実行しない: %s', async (source) => {
  window.attacked = undefined

  const article = show(source)
  article.querySelector('a')?.click()
  await new Promise((resolve) => setTimeout(resolve, 20))

  expect(window.attacked).toBeUndefined()
  const names = Array.from(article.querySelectorAll('*')).flatMap((element) => element.getAttributeNames())
  expect(names.filter((name) => name.startsWith('on'))).toEqual([])
  expect(article.querySelector('script, svg, math, style, iframe')).toBeNull()
})

test.each(['script', 'style', 'iframe', 'object', 'embed', 'form', 'button', 'textarea', 'select', 'link', 'meta', 'base', 'dialog', 'video', 'audio', 'template', 'nav', 'main'])(
  '取り除く要素: <%s>',
  (name) => {
    const article = show(`<div>前<${name} src="https://example.com/" href="https://example.com/">中</${name}>後</div>`)
    expect(article.querySelector(name)).toBeNull()
    expect(article.textContent).toMatch(/^前.*後/)
  },
)

// 期待する結果は、GitHubの /markdown APIで確かめた。
describe('地の文に書いたタグ名は、後ろの本文を巻き込まない', () => {
  const asText = 'title textarea style xmp iframe noembed noframes script plaintext'
  const removed = 'template video audio svg math noscript foreignObject select button object nav String'

  describe.each([
    ...asText.split(' ').map((name) => ({ name, open: `<${name}>`, close: `</${name}>` })),
    ...removed.split(' ').map((name) => ({ name, open: '', close: '' })),
  ])('<$name>', ({ name, open, close }) => {
    test('閉じていないとき', () => {
      const article = show(`前 <${name}> 中 [**リンク**](a.md)。\n\n## 節\n\n後`)
      expect(texts(article, ':scope > *')).toEqual([`前 ${open} 中 リンク。`, '節', '後'])
      expect(texts(article, 'p > a > strong')).toEqual(['リンク'])
    })

    test('閉じているとき', () => {
      const article = show(`前 <${name}>中 [**リンク**](a.md)</${name}>。\n\n後`)
      expect(texts(article, ':scope > *')).toEqual([`前 ${open}中 リンク${close}。`, '後'])
      expect(texts(article, 'p > a > strong')).toEqual(['リンク'])
    })

    test('ブロックとして書いたとき', () => {
      const article = show(`<${name}>\n中\n</${name}>\n\n## 節\n\n後`)
      expect(article.textContent.replace(/\s+/g, ' ').trim()).toBe([open, '中', close, '節 後'].filter(Boolean).join(' '))
      expect(texts(article, ':scope > h2')).toEqual(['節'])
    })

    test('ブロックを閉じていないとき', () => {
      const article = show(`<div>\n<${name}>\n中\n</div>\n\n## 節\n\n後`)
      expect(article.textContent.replace(/\s+/g, ' ').trim()).toBe([open, '中 節 後'].filter(Boolean).join(' '))
      expect(texts(article, ':scope > h2')).toEqual(['節'])
    })
  })

  test.each([
    ['大文字と属性', '前 <TITLE id="a">中</Title> <SVG viewBox="0 0 1 1" title="a > b">後</SVG>', '前 <TITLE id="a">中</Title> 後'],
    ['似た名前', 'a <titles> b <style-x> c', 'a  b  c'],
    ['SVGの中身', '<svg><title>T</title><text>文字</text><path d="M0"/></svg> 後', '<title>T</title>文字 後'],
    ['MathMLの中身', '<math><mi>x</mi><mo>+</mo></math> 後', 'x+ 後'],
    ['コメントの中', '<!-- <title> <svg --> 後', '後'],
    ['終わりのないタグ', '<title 前\n**後** <b>x</b>', '<title 前\n**後** x'],
    ['コード', '`<title>` と `<svg>`\n\n    <style>', '<title> と <svg>\n<style>'],
  ])('%s', (_, source, expected) => {
    expect(show(source).textContent.trim()).toBe(expected)
  })

  test.each([
    ['ヒアドキュメント', '<pre>\ncat <<EOF >config.yml\nname: test\nEOF\n</pre>\n\n後', 'cat <config.yml\nname: test\nEOF\n\n後'],
    ['ヒアドキュメントとタグ名', '<pre>\ncat <<EOF >title\nEOF\n</pre>\n\n後', 'cat <title\nEOF\n\n後'],
    ['山括弧で囲んだタグ', '<p>\ntmv <<u>file</u>> <<font color="red">USER</font>>\n</p>', 'tmv <file> <USER>'],
    ['外したタグの前後', '<div>\n<<x>svg>中 <scr<x>ipt>後\n</div>\n\n末', '<svg>中 ipt>後\n\n末'],
    ['終わりのない引用符', '<div title="x>中\n</div>\n\n後', '<div title="x>中\n\n後'],
    ['終わりのないコメント', '<div>\n<!-- 中\n\n後', '<!-- 中\n後'],
    ['--!> で閉じたコメント', '<!-- x --!> 中 <svg> --> 後', '中  --> 後'],
    ['CDATA', '<![CDATA[ 中 <b>x</b> ]]> 後', 'x ]]> 後'],
    ['文書型宣言', '前 <!DOCTYPE html> 中 <!doctype html> 後', '前  中 <!doctype html> 後'],
    ['処理命令', '前 <?php x ?> 中 <?= $x > 3 ?> 後', '前  中 <?= $x > 3 ?> 後'],
    ['is属性', '<p is="x-y">前</p>\n\n後', '前\n後'],
  ])('消えない: %s', (_, source, expected) => {
    expect(show(source).textContent.trim()).toBe(expected)
  })

  test.each([
    ['見出し', '## \\<Button> の使い方 <!-- omit in toc -->', 'h2', '<Button> の使い方'],
    ['見出しのタグ名', '## <title> の書き方 <!-- omit in toc -->', 'h2', '<title> の書き方'],
    ['段落', 'x&lt;y のとき真。<!-- 例を足す -->', 'p', 'x<y のとき真。'],
    ['項目', '- List&lt;String&gt; を返す <!-- 要確認 -->', 'li', 'List<String> を返す'],
    ['表', '| Array&lt;T&gt; <!-- 注 --> |\n|---|', 'th', 'Array<T>'],
    ['pre', '<pre>\n<!-- 例 -->\n&lt;a&gt;\n</pre>', 'pre', '<a>'],
  ])('文字としての「<x」とコメントが同じ要素にあっても消えない: %s', (_, source, selector, expected) => {
    expect(texts(show(source), selector).map((text) => text.trim())).toEqual([expected])
  })

  test('属性の値は変えない', () => {
    const article = show('<img src="a.png" alt="<title> List<String> a > <svg>">\n\n![<style> <svg>](a.png)')
    expect(attributes(article, 'img', 'alt')).toEqual(['<title> List<String> a > <svg>', '<style> <svg>'])
  })

  test('<image> は、ブラウザーと同じく <img> として扱う', () => {
    expect(attributes(show('<image src="a.png" alt="図">'), 'img', 'alt')).toEqual(['図'])
  })
})

test('入力欄は、操作できないチェックボックスだけを残す', () => {
  const article = show('<div><input type="checkbox" checked><input type="text" value="x"><input></div>')
  const inputs = [...article.querySelectorAll('input')]
  expect(inputs.map(({ type, disabled }) => ({ type, disabled }))).toEqual([{ type: 'checkbox', disabled: true }])
})

describe('画面の枠を乗っ取れない', () => {
  test('見た目と動作を変える属性を取り除く', () => {
    const div = show(
      '<div class="toolbar anchor" style="position: fixed; inset: 0" hidden popover contenteditable draggable="true" tabindex="1" accesskey="s" role="alert" slot="x" part="p">x</div>',
    ).querySelector('div')!

    expect(div.getAttributeNames()).toEqual([])
    expect(getComputedStyle(div).position).toBe('static')
  })

  test('idとnameは、windowとdocumentのプロパティや、画面の枠のidと重ならない', () => {
    const article = show(
      '# clobbered\n\n<a id="attacked" name="clobbered">x</a><img src="a.png" id="cookie" name="getElementById"><div id="app"></div>',
    )

    expect(window.attacked).toBeUndefined()
    expect('clobbered' in window).toBe(false)
    expect(typeof document.cookie).toBe('string')
    expect(document.getElementById('app')).toBeNull()
    const names = Array.from(article.querySelectorAll('[id], [name]')).flatMap((element) => [element.id, element.getAttribute('name') ?? ''])
    expect(names.filter(Boolean).every((name) => name.startsWith('user-content-'))).toBe(true)
  })

  test('閉じすぎたタグや大きな画像でも、本文の外に出ない', () => {
    const article = show('</article></main></body><img src="a.png" width="99999" height="10">\n\n後')
    expect(article.parentElement?.children).toHaveLength(1)
    expect(article.lastElementChild?.textContent).toBe('後')
    expect(article.querySelector('img')!.getBoundingClientRect().width).toBeLessThanOrEqual(article.getBoundingClientRect().width)
  })
})
