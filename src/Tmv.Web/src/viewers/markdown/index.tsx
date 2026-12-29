import createMarkdownIt from 'markdown-it'
import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Viewer, ViewerProps } from '..'
import { resolveReferences } from './resolveReferences'
import { sanitize } from './sanitize'

const markdown = createMarkdownIt({ html: true })
markdown.validateLink = () => true

function MarkdownView({ source, references }: ViewerProps) {
  const article = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    // 画像の読み込みは画面に入れた時点で始まるので、URLはその前に直す。
    const body = sanitize(markdown.render(source))
    resolveReferences(body, references)
    article.current!.replaceChildren(body)
  }, [source, references])

  return <article ref={article} class="markdown-body" />
}

export const markdownViewer: Viewer = {
  accepts: (fileName) => /\.(md|markdown|mdown|mkdn)$/i.test(fileName),
  View: MarkdownView,
}
