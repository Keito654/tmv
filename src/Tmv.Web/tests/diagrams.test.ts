import { afterEach, describe, expect, test } from 'vitest'
import { attributes, showAgain, showDrawn, texts, waitForDrawing } from './show'

const mermaid = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``

test.each([
  ['フローチャート', 'flowchart LR\nA[開始] --> B[終了]', ['開始', '終了']],
  ['シーケンス図', 'sequenceDiagram\n利用者->>tmv: 開く', ['利用者', 'tmv', '開く']],
  ['クラス図', 'classDiagram\nclass 動物 {\n+鳴く() void\n}', ['動物', '+鳴く() : void']],
  ['状態遷移図', 'stateDiagram-v2\n待機 --> 実行: 押す', ['待機', '実行', '押す']],
  ['ER図', 'erDiagram\n著者 ||--o{ 文書 : 書く', ['著者', '文書', '書く']],
  ['ガントチャート', 'gantt\ndateFormat YYYY-MM-DD\n作業 :a, 2026-01-01, 3d', ['作業']],
  ['円グラフ', 'pie title 割合\n"犬" : 3\n"猫" : 1', ['割合', '犬', '75%']],
])('Mermaidのコードブロックを図にする: %s', async (_, source, labels) => {
  const article = await showDrawn(mermaid(source))

  const [drawing] = article.querySelectorAll<SVGSVGElement>('svg')
  expect(texts(drawing!, 'text')).toEqual(expect.arrayContaining(labels))
  expect(drawing!.getBoundingClientRect().width).toBeGreaterThan(50)
  expect(article.querySelector('pre')).toBeNull()
})

test('言語名の大文字と小文字を区別しない', async () => {
  const article = await showDrawn('```Mermaid\npie\n"a" : 1\n```')
  expect(article.querySelector('svg')).not.toBeNull()
})

describe('構文エラー', () => {
  test('エラーの内容と元のコードを表示し、間違いのある所に印を付ける', async () => {
    const source = 'flowchart LR\n  A[開始] --> --> B'
    const article = await showDrawn(mermaid(source))

    const message = article.querySelector('figcaption')!.textContent
    expect(message).toContain('図を描画できません（2行目の13文字目）')
    expect(message).toContain('Expected a node id')
    expect(article.querySelector('pre')!.textContent.trimEnd()).toBe(source)
    expect(texts(article, 'mark').map((text) => text.trim())).toEqual(['-->'])
    expect(article.querySelector('svg')).toBeNull()
  })

  test.each([
    ['知らない種類', '<b>図の種類</b>を書き忘れた'],
    ['空', ''],
  ])('間違いの場所が決まらないときは、内容とコードだけを表示する: %s', async (_, source) => {
    const article = await showDrawn(mermaid(source))

    expect(article.querySelector('figcaption')!.textContent).toMatch(/^図を描画できません: No diagram type detected/)
    expect(article.querySelector('pre')!.textContent.trim()).toBe(source)
    expect(article.querySelector('mark, b')).toBeNull()
  })

  test('ほかの図と本文に影響しない', async () => {
    const article = await showDrawn(
      ['# 見出し', mermaid('pie\n"前" : 1'), mermaid('pie\n"a" : x'), '本文', mermaid('pie\n"後" : 1')].join('\n\n'),
    )

    expect(texts(article, 'h1, p')).toEqual(['見出し', '本文'])
    expect([...article.querySelectorAll('.diagram')].map((figure) => figure.lastElementChild!.localName)).toEqual([
      'button',
      'pre',
      'button',
    ])
  })
})

