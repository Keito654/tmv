import highlighter from 'highlight.js/lib/common'
import './highlight.css'

/** 言語名の付いたコードブロックを描画する。未対応の言語は、そのまま残す。 */
export function renderCodeBlocks(body: DocumentFragment): void {
  for (const block of body.querySelectorAll<HTMLElement>('pre[lang]')) {
    const { lang } = block
    // 自然言語のlangとして読み上げや字形に影響するので、残さない。
    block.removeAttribute('lang')
    highlight(block.querySelector('code') ?? block, lang)
  }
}

function highlight(code: HTMLElement, language: string) {
  if (highlighter.getLanguage(language)) {
    code.innerHTML = highlighter.highlight(code.textContent, { language }).value
  }
}
