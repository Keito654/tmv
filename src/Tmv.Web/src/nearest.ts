/** `matches` に合うもののうち、`index` に最も近いものの番号。 */
export function nearest<T>(items: readonly T[], index: number, matches: (item: T) => boolean): number | undefined {
  for (let distance = 0; distance <= Math.max(index, items.length); distance++) {
    const found = [index - distance, index + distance].find((i) => i in items && matches(items[i]!))
    if (found !== undefined) return found
  }
}

/**
 * 読み直す前と後で、`items[index]` に対応する要素を、もう一方の `others` から探す。
 * @param isRewritten 中身が書き換えられた要素の、前と後とみなせるか。
 */
export function counterpart<T extends Element>(
  items: readonly T[],
  index: number,
  others: readonly T[],
  isRewritten: (item: T, other: T) => boolean,
): T | undefined {
  const item = items[index]!
  const unchanged = nearest(others, index, ({ textContent }) => textContent === item.textContent)
  const rewritten = () =>
    nearest(others, index, (other) => isRewritten(item, other) && !items.some(({ textContent }) => textContent === other.textContent))
  return others[unchanged ?? rewritten() ?? -1]
}