describe('文書が保存されたとき', () => {
  const pie = (name: string) => mermaid(`pie\n"${name}" : 1`)
  const drawings = (article: HTMLElement) => [...article.querySelectorAll('svg')]
  /** 図の凡例の文字。 */
  const names = (article: HTMLElement) => drawings(article).map((drawing) => texts(drawing, '.legend text').join())

  test('変わっていない図は、場所や数が変わっても、描いてあるものを使う', async () => {
    const [a, b, again] = drawings(await showDrawn([pie('甲'), pie('乙'), pie('甲')].join('\n')))

    const article = showAgain(['増えた段落', pie('乙'), pie('甲'), pie('甲')].join('\n\n'))

    expect(drawings(article)).toEqual([b, a, again])
    expect(article.querySelector('[aria-busy], pre')).toBeNull()
  })

  test('変わった図は、描けるまで前の図を見せる', async () => {
    const [kept, before] = drawings(await showDrawn(pie('甲') + '\n' + pie('乙')))

    const article = showAgain(pie('甲') + '\n' + pie('丙'))
    expect(drawings(article)).toEqual([kept, before])
    await waitForDrawing(article)

    expect(names(article)).toEqual(['甲', '丙'])
    expect(drawings(article)[0]).toBe(kept)
  })

  test('描いている間に次の保存が来ても、最後の図を見せる', async () => {
    await showDrawn(pie('甲'))
    showAgain(pie('乙'))
    showAgain(pie('丙'))

    expect(names(await waitForDrawing(showAgain(pie('丁'))))).toEqual(['丁'])
  })

  test('描けない図に変わったら、前の図を残さずにエラーを見せ、直せば図に戻す', async () => {
    await showDrawn(pie('甲'))

    const broken = await waitForDrawing(showAgain(mermaid('pie\n"乙" : x')))
    expect(drawings(broken)).toEqual([])
    expect(broken.querySelector('figcaption')!.textContent).toContain('図を描画できません')
    expect(broken.querySelector('pre')!.textContent).toContain('"乙" : x')

    const fixed = await waitForDrawing(showAgain(pie('乙')))
    expect(names(fixed)).toEqual(['乙'])
    expect(fixed.querySelector('figcaption, pre')).toBeNull()
  })
})

test.each([
  ['文書', '"b.md"', '/token/view/docs/b.md', null],
  ['上のフォルダーの文書', '"../b.md#節"', '/token/view/b.md#%E7%AF%80', null],
  ['新しいタブを指定した文書', '"b.md" "説明" _blank', '/token/view/docs/b.md', null],
  ['ページ内', '"#節"', '#節', null],
  ['ファイル', '"a.pdf"', '/token/file/docs/a.pdf', '_blank'],
  ['外部のサイト', '"https://example.com/a"', 'https://example.com/a', '_blank'],
])('図の中のリンクを、本文のリンクと同じ規則で開く: %s', async (_, destination, href, target) => {
  const article = await showDrawn(mermaid(`flowchart LR\nA[図] --> B\nclick A ${destination}`))

  const link = article.querySelector('svg a')!
  expect(link.textContent).toBe('図')
  expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual([href, target])
})

test('図の中の画像を、本文の画像と同じ規則で読み込む', async () => {
  const nodes = ['images/a.png', 'https://img.example.com/a.png', 'http://img.example.com/a.png'].map(
    (url, index) => `n${index}@{ img: "${url}", w: 60, h: 60 }`,
  )
  const article = await showDrawn(mermaid(['flowchart LR', ...nodes].join('\n')))

  expect(attributes(article, 'image', 'href')).toEqual([
    '/token/file/docs/images/a.png',
    'https://img.example.com/a.png',
    null,
  ])
})

declare global {
  interface Window {
    attacked?: boolean
  }
}

test.each([
  'click A "javascript:window.attacked=true"',
  'click A "java\tscript:window.attacked=true"',
  'click A "&#106;avascript:window.attacked=true"',
  'click A call attack()',
  'click A href "javascript:window.attacked=true" "説明" _self',
  'B["<img src=x onerror=window.attacked=true>"]',
  'B["<script>window.attacked=true</script>"]',
  'B["</text></svg><img src=x onerror=window.attacked=true>"]',
  'B["`[リンク](javascript:window.attacked=true)`"]',
  'B@{ img: "javascript:window.attacked=true", w: 60, h: 60 }',
  'style A fill:url(javascript:window.attacked=true)',
  'classDef x fill:red;}</style><script>window.attacked=true</script>\nclass A x',
])('図の中のスクリプトを残さない: %s', async (line) => {
  window.attacked = undefined
  const article = await showDrawn(mermaid(`flowchart LR\nA[図]\n${line}`))

  for (const element of article.querySelectorAll('svg *')) {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  }
  await new Promise((resolve) => setTimeout(resolve, 20))

  expect(window.attacked).toBeUndefined()
  expect(article.querySelector('script, style, img, iframe, foreignObject')).toBeNull()
  const scripts = Array.from(article.querySelectorAll('svg *'))
    .flatMap((element) => Array.from(element.attributes, ({ name, value }) => `${name}=${value}`))
    .filter((attribute) => /^on|=\s*javascript:/i.test(attribute))
  expect(scripts).toEqual([])
})

