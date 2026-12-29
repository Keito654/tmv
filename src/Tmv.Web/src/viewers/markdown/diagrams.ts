import type { MermaidError } from 'mermaid'
import type { ViewerProps } from '..'
import { resolveReferences } from './resolveReferences'

type DiagramProps = Pick<ViewerProps, 'references' | 'zoom'>

/** Mermaidのコードブロックを、上から順に図に置き換える。描くまでの間は、コードの大きさだけ場所を空けておく。 */
export async function renderDiagrams(blocks: readonly HTMLElement[], props: DiagramProps): Promise<void> {
  const figures = blocks.map((block) => {
    const figure = document.createElement('figure')
    figure.className = 'diagram'
    figure.ariaBusy = 'true'
    block.replaceWith(figure)
    figure.append(block)
    return figure
  })
  for (const figure of figures) {
    await renderDiagram(figure, props)
    figure.ariaBusy = null
    // 図が多くても、描き終えた図を見せ、操作を受け付けられるように、描画の間を空ける。
    await new Promise((resolve) => setTimeout(resolve))
  }
}

async function renderDiagram(figure: HTMLElement, { references, zoom }: DiagramProps) {
  try {
    const { draw } = await import('./mermaid')
    const drawing = await draw(figure.textContent)
    resolveReferences(drawing, references)

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'icon-button icon-zoom-in'
    button.title = '図を拡大'
    const enlarge = () => {
      button.focus({ preventScroll: true })
      zoom(drawing)
    }
    button.addEventListener('click', enlarge)
    let pressed = { x: 0, y: 0, touch: false }
    drawing.addEventListener('pointerdown', ({ clientX, clientY, pointerType }) => {
      pressed = { x: clientX, y: clientY, touch: pointerType === 'touch' }
    })
    drawing.addEventListener('click', ({ target, clientX, clientY }) => {
      // 図の中の文字を選ぶドラッグも、clickで終わる。指では、タップと決まったときにだけclickが届く。
      if (!pressed.touch && Math.hypot(clientX - pressed.x, clientY - pressed.y) > 4) return
      if (!(target as Element).closest('a[href]')) enlarge()
    })
    figure.replaceChildren(drawing, button)
  } catch (error) {
    showError(figure, error as MermaidError | Error)
  }
}

/** エラーの内容を元のコードに添え、間違いのある所に印を付ける。 */
function showError(figure: HTMLElement, error: MermaidError | Error) {
  const caption = document.createElement('figcaption')
  figure.prepend(caption)
  if (!('diagnostics' in error) || error.diagnostics.length === 0) {
    caption.textContent = `図を描画できません: ${'shortMessage' in error ? error.shortMessage : error.message}`
    return
  }
  const { line, column, offset, length, shortMessage } = error
  caption.textContent = `図を描画できません（${line}行目の${column}文字目）: ${shortMessage}`
  const code = figure.querySelector('code')!
  const source = code.textContent
  const mark = document.createElement('mark')
  mark.textContent = source.slice(offset, offset + length)
  code.replaceChildren(source.slice(0, offset), mark, source.slice(offset + length))
}
