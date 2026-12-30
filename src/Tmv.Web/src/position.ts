import { nearest } from './nearest'
import { decode } from './sessionPage'

/**
 * 本文の `id` と `name` の接頭辞。本文が `window` や `document` のプロパティ、画面の枠の `id` と衝突しないようにする。
 * DOMPurifyの `SANITIZE_NAMED_PROPS` と同じ値にする。
 */
export const contentIdPrefix = 'user-content-'

/**
 * 読んでいる位置。目印の要素と、その要素の上端の高さで表す。
 * 要素は、本文から子の番号をたどって指す。
 */
interface Position {
  path: number[]
  top: number
}

/**
 * `scroll` がこの時間（ミリ秒）届かなければ、止まったとみなす。`scrollend` は、Safari 26.1以前になく、ほかでも届かないことがある。
 * Safariは、履歴の書き換えを、30秒で100回までしか受け付けない。
 */
const restDelay = 300

/**
 * URLの `#見出し` への移動と、「戻る」や再読み込みでの位置の復元を行い、画像や図の描画で本文の高さが変わっても位置を保つ。
 * 本文は読み込みの後に描画し、`id` には接頭辞があるので、ブラウザーに任せるとどれも働かない。
 */
export function keepPosition(content: HTMLElement): void {
  let url = location.href
  /** 保つ位置。本文がまだ短く、届いていないこともある。 */
  let position: Position
  /** 最後に位置を合わせたときの `scrollY` と、目印の要素の実際の上端。 */
  let last: { scrollY: number; top: number }
  let resting: number | undefined
  /** 本文をずらしている量。キーやホイールで動かしている間だけ、`scrollBy` の代わりにずらす。 */
  let offset: number | undefined
  /** 動かしているのは、先頭へ移るキー。 */
  let toTop = false

  /** 本文の末尾が画面の下端に来る `scrollY`。 */
  const end = () => document.documentElement.scrollHeight - innerHeight

  function slide(next: number) {
    offset = next
    // 本文だけをずらすと、末尾の余白が画面に入らないことがある。
    content.parentElement!.style.translate = `0 ${next}px`
  }

  /** 見えている所を `amount` だけ下へ動かす。 */
  function shift(amount: number) {
    // 1 px未満は、測るときの誤差。
    const needed = Math.abs(amount) < 1 ? 0 : amount
    if (!needed && !offset) return
    const target = Math.min(Math.max(scrollY - (offset ?? 0) + needed, 0), end())
    // 端数や、本文の端を越える量を渡すと、WebKitは違う所で止まる。
    const pixels = Math.round(target - scrollY)
    if (offset === undefined) {
      if (pixels) scrollBy(0, pixels)
    } else if (scrollY < 10) {
      // 利用者のスクロールはもう進まないので、ずらしたままでは本文の先頭まで動かせない。
      // WebKitは、キーを続けて押すと、先頭の数px手前で止まる。
      slide(0)
      scrollBy(0, toTop ? -scrollY : pixels)
    } else {
      slide(-pixels)
    }
  }

  function hold(next: Position) {
    position = next
    shift(topOf(content, next) - next.top)
    last = { scrollY, top: topOf(content, next) }
  }

  function wait() {
    window.clearTimeout(resting)
    resting = window.setTimeout(settle, restDelay)
  }

  /** WebKitの `scrollBy` は、キーで始まった滑らかなスクロールを止め、ホイールで動いた分を打ち消すことがある。 */
  function glide({ key, metaKey }: Partial<KeyboardEvent>) {
    offset ??= 0
    toTop = key === 'Home' || (key === 'ArrowUp' && metaKey === true)
    wait()
  }

  function follow() {
    // 本文が縮んで末尾が上がったときは、利用者ではなくブラウザーが動かす。
    const moved = scrollY - Math.min(last.scrollY, end())
    if (Math.abs(moved) < 1) return
    // 同じフレームで上の本文が伸びた分は、利用者が動かした分ではない。
    shift(topOf(content, position) - (last.top - moved))
    hold(currentPosition(content))
    wait()
  }

  /** 本文が縮むと、ブラウザーが末尾に合わせて動かすことがある。その後で伸びると、利用者が動かした分と区別できないので、縮んだ時点で合わせる。 */
  function adjust() {
    follow()
    hold(position)
  }

  function rest(next: Position) {
    window.clearTimeout(resting)
    offset = undefined
    content.parentElement!.style.translate = ''
    hold(next)
    history.replaceState(next, '')
  }

  function settle() {
    follow()
    rest(position)
  }

  function arrive() {
    rest(history.state ?? reveal(content) ?? currentPosition(content))
  }

  history.scrollRestoration = 'manual'
  // Safariには、位置を保つ働きがない。ほかのブラウザーに任せると、動いた量を利用者のスクロールと区別できない。
  document.documentElement.style.overflowAnchor = 'none'
  arrive()

  for (const type of ['keydown', 'wheel']) addEventListener(type, glide, { passive: true })
  addEventListener('scroll', follow)
  const resizes = new ResizeObserver(() => hold(position))
  resizes.observe(content)
  new MutationObserver((records) => {
    const elements = (nodes: 'removedNodes' | 'addedNodes') =>
      records.flatMap((record) => [...record[nodes]]).filter((node) => node instanceof Element)
    position = { ...position, path: trace(position.path, elements('removedNodes'), elements('addedNodes')) }
    settle()
    // 画像が次のフレームより先に届き、前と同じ大きさに戻ると、通知が来ない。見張り直すと、必ず1回来る。
    resizes.unobserve(content)
    resizes.observe(content)
  }).observe(content, { childList: true })
  // 図と画像は、次のフレームまでに、いくつも替わることがある。
  new MutationObserver(adjust).observe(content, { childList: true, subtree: true })
  content.addEventListener('load', adjust, true)
  // スクロールが止まる前に離れても、位置を残す。`pagehide` では遅く、WebKitは移った先の履歴に書き込む。
  addEventListener('beforeunload', settle)
  addEventListener(
    'click',
    ({ target }) => {
      // 本文を替えるボタンもあるので、どこを押しても、動かした分を先に取り込む。
      follow()
      const pressed = (target as Element).closest('a, summary')
      if (!pressed) return
      // 押した見出しを動かさない。画面の上端で切れていても、開いた中身が見える。
      // 上へ通り過ぎた見出しも、フォーカスが残っていれば、Spaceで押される。
      const isShown = pressed.matches('summary') && pressed.getBoundingClientRect().bottom > 0
      rest(isShown ? positionOf(pressed, content) : position)
    },
    true,
  )
  addEventListener('popstate', () => {
    // 同じ `#見出し` へのリンクをもう一度押したときは、履歴を移らないので前の位置が残っている。
    // `location.hash` で比べると、「#」だけのリンクから戻ったときと区別できない。
    if (location.href === url) history.replaceState(null, '')
    url = location.href
    arrive()
  })
  // Safariは、閉じずに取っておいた文書を「戻る」で見せるとき、先頭へ動かす。
  addEventListener('pageshow', ({ persisted }) => {
    if (persisted) arrive()
  })
}

