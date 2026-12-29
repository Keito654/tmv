import { decode } from './sessionPage'

/**
 * 本文の `id` と `name` の接頭辞。本文が `window` や `document` のプロパティ、画面の枠の `id` と衝突しないようにする。
 * DOMPurifyの `SANITIZE_NAMED_PROPS` と同じ値にする。
 */
export const contentIdPrefix = 'user-content-'

/** 読んでいる位置。画像を読み込んで高さが変わってもずれないように、画面の上端にある要素を基準にする。 */
interface Position {
  block: number
  offset: number
}

/**
 * URLの `#見出し` への移動と、「戻る」や再読み込みでの位置の復元を行う。
 * 本文は読み込みの後に描画し、`id` には接頭辞があるので、ブラウザーに任せるとどちらも働かない。
 */
export function keepPosition(content: Element): void {
  let url = location.href

  const save = () => history.replaceState(currentPosition(content), '')

  function settle() {
    const position: Position | null = history.state
    if (position) {
      restore(content, position)
    } else {
      reveal(location.hash)
      save()
    }
  }

  history.scrollRestoration = 'manual'
  settle()

  addEventListener('scrollend', save)
  addEventListener('popstate', () => {
    // 同じ `#見出し` へのリンクをもう一度押したときは、履歴を移らないので前の位置が残っている。
    // `location.hash` で比べると、「#」だけのリンクから戻ったときと区別できない。
    if (location.href === url) history.replaceState(null, '')
    url = location.href
    settle()
  })
}

function currentPosition({ children }: Element): Position {
  const tops = Array.from(children, (child) => child.getBoundingClientRect())
  const block = tops.findIndex(({ bottom }) => bottom > 0)
  return { block, offset: tops[block]?.top ?? 0 }
}

function restore({ children }: Element, { block, offset }: Position) {
  const top = children[block]?.getBoundingClientRect().top
  if (top !== undefined) scrollBy(0, top - offset)
}

function reveal(fragment: string) {
  const name = decode(fragment.slice(1))
  const target = findContent(name) ?? findContent(name.toLowerCase())
  if (!target) return
  for (let closed = target.closest('details'); closed; closed = closed.parentElement!.closest('details')) {
    closed.open = true
  }
  target.scrollIntoView()
  // 次のTabが、移動した先から始まるようにする。
  if (target.tabIndex < 0) target.tabIndex = -1
  target.focus({ preventScroll: true })
}

function findContent(name: string): HTMLElement | undefined {
  // 「#」や「#」のないURLは、文字のない見出しの、接頭辞だけの `id` を指さない。
  if (!name) return
  return document.getElementById(contentIdPrefix + name) ?? document.getElementsByName(contentIdPrefix + name)[0]
}
