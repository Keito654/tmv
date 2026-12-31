import { counterpart } from '../../nearest'

const boxesIn = (root: Element) => [...root.querySelectorAll('table, pre')]

/**
 * 横に長い表やコードを、文書を読み直した後も、動かしてあった所から見せる。
 * @param replace 本文を入れ替える。前の図を取り出すのも、この中で行う。
 *   取り出した後に動かした量を測ると、縮んだ本文に合わせて、ページのスクロール位置が動く。
 */
export function keepScrolled(article: Element, replace: () => void): void {
  const before = boxesIn(article)
  const scrolled = before.flatMap(({ scrollLeft }, index) => (scrollLeft ? [{ index, scrollLeft }] : []))
  replace()
  if (scrolled.length === 0) return
  const after = boxesIn(article)
  for (const { index, scrollLeft } of scrolled) {
    const same = counterpart(before, index, after, (old, box) => old.localName === box.localName)
    if (same) same.scrollLeft = scrollLeft
  }
}
