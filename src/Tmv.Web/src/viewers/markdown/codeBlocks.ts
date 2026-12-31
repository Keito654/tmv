import highlighter from 'highlight.js/lib/common'
import type { ViewerProps } from '..'
import { renderDiagrams } from './diagrams'
import './highlight.css'

/**
 * 言語名の付いたコードブロックを描画する。未対応の言語は、そのまま残す。図は、後から描き終える。
 * @param before 読み直す前の本文。
 */
export function renderCodeBlocks(body: DocumentFragment, before: Element, props: Pick<ViewerProps, 'references' | 'zoom'>): void {
  const diagrams: HTMLElement[] = []
  for (const block of body.querySelectorAll<HTMLElement>('pre[lang]')) {
    const { lang } = block
    // 自然言語のlangとして読み上げや字形に影響するので、残さない。
    block.removeAttribute('lang')
    if (lang.toLowerCase() === 'mermaid') diagrams.push(block)
    else highlight(block.querySelector('code') ?? block, lang)
  }
  void renderDiagrams(diagrams, before, props)
}

function highlight(code: HTMLElement, language: string) {
  if (highlighter.getLanguage(language)) {
    code.innerHTML = highlighter.highlight(code.textContent, { language }).value
  }
}
