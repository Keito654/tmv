import type { ComponentType } from 'preact'
import { markdownViewer } from './markdown'

/** 本文に書かれたURLの行き先を決める。`null` は開かせないURL。 */
export interface References {
  link(url: string): { href: string; newTab: boolean } | null
  image(url: string): string | null
}

/** 画面いっぱいに拡大できるもの。 */
export type Zoomable = HTMLImageElement | SVGSVGElement

export interface ViewerProps {
  source: string
  references: References
  /** 画面の枠に頼んで、画像や図を拡大する。 */
  zoom(target: Zoomable): void
}

export interface Viewer {
  accepts(fileName: string): boolean
  View: ComponentType<ViewerProps>
}

const viewers: readonly Viewer[] = [markdownViewer]

export const hasViewer = (fileName: string): boolean => viewers.some((viewer) => viewer.accepts(fileName))

/** 利用者が明示して開いたファイルなので、どのビューアーも受け付けない拡張子はMarkdownとして描画する。 */
export function viewerFor(fileName: string): Viewer {
  return viewers.find((viewer) => viewer.accepts(fileName)) ?? markdownViewer
}
