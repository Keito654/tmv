import './clipboard.css'
import { fixScheme, lightImage } from './pictures'

export async function copyMarkdown(source: string): Promise<void> {
  await navigator.clipboard.writeText(source)
}

export async function copyText(content: Element): Promise<void> {
  await navigator.clipboard.writeText(toText(content))
}

/** 書式を直接書いたHTMLと、文字だけの2つの形で書き込む。貼り付け先は、使える方を選ぶ。 */
export async function copyHtml(content: Element): Promise<void> {
  // Safariは、クリックの直後でなければ書き込みを拒む。時間のかかるHTMLは、Promiseのまま渡す。
  const html = toHtml(content).then((text) => new Blob([text], { type: 'text/html' }))
  const text = new Blob([toText(content)], { type: 'text/plain' })
  await navigator.clipboard.write([new ClipboardItem({ 'text/html': html, 'text/plain': text })])
}

function toText(content: Element): string {
  const copy = copyContent(content)
  writeAlternatives(content, copy)
  const stage = stageCopy(copy)
  writeListMarkers(copy)
  const text = copy.innerText
  stage.remove()
  return text
}

async function toHtml(content: Element): Promise<string> {
  const copy = copyContent(content)
  await keepLightImages(copy)
  const stage = stageCopy(copy)
  try {
    for (const details of copy.querySelectorAll('details')) details.open = true
    for (const link of copy.querySelectorAll('a')) {
      // ほかの人や後の自分が開けないリンクを残さない。セッションのトークンも含んでいる。
      if (!/^(https?|mailto):/i.test(link.getAttribute('href') ?? '')) link.replaceWith(...link.childNodes)
    }
    for (const code of copy.querySelectorAll('pre > code')) code.replaceWith(...code.childNodes)
    await embedImages(copy)
    writeStyles(copy)
    return portableHtml(copy)
  } finally {
    stage.remove()
  }
}

/** 本文を写し、画面のための部品を文字に直すか取り除く。写しの画像は、画面に入れるまで読み込まれない。 */
function copyContent(content: Element): HTMLElement {
  const copy = document.implementation.createHTMLDocument().importNode(content, true) as HTMLElement
  for (const element of copy.querySelectorAll('button, .anchor, [data-footnote-backref]')) element.remove()
  for (const checkbox of copy.querySelectorAll('input')) {
    // 記号を付けない指定は、チェックボックスがなくなると外れる。
    checkbox.closest('li')?.style.setProperty('list-style-type', 'none')
    checkbox.replaceWith(checkbox.checked ? '☑' : '☐')
  }
  for (const reference of copy.querySelectorAll('[data-footnote-ref]')) reference.textContent = `[${reference.textContent}]`
  return copy
}

/** 写しを、画面の外に置く。大きさと書式は、置いてはじめて決まる。 */
function stageCopy(copy: HTMLElement): HTMLElement {
  const stage = document.createElement('div')
  stage.className = 'clipboard-stage'
  stage.inert = true
  stage.append(copy)
  document.body.append(stage)
  return stage
}

/** 読み込めない画像の代わりの文字は、画面には見えるが、`innerText` に含まれない。 */
function writeAlternatives(content: Element, copy: HTMLElement) {
  const shown = content.querySelectorAll('img')
  copy.querySelectorAll('img').forEach((image, index) => {
    const { complete, naturalWidth } = shown[index]!
    if (complete && naturalWidth === 0) image.replaceWith(image.alt)
  })
}

/** リストの記号と番号は、画面には見えるが、`innerText` に含まれない。 */
function writeListMarkers(copy: HTMLElement) {
  for (const list of copy.querySelectorAll('ul, ol')) {
    const items = list.querySelectorAll<HTMLLIElement>(':scope > li')
    let number = list instanceof HTMLOListElement ? list.start : null
    const reversed = list.hasAttribute('reversed')
    if (number !== null && reversed && !list.hasAttribute('start')) number = items.length
    let indent = ''
    for (let outer = list.closest('li'); outer; outer = outer.parentElement!.closest('li')) indent += '  '
    for (const item of items) {
      if (item.hasAttribute('value')) number = item.value
      const hidden = getComputedStyle(item).listStyleType === 'none'
      const marker = document.createElement('span')
      marker.style.whiteSpace = 'pre'
      marker.textContent = indent + (hidden ? '' : number === null ? '• ' : `${number}. `)
      const first = item.firstElementChild
      ;(first?.localName === 'p' ? first : item).prepend(marker)
      if (number !== null) number += reversed ? -1 : 1
    }
  }
}

/** `<picture>` と `srcset` の候補のうち、明るい画面で見える画像だけを残す。 */
async function keepLightImages(copy: HTMLElement) {
  const images = [...copy.querySelectorAll('img')]
  const chosen = await Promise.all(images.map(lightImage))
  for (const source of copy.querySelectorAll('source')) source.remove()
  images.forEach((image, index) => {
    for (const name of ['src', 'srcset', 'sizes', 'loading']) image.removeAttribute(name)
    const { url, size, sizes } = chosen[index] ?? {}
    if (!url) return
    // 密度や幅の指定は、ローカルの画像の表示の大きさを測るために残す。
    if (size && url.startsWith('/')) Object.assign(image, { srcset: url + size, sizes })
    else image.src = url
  })
}

/** 図とローカルの画像を、PNGにして埋め込む。SVGやWebPは、貼り付け先によって表示されない。 */
async function embedImages(copy: HTMLElement) {
  await Promise.all([
    ...Array.from(copy.querySelectorAll('img'), (image) => embedImage(image).catch(() => markMissing(image, image.alt || '画像'))),
    ...Array.from(copy.querySelectorAll<SVGSVGElement>('.diagram > svg'), (drawing) =>
      embedDrawing(drawing).catch(() => markMissing(drawing, '図')),
    ),
  ])
}

