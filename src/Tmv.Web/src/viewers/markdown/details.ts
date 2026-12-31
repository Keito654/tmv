import { counterpart } from '../../nearest'

/** 文書に書かれている、開閉の状態。 */
const written = new WeakMap<HTMLDetailsElement, boolean>()

/** 利用者が開閉した折りたたみを、文書を読み直した後も同じ状態にする。 */
export function keepToggled(before: Element, after: DocumentFragment): void {
  const previous = [...before.querySelectorAll('details')]
  const next = [...after.querySelectorAll('details')]
  for (const [index, details] of next.entries()) {
    written.set(details, details.open)
    // 中身が書き換えられたものは、見出しで探す。
    const same = counterpart(next, index, previous, (details, old) => summaryOf(old) === summaryOf(details))
    if (same && same.open !== written.get(same)) details.open = same.open
  }
}

const summaryOf = (details: HTMLDetailsElement) => details.querySelector(':scope > summary')?.textContent
