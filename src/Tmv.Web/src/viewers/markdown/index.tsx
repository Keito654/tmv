import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Viewer, ViewerProps } from '..'
import { convertAlerts } from './alerts'
import { renderCodeBlocks } from './codeBlocks'
import { keepToggled } from './details'
import { linkHeadings } from './headings'
import { enlargeImages } from './images'
import './markdown.css'
import { resolveReferences } from './resolveReferences'
import { sanitize } from './sanitize'
import { keepScrolled } from './scrolled'
import { toHtml } from './syntax'

function MarkdownView({ source, references, zoom }: ViewerProps) {
  const article = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    // 画像の読み込みは画面に入れた時点で始まるので、URLはその前に直す。
    const body = sanitize(toHtml(source))
    resolveReferences(body, references)
    linkHeadings(body)
    convertAlerts(body)
    keepScrolled(article.current!, () => {
      renderCodeBlocks(body, article.current!, { references, zoom })
      enlargeImages(body, zoom)
      keepToggled(article.current!, body)
      article.current!.replaceChildren(body)
    })
  }, [source, references, zoom])

  return <article ref={article} class="markdown-body" />
}

export const markdownViewer: Viewer = {
  accepts: (fileName) => /\.(md|markdown|mdown|mkdn)$/i.test(fileName),
  View: MarkdownView,
}