/** 画面の中で始まる最初の要素を、目印にする。画面の上端をまたぐ画像や図は、後から高さが変わる。 */
function currentPosition(element: Element, path: number[] = []): Position {
  let position = { path, top: element.getBoundingClientRect().top }
  // 1 px未満は、測るときの誤差。図の中の要素は、描画が終わるまで存在しない。
  if (position.top > -1 || element instanceof SVGElement) return position
  const { children } = element
  const isAbove = (index: number) => children[index]!.getBoundingClientRect().bottom <= 0
  let index = 0
  if (element.matches('code')) {
    // 色分けした長いコードには、上から順に並ぶ何万もの子がある。
    for (let end = children.length; index < end; ) {
      const middle = (index + end) >> 1
      if (isAbove(middle)) index = middle + 1
      else end = middle
    }
  }
  for (; index < children.length; index++) {
    const child = children[index]!
    if (isAbove(index) || !child.checkVisibility()) continue
    position = currentPosition(child, [...path, index])
    if (position.top > -1) break
  }
  return position
}

function topOf(content: Element, { path }: Position): number {
  let element = content
  for (const index of path) {
    const child = element.children[index]
    if (!child?.checkVisibility()) break
    element = child
  }
  return element.getBoundingClientRect().top
}

/** 文書を読み直して要素が `before` から `after` に替わった後も、増えた段落の数によらず、同じ文章の要素を指す。 */
function trace([current, ...inner]: number[], before: Element[], after: Element[]): number[] {
  if (current === undefined) return []
  const oldTexts = before.map(({ textContent }) => textContent)
  const newTexts = after.map(({ textContent }) => textContent)
  const isOnly = (texts: string[], text: string) => texts.includes(text) && texts.indexOf(text) === texts.lastIndexOf(text)
  // 読んでいた要素が書き換えられたか、同じ文章がほかにもあれば、最も近い、1つだけの文章から数える。
  const kept = nearest(oldTexts, current, (text) => text !== '' && isOnly(oldTexts, text) && isOnly(newTexts, text))
  const moved = kept === undefined ? 0 : newTexts.indexOf(oldTexts[kept]!) - kept
  const next = Math.min(current + moved, after.length - 1)
  return [next, ...trace(inner, [...(before[current]?.children ?? [])], [...(after[next]?.children ?? [])])]
}

function reveal(content: Element): Position | undefined {
  // 「#」だけのリンク。ブラウザーは、`popstate` の後で先頭へ動かす。
  if (location.href.endsWith('#')) return { path: [], top: content.getBoundingClientRect().top + scrollY }
  const name = decode(location.hash.slice(1))
  const target = findContent(name) ?? findContent(name.toLowerCase())
  if (!target) return undefined
  for (let closed = target.closest('details'); closed; closed = closed.parentElement!.closest('details')) {
    closed.open = true
  }
  // 横に長い表やコードの、見えない所にあるとき。
  const box = target.closest('table, pre')
  if (box) {
    const outer = box.getBoundingClientRect()
    const inner = target.getBoundingClientRect()
    box.scrollLeft += Math.min(0, inner.left - outer.left) + Math.max(0, inner.right - outer.right)
  }
  // 次のTabが、移動した先から始まるようにする。
  if (target.tabIndex < 0) target.tabIndex = -1
  target.focus({ preventScroll: true })
  // 縦に動かすのは `hold` に任せる。`scrollIntoView` で動かすと、WebKitは、続く `scrollBy` で、直後の `scrollY` と違う所に着く。
  return { ...positionOf(target, content), top: parseFloat(getComputedStyle(target).scrollMarginTop) }
}

function positionOf(target: Element, content: Element): Position {
  const path: number[] = []
  for (let element = target; element !== content; element = element.parentElement!) {
    path.unshift(Array.prototype.indexOf.call(element.parentElement!.children, element))
  }
  return { path, top: target.getBoundingClientRect().top }
}

function findContent(name: string): HTMLElement | undefined {
  // 「#」や「#」のないURLは、文字のない見出しの、接頭辞だけの `id` を指さない。
  if (!name) return
  return document.getElementById(contentIdPrefix + name) ?? document.getElementsByName(contentIdPrefix + name)[0]
}
