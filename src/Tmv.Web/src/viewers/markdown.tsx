import MarkdownIt from 'markdown-it'
import { useMemo } from 'preact/hooks'
import type { Viewer, ViewerProps } from '.'

const markdown = new MarkdownIt({ html: false })

function MarkdownView({ source }: ViewerProps) {
  const html = useMemo(() => markdown.render(source), [source])
  return <article dangerouslySetInnerHTML={{ __html: html }} />
}

export const markdownViewer: Viewer = {
  accepts: (fileName) => /\.(md|markdown)$/i.test(fileName),
  View: MarkdownView,
}
