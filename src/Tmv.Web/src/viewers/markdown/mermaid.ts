import mermaid from 'mermaid'
import { sanitizeDrawing } from './sanitize'

// 色を直接書き出させ、明暗の2つの色を組にできるようにする。
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  output: { cssVariables: false },
  // 既定では、日本語の10文字ほどで折り返す。Mermaid 12までの幅に戻す。
  flowchart: { wrappingWidth: 200 },
})

let count = 0

/** Mermaidの図を、画面の明暗に合わせて色が変わるSVGにする。描けないときは `MermaidError` を投げる。 */
export async function draw(source: string): Promise<SVGSVGElement> {
  const { config } = await mermaid.parse(source)
  const id = `mermaid-${count++}`
  const now = Date.now()
  const drawIn = async (theme: 'default' | 'dark') => {
    const { svg } = await mermaid.render(id, source, { now, config: { theme } })
    return sanitizeDrawing(svg)
  }
  const drawing = await drawIn('default')
  pairColors(drawing, await drawIn('dark'))

  const { width, height } = drawing.viewBox.baseVal
  drawing.setAttribute('width', `${width}`)
  drawing.setAttribute('height', `${height}`)
  // 役割がimgのままだと、図の中の文字とリンクが読み上げられない。
  drawing.role = 'graphics-document'
  drawing.ariaLabel = '図'
  drawing.ariaRoleDescription = null
  drawing.removeAttribute('style')
  // `sankey` の帯は、下にある色と掛け合わせて描かれる。暗い地の色と掛けて消えないように、図の中だけで重ねる。
  drawing.style.isolation = 'isolate'
  if (config.theme) {
    // 作者が配色を選んだ図は、画面の明暗によらず、その配色に合う地の色に置く。
    drawing.style.colorScheme = config.theme.includes('dark') ? 'dark' : 'light'
    drawing.style.background = 'var(--background)'
  }
  return drawing
}

/** 明るい配色の図の色を、暗い配色の図の色と組にする。2つの図は、色のほかは同じ形になる。 */
function pairColors(light: Element, dark: Element) {
  const elements = [light, ...light.querySelectorAll('*')]
  const counterparts = [dark, ...dark.querySelectorAll('*')]
  // 色を継承する要素が、組にする前の色を親から読めるように、子から先に書き換える。
  for (let index = elements.length - 1; index >= 0; index--) {
    const pair = [elements[index]!, counterparts[index]!] as const
    const write = (name: string, paired: string) => {
      // `url(#…)` や `inherit` のように組にできない値は、無効になって黒で塗られないように、明るい配色のまま残す。
      if (CSS.supports(name, paired)) pair[0].setAttribute(name, paired)
    }
    for (const name of ['fill', 'stroke', 'stop-color', 'color']) {
      if (!pair.some((element) => element.hasAttribute(name))) continue
      const [lightValue, darkValue] = pair.map((element) => element.closest(`[${name}]`)?.getAttribute(name))
      if (!lightValue || !darkValue || lightValue === darkValue) continue
      write(name, lightDark(lightValue, darkValue))
    }
    const [lightFilter, darkFilter] = pair.map((element) => element.getAttribute('filter') ?? 'none') as [string, string]
    if (lightFilter !== darkFilter) write('filter', pairShadows(lightFilter, darkFilter))
  }
}

/** `none` は色ではないので、同じ見た目の `transparent` に置き換える。 */
function lightDark(...colors: [light: string, dark: string]): string {
  return `light-dark(${colors.map((color) => (color === 'none' ? 'transparent' : color)).join(', ')})`
}

/**
 * `drop-shadow(4px 4px 0 rgb(0 0 0 / 0.06))` のような影の、色だけを組にする。
 * 片方の配色にしかない影は、もう片方では透明にする。
 */
function pairShadows(light: string, dark: string): string {
  const color = /[^\s()]+(\([^()]*\))?(?=\)( |$))/g
  const lightColors = light.match(color) ?? []
  const darkColors = dark.match(color) ?? []
  let index = 0
  return (light === 'none' ? dark : light).replace(color, () =>
    lightDark(lightColors[index] ?? 'none', darkColors[index++] ?? 'none'),
  )
}
