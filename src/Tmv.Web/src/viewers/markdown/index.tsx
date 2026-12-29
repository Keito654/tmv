import createMarkdownIt from 'markdown-it'
import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Viewer, ViewerProps } from '..'
import { sanitize } from './sanitize'

const markdown = createMarkdownIt({ html: true })

function MarkdownView({ source }: ViewerProps) {
  const article = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    article.current!.replaceChildren(sanitize(markdown.render(source)))
  }, [source])

  return <article ref={article} class="markdown-body" />
}

export const markdownViewer: Viewer = {
  accepts: (fileName) => /\.(md|markdown)$/i.test(fileName),
  View: MarkdownView,
}
