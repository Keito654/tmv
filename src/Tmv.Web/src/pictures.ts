import type { Theme } from './settings'

/** `<picture>` の `prefers-color-scheme` を、OSの設定ではなく `theme` で判定させる。`null` ならOSに従う元の条件に戻す。 */
export function matchPictures(root: ParentNode, theme: Theme | null): void {
  for (const source of root.querySelectorAll<HTMLSourceElement>('source[media]')) {
    const original = (source.dataset.media ??= source.media)
    source.media = theme
      ? original.replace(/\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/gi, (_, scheme: string) =>
          scheme.toLowerCase() === theme ? '(width >= 0)' : '(width < 0)',
        )
      : original
  }
}