/** 画像にできないものがあっても、残りをコピーし、欠けた所が分かるようにする。 */
function markMissing(element: Element, name: string) {
  element.replaceWith(`［${name}をコピーできませんでした］`)
}

async function embedImage(image: HTMLImageElement) {
  if (image.src && !image.src.startsWith(`${location.origin}/`)) return
  try {
    await image.decode()
  } catch {
    // 画面でも、読み込めない画像の代わりに、この文字が見えている。
    image.replaceWith(image.alt)
    return
  }
  const { width, height } = image
  if (width === 0 || height === 0) {
    image.remove()
    return
  }
  image.src = await toPng(await lightSvg(image), width, height)
  image.width = width
  image.height = height
}

/** SVGの中の `prefers-color-scheme` は、写しの配色ではなくOSの設定で決まるので、明るい画面の条件に書き換える。 */
async function lightSvg(image: HTMLImageElement): Promise<HTMLImageElement> {
  const url = image.currentSrc
  if (!new URL(url).pathname.toLowerCase().endsWith('.svg')) return image
  try {
    const source = await (await fetch(url)).text()
    return await loadImage(svgUrl(fixScheme(source, 'light')))
  } catch {
    // セッションが終わっていてファイルを読めなくても、画面に出ている画像は使える。
    return image
  }
}

/** 図を、写しの配色とフォントのまま、単独で描けるSVGにしてからPNGにする。 */
async function embedDrawing(drawing: SVGSVGElement) {
  const { width, height } = drawing.getBoundingClientRect()
  const { backgroundColor, colorScheme, fontFamily } = getComputedStyle(drawing)
  Object.assign(drawing.style, { backgroundColor, colorScheme, fontFamily })
  for (const image of drawing.querySelectorAll('image')) {
    const box = image.getBBox()
    const png = await loadImage(image.href.baseVal)
      .then((loaded) => toPng(loaded, box.width, box.height))
      .catch(() => '')
    image.setAttribute('href', png)
  }
  const image = new Image(width, height)
  image.src = await toPng(await loadImage(svgUrl(new XMLSerializer().serializeToString(drawing))), width, height)
  image.alt = drawing.ariaLabel ?? ''
  drawing.replaceWith(image)
}

const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`

async function toPng(image: HTMLImageElement, width: number, height: number): Promise<string> {
  // 大きさの上限はブラウザーによって違い、超えたときは、例外になるか、読めないURLになる。
  for (const scale of [2, 1, 0.5]) {
    const canvas = document.createElement('canvas')
    canvas.width = width * scale
    canvas.height = height * scale
    try {
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
      const png = canvas.toDataURL('image/png')
      await loadImage(png)
      return png
    } catch {}
  }
  throw new Error('画像にできません')
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

const inheritedStyles = ['border-collapse', 'color', 'font-family', 'font-size', 'font-style', 'font-weight', 'list-style-type']
const sides = ['top', 'right', 'bottom', 'left']

/** 画面のCSSで決まる書式のうち、要素の種類だけでは貼り付け先に伝わらないものを、要素に直接書く。 */
function writeStyles(copy: HTMLElement) {
  const elements = [...copy.querySelectorAll<HTMLElement>('*')]
  const styles = elements.map(styleOf)
  elements.forEach((element, index) => {
    if (styles[index]) element.setAttribute('style', styles[index])
    else element.removeAttribute('style')
  })
}

function styleOf(element: HTMLElement): string {
  const style = getComputedStyle(element)
  const parentStyle = getComputedStyle(element.parentElement!)
  const names = inheritedStyles.filter((name) => style.getPropertyValue(name) !== parentStyle.getPropertyValue(name))
  const borders = sides.filter((side) => style.getPropertyValue(`border-${side}-style`) !== 'none')
  names.push(...borders.map((side) => `border-${side}`))
  if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') names.push('background-color')
  // 枠も地の色もない要素の余白は、貼り付け先に合わせる。
  if (borders.length > 0 || names.includes('background-color') || element.matches('table')) names.push('margin', 'padding')
  return names.map((name) => `${name}: ${opaque(style.getPropertyValue(name))}`).join('; ')
}

/** 透き通る色を、白地に重ねた色にする。透き通る色を読めない貼り付け先がある。 */
function opaque(value: string): string {
  return value.replace(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/g, (_, red, green, blue, alpha) => {
    const channels = [red, green, blue].map((channel) => Math.round(channel * alpha + 255 * (1 - alpha)))
    return `rgb(${channels.join(', ')})`
  })
}

const portableAttributes =
  'align alt cite colspan datetime dir height href lang reversed rowspan src start style title type valign value width'.split(' ')

/** 画面のための属性を除き、貼り付け先が知らない要素を `<div>` にする。 */
function portableHtml(copy: HTMLElement): string {
  for (const picture of copy.querySelectorAll('picture')) picture.replaceWith(...picture.childNodes)
  for (const element of copy.querySelectorAll('details, summary, section, figure, figcaption')) {
    const block = document.createElement('div')
    block.setAttribute('style', element.getAttribute('style') ?? '')
    block.append(...element.childNodes)
    element.replaceWith(block)
  }
  for (const element of copy.querySelectorAll('*')) {
    for (const name of element.getAttributeNames()) {
      if (!portableAttributes.includes(name)) element.removeAttribute(name)
    }
  }
  return `<div>${copy.innerHTML}</div>`
}
