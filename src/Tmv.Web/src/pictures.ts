import type { Theme } from './settings'

/** `<picture>` の `prefers-color-scheme` を、OSの設定ではなく `theme` で判定させる。`null` ならOSに従う元の条件に戻す。 */
export function matchPictures(root: ParentNode, theme: Theme | null): void {
  for (const source of root.querySelectorAll<HTMLSourceElement>('source[media]')) {
    const original = (source.dataset.media ??= source.media)
    source.media = theme ? fixScheme(original, theme) : original
  }
}

/** メディアクエリーの `prefers-color-scheme` を、`theme` のときの結果に置き換える。SVGの中にも書けるように、`<` は使わない。 */
export function fixScheme(text: string, theme: Theme): string {
  return text.replace(/\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/gi, (_, scheme: string) =>
    scheme.toLowerCase() === theme ? '(width >= 0)' : '(0 > width)',
  )
}

/** `srcset` の候補のURLを置き換える。`null` にした候補は取り除く。 */
export function mapCandidates(srcset: string, map: (url: string, size: string) => string | null): string {
  const candidates = [...srcset.matchAll(/([^\s,]\S*[^\s,])(\s[^,]*)?/g)].flatMap(([, url, size = '']) => {
    const target = map(url!, size)
    return target ? [target + size] : []
  })
  return candidates.join(', ')
}

/** 画像のURLと、`srcset` に書いた密度や幅の指定と、その基準。 */
interface Candidate {
  url: string
  size: string
  sizes: string
}

/**
 * `<picture>` と `srcset` の候補のうち、明るい画面で見える画像。
 * @param image 画像を読み込まない、画面とは別の文書にあるもの。
 */
export async function lightImage(image: HTMLImageElement): Promise<Candidate | undefined> {
  const url = image.getAttribute('src')
  const siblings = image.parentElement instanceof HTMLPictureElement ? [...image.parentElement.children] : []
  const sources = siblings.slice(0, siblings.indexOf(image)).filter((element) => element instanceof HTMLSourceElement)
  if (sources.length === 0 && !image.srcset) return url ? { url, size: '', sizes: '' } : undefined

  // ブラウザーに選ばせる。選び終えた時点が、画像の読み込みによらずに分かるように、URLを、すぐに失敗する印に置き換える。
  const candidates: Candidate[] = []
  const mark = (candidate: Candidate) => `about:blank#${candidates.push(candidate) - 1}`
  const chooser = image.cloneNode() as HTMLImageElement
  chooser.loading = 'eager'
  if (url) chooser.src = mark({ url, size: '', sizes: '' })
  const elements = [...sources.map((source) => source.cloneNode() as HTMLSourceElement), chooser]
  for (const element of elements) {
    element.srcset = mapCandidates(element.srcset, (url, size) => mark({ url, size, sizes: element.sizes }))
  }
  const picture = image.ownerDocument.createElement('picture')
  picture.append(...elements)
  matchPictures(picture, 'light')

  const chosen = document.importNode(picture, true).lastElementChild as HTMLImageElement
  await chosen.decode().catch(() => {})
  return candidates[Number(chosen.currentSrc.split('#')[1])]
}
