/** `matches` に合うもののうち、`index` に最も近いものの番号。 */
export function nearest<T>(items: readonly T[], index: number, matches: (item: T) => boolean): number | undefined {
  for (let distance = 0; distance <= Math.max(index, items.length); distance++) {
    const found = [index - distance, index + distance].find((i) => i in items && matches(items[i]!))
    if (found !== undefined) return found
  }
}