describe('配色', () => {
  const scheme = (value: string) => {
    document.documentElement.style.colorScheme = value
  }
  afterEach(() => scheme(''))

  const color = (element: Element) => getComputedStyle(element).fill
  const brightness = (element: Element) =>
    color(element)
      .match(/\d+/g)!
      .slice(0, 3)
      .reduce((sum, channel) => sum + Number(channel), 0) / 3

  test('描き直さずに、画面の明暗に付いてくる', async () => {
    const article = await showDrawn(mermaid('flowchart LR\nA[図]'))
    const [box, label] = [article.querySelector('rect')!, article.querySelector('text')!]

    scheme('light')
    expect(brightness(box)).toBeGreaterThan(200)
    expect(brightness(label)).toBeLessThan(80)
    scheme('dark')
    expect(brightness(box)).toBeLessThan(80)
    expect(brightness(label)).toBeGreaterThan(200)
  })

  test('片方の配色だけで塗る枠は、もう片方では塗らない', async () => {
    const article = await showDrawn(mermaid('agentflow TB\nflow reviewer["枠"]\na["図"]@{ shape: task }\nend'))
    const frame = article.querySelector('.cluster rect')!

    scheme('light')
    expect(color(frame)).toBe('rgb(254, 252, 232)')
    scheme('dark')
    expect(color(frame)).toBe('rgba(0, 0, 0, 0)')
  })

  test('文字の色を使うアイコンも、画面の明暗に付いてくる', async () => {
    const article = await showDrawn(mermaid('treeView\n文書/ icon(folder)\n  a.ts'))
    const icon = article.querySelector('path')!

    scheme('light')
    expect(color(icon)).toBe('rgb(84, 110, 122)')
    scheme('dark')
    expect(color(icon)).toBe('rgb(144, 164, 174)')
  })

  test('片方の配色にだけある文字の縁取りは、もう片方では見せない', async () => {
    const article = await showDrawn(mermaid('zenuml\nA\ngroup G #ffffff {\nB\n}\nA->B: 明るい枠にまたがる長い文字'))
    const label = [...article.querySelectorAll('text')].find((text) => text.textContent.includes('またがる'))!
    const outline = () => getComputedStyle(label).filter

    scheme('light')
    expect(outline()).not.toContain('rgb(0, 0, 0)')
    scheme('dark')
    expect(outline()).toContain('rgb(0, 0, 0)')
  })

  // 無効な色は、黒で塗られる。
  test.each([
    ['none', 'agentflow TB\nflow a["枠"]\nb["図"]@{ shape: task }\nend'],
    ['none', '%%{init: {"themeVariables": {"primaryBorderColor": "none"}}}%%\nblock\na["図"]'],
    ['inherit', '%%{init: {"themeVariables": {"primaryTextColor": "inherit"}}}%%\nblock\na["図"]'],
    ['currentColor', 'treeView\n文書/ icon(folder)\n  a.ts'],
    ['url(#…)', '%%{init: {"themeVariables": {"useGradient": true}}}%%\nflowchart LR\nA[図]'],
    ['url(#…)', 'sankey\nA,B,10'],
  ])('Mermaidが色のほかの値を使っても、無効な色を書き込まない: %s', async (_, source) => {
    const article = await showDrawn(mermaid(source))

    const paired = Array.from(article.querySelectorAll('svg, svg *'))
      .flatMap((element) => Array.from(element.attributes))
      .filter(({ value }) => value.includes('light-dark('))
    expect(paired).not.toHaveLength(0)
    expect(paired.filter(({ name, value }) => !CSS.supports(name, value)).map(({ value }) => value)).toEqual([])
  })

  test('作者が付けた色は変えず、上の文字を読める色にする', async () => {
    const article = await showDrawn(mermaid('flowchart LR\nA[図]\nstyle A fill:#ffffff'))
    const [box, label] = [article.querySelector('rect')!, article.querySelector('text')!]

    for (const value of ['light', 'dark']) {
      scheme(value)
      expect(brightness(box)).toBe(255)
      expect(brightness(label)).toBeLessThan(80)
    }
  })

  test.each([
    ['forest', 255],
    ['redux-dark', 17],
  ])('作者が配色を選んだ図は、その配色に合う地の色に置く: %s', async (theme, expected) => {
    const article = await showDrawn(mermaid(`---\nconfig:\n  theme: ${theme}\n---\nflowchart LR\nA[図]`))
    const drawing = article.querySelector('svg')!

    for (const value of ['light', 'dark']) {
      scheme(value)
      const background = getComputedStyle(drawing).backgroundColor.match(/\d+/g)!.map(Number)
      expect(background[1]).toBe(expected)
    }
  })
})
