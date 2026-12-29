import type { ComponentType } from 'preact'
import { markdownViewer } from './markdown'

export interface ViewerProps {
  source: string
  /** 文書のURL。相対リンクと画像の基準になる。 */
  url: URL
}

export interface Viewer {
  accepts(fileName: string): boolean
  View: ComponentType<ViewerProps>
}

const viewers: readonly Viewer[] = [markdownViewer]

/** 利用者が明示して開いたファイルなので、どのビューアーも受け付けない拡張子はMarkdownとして描画する。 */
export function viewerFor(fileName: string): Viewer {
  return viewers.find((viewer) => viewer.accepts(fileName)) ?? markdownViewer
}
