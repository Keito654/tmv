import { decode } from './sessionPage'

/**
 * 本文の `id` と `name` の接頭辞。本文が `window` や `document` のプロパティ、画面の枠の `id` と衝突しないようにする。
 * DOMPurifyの `SANITIZE_NAMED_PROPS` と同じ値にする。
 */
export const contentIdPrefix = 'user-content-'

/**
 * 読んでいる位置。画面の上端にある要素と、その要素の上端の高さで表す。
 * 要素は、本文から子の番号をたどって指す。
 */
interface Position {
  path: number[]
  top: number
}

/**
 * URLの `#見出し` への移動と、「戻る」や再読み込みでの位置の復元を行い、画像や図の描画で本文の高さが変わっても位置を保つ。
 * 本文は読み込みの後に描画し、`id` には接頭辞があるので、ブラウザーに任せるとどれも働かない。
 */
export function keepPosition(content: Element): void {
  const { style } = document.documentElement
  let url = location.href
  /** 保つ位置。利用者がスクロールしている間は決まらない。 */
  let position: Position | undefined
  /** `position` を保ったときの `scrollY`。本文がまだ短く、目的の位置まで届いていないこともある。 */
  let heldAt = 0
  /** `hold` が動かした分の `scroll` が、まだ届いていない。 */
  let moving = false

  function hold(next: Position) {
    position = next
    // ブラウザーも位置を保とうとして動かすと、利用者のスクロールと区別できない。
    style.overflowAnchor = 'none'
    const before = scrollY
    restore(content, next)
    heldAt = scrollY
    moving ||= heldAt !== before
  }

  function releaseIfScrolled() {
    // WebKitでは、`scrollBy` の直後に読んだ値と、その `scroll` が届いたときの値が、2pxほど違うことがある。
    if (moving && Math.abs(scrollY - heldAt) < 3) heldAt = scrollY
    moving = false
    if (scrollY === heldAt) return
    position = undefined
    style.overflowAnchor = ''
  }

  function settle() {
    hold(position ?? currentPosition(content))
    history.replaceState(position, '')
  }

  function arrive() {
    position = history.state ?? reveal(content, location.hash)
    settle()
  }

  history.scrollRestoration = 'manual'
  arrive()

  addEventListener('scroll', releaseIfScrolled)
  // スクロールの途中で離れても、位置を残す。`pagehide` では遅く、WebKitは移った先の履歴に書き込む。
  for (const type of ['scrollend', 'beforeunload']) {
    addEventListener(type, () => {
      // 前の移動の `scrollend` が、利用者が動かした後、その `scroll` より先に届くことがある。
      releaseIfScrolled()
      settle()
    })
  }
  new ResizeObserver(() => {
    if (position) hold(position)
  }).observe(content)
  new MutationObserver((records) => {
    const elements = (nodes: 'removedNodes' | 'addedNodes') =>
      records.flatMap((record) => [...record[nodes]]).filter((node) => node instanceof Element)
    if (position) position = follow(position, elements('removedNodes'), elements('addedNodes'))
    settle()
  }).observe(content, { childList: true })
  addEventListener('popstate', () => {
    // 同じ `#見出し` へのリンクをもう一度押したときは、履歴を移らないので前の位置が残っている。
    // `location.hash` で比べると、「#」だけのリンクから戻ったときと区別できない。
    if (location.href === url) history.replaceState(null, '')
    url = location.href
    arrive()
  })
}

function currentPosition(content: Element): Position {
  const path: number[] = []
  let element = content
  while (element.getBoundingClientRect().top < 0) {
    const index = Array.prototype.findIndex.call(
      element.children,
      (child: Element) => child.getBoundingClientRect().bottom > 0,
    )
    const child = element.children[index]
    // 図の中の要素は、描画が終わるまで存在しない。
    if (!child || child instanceof SVGElement) break
    path.push(index)
    element = child
  }
  return { path, top: element.getBoundingClientRect().top }
}

function restore(content: Element, { path, top }: Position) {
  let element = content
  for (const index of path) {
    const child = element.children[index]
    if (!child?.checkVisibility()) break
    element = child
  }
  const shift = element.getBoundingClientRect().top - top
  // ChromiumとWebKitは、動かす量が0でも、始まったばかりの利用者のスクロールを止める。
  if (shift) scrollBy(0, shift)
}

/** 文書を読み直して本文の要素が入れ替わった後も、上に増えた段落の数によらず、同じ文章の要素を指す。 */
function follow(position: Position, before: Element[], after: Element[]): Position {
  const [current, ...inner] = position.path
  if (current === undefined) return position
  const [oldTexts, newTexts] = [before, after].map((elements) => elements.map((element) => element.textContent))
  // 読んでいた要素そのものが書き換えられていれば、その上で最も近い、変わっていない要素から数える。
  for (let index = current; index >= 0; index--) {
    const text = oldTexts![index]
    if (!text) continue
    for (let distance = 0; distance <= Math.max(index, newTexts!.length); distance++) {
      const found = [index - distance, index + distance].find((candidate) => newTexts![candidate] === text)
      if (found !== undefined) return { ...position, path: [current + found - index, ...inner] }
    }
  }
  return position
}

function reveal(content: Element, fragment: string): Position | undefined {
  const name = decode(fragment.slice(1))
  const target = findContent(name) ?? findContent(name.toLowerCase())
  if (!target) return undefined
  for (let closed = target.closest('details'); closed; closed = closed.parentElement!.closest('details')) {
    closed.open = true
  }
  target.scrollIntoView()
  // 次のTabが、移動した先から始まるようにする。
  if (target.tabIndex < 0) target.tabIndex = -1
  target.focus({ preventScroll: true })
  return { path: pathTo(target, content), top: parseFloat(getComputedStyle(target).scrollMarginTop) }
}

function pathTo(target: Element, content: Element): number[] {
  const path: number[] = []
  for (let element = target; element !== content; element = element.parentElement!) {
    path.unshift(Array.prototype.indexOf.call(element.parentElement!.children, element))
  }
  return path
}

function findContent(name: string): HTMLElement | undefined {
  // 「#」や「#」のないURLは、文字のない見出しの、接頭辞だけの `id` を指さない。
  if (!name) return
  return document.getElementById(contentIdPrefix + name) ?? document.getElementsByName(contentIdPrefix + name)[0]
}
