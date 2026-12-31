import type { MermaidError } from 'mermaid'
import type { ViewerProps } from '..'
import { resolveReferences } from './resolveReferences'

type DiagramProps = Pick<ViewerProps, 'references' | 'zoom'>

/** 図の元のコードと、図の中のリンクや画像の行き先。どちらも同じなら、同じ図になる。 */
interface Origin {
  source: string
  references: ViewerProps['references']
}

const origins = new WeakMap<Element, Origin>()

/**
 * Mermaidのコードブロックを、上から順に図に置き換える。
 * 描くまでの間は、`before` にあった前の図か、なければコードの大きさだけ場所を空けておく。
 * @param before 読み直す前の本文。同じ図があれば、描き直さずに取り出して使う。
 */
export async function renderDiagrams(blocks: readonly HTMLElement[], before: Element, props: DiagramProps): Promise<void> {
  const { references } = props
  const diagrams = blocks.map((block) => {
    const figure = document.createElement('figure')
    figure.className = 'diagram'
    origins.set(figure, { source: block.textContent, references })
    block.replaceWith(figure)
    return { figure, block }
  })

  const previous = [...before.querySelectorAll('.diagram')].filter((figure) => origins.has(figure))
  const changed = diagrams.filter(({ figure, block }) => {
    const same = previous.findIndex((old) => {
      const origin = origins.get(old)!
      return !old.ariaBusy && origin.source === block.textContent && origin.references === references
    })
    if (same < 0) return true
    figure.append(...previous.splice(same, 1)[0]!.childNodes)
    return false
  })
  for (const { figure, block } of changed) {
    figure.ariaBusy = 'true'
    figure.append(...(previous.shift()?.childNodes ?? [block]))
  }

  // 本文に入るまで待つ。
  await null
  for (const { figure, block } of changed) {
    // 描いている間に、本文が次の保存で入れ替わった。
    if (!figure.isConnected) return
    await renderDiagram(figure, block, props)
    figure.ariaBusy = null
    // 図が多くても、描き終えた図を見せ、操作を受け付けられるように、描画の間を空ける。
    await new Promise((resolve) => setTimeout(resolve))
  }
}

async function renderDiagram(figure: HTMLElement, block: HTMLElement, { references, zoom }: DiagramProps) {
  try {
    const { draw } = await import('./mermaid')
    const drawing = await draw(block.textContent)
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
    figure.replaceChildren(block)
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
