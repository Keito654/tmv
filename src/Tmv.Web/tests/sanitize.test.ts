import { describe, expect, test } from 'vitest'
import { show, texts } from './show'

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
