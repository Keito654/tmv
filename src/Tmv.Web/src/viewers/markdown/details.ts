import { nearest } from '../../nearest'

/** 文書に書かれている、開閉の状態。 */
const written = new WeakMap<HTMLDetailsElement, boolean>()

/** 利用者が開閉した折りたたみを、文書を読み直した後も同じ状態にする。 */
export function keepToggled(before: Element, after: DocumentFragment): void {
  const previous = [...before.querySelectorAll('details')]
  const next = [...after.querySelectorAll('details')]
  const texts = next.map(({ textContent }) => textContent)
  for (const [index, details] of next.entries()) {
    written.set(details, details.open)
    const unchanged = nearest(previous, index, ({ textContent }) => textContent === texts[index])
    // 中身が書き換えられたものは、見出しで探す。
    const rewritten = () =>
      nearest(previous, index, (old) => summaryOf(old) === summaryOf(details) && !texts.includes(old.textContent))
    const same = previous[unchanged ?? rewritten() ?? -1]
    if (same && same.open !== written.get(same)) details.open = same.open
  }
}

const summaryOf = (details: HTMLDetailsElement) => details.querySelector(':scope > summary')?.textContent
