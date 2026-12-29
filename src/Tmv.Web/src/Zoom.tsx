import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Zoomable } from './viewers'
import './zoom.css'

/** 拡大する物の、等倍での大きさと、開いたときの拡大率の上限。 */
interface Picture {
  width: number
  height: number
  maxInitialScale: number
}

/** 拡大率と、画面の左上から数えた位置。 */
interface View {
  scale: number
  left: number
  top: number
}

const margin = 48
const keyStep = 80
const zoomStep = 1.5

/** 画像や図を、画面いっぱいに拡大して見せる。 */
export function Zoom({ target, onClose }: { target: Zoomable; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const grip = useRef({ x: 0, y: 0 })
  const [picture] = useState(() => pictureOf(target))
  const [view, setView] = useState(() => initialView(picture))

  const close = () => dialog.current!.close()
  const reset = () => setView(initialView(picture))
  const move = (x: number, y: number) => setView((current) => moved(picture, current, x, y))
  const zoom = (factor: number, x = innerWidth / 2, y = innerHeight / 2) =>
    setView((current) => zoomed(picture, current, factor, x, y))

  const keys: Record<string, () => void> = {
    ArrowLeft: () => move(keyStep, 0),
    ArrowRight: () => move(-keyStep, 0),
    ArrowUp: () => move(0, keyStep),
    ArrowDown: () => move(0, -keyStep),
    '+': () => zoom(zoomStep),
    '=': () => zoom(zoomStep),
    '-': () => zoom(1 / zoomStep),
    '0': reset,
  }

  useLayoutEffect(() => {
    content.current!.replaceChildren(copy(target))
    dialog.current!.showModal()
    addEventListener('resize', reset)
    addEventListener('popstate', close)
    return () => {
      removeEventListener('resize', reset)
      removeEventListener('popstate', close)
    }
  }, [])

  /** ページ内リンクで移った先が見え、フォーカスも移るように、移る前に閉じる。 */
  function onClick({ target }: MouseEvent) {
    if ((target as Element).closest('a[href^="#"]')) close()
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault()
    // トラックパッドのピンチは、ctrlキーを押したままの小さな回転として届く。
    zoom(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)), event.clientX, event.clientY)
  }

  function onKeyDown(event: KeyboardEvent) {
    const action = event.ctrlKey || event.metaKey || event.altKey ? undefined : keys[event.key]
    if (!action) return
    event.preventDefault()
    action()
  }

  function hold({ clientX, clientY }: PointerEvent) {
    grip.current = { x: clientX, y: clientY }
  }

  function drag(event: PointerEvent) {
    if (!(event.buttons & 1)) return
    const x = event.clientX - grip.current.x
    const y = event.clientY - grip.current.y
    if (!dialog.current!.hasPointerCapture(event.pointerId)) {
      if (Math.hypot(x, y) < 4) return
      // 捕まえた後のclickはリンクに届かないので、図の中のリンクをつかんで動かしても開かない。
      dialog.current!.setPointerCapture(event.pointerId)
    }
    hold(event)
    move(x, y)
  }

  return (
    <dialog
      ref={dialog}
      class="zoom"
      aria-label="拡大表示"
      onClose={onClose}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onWheel={onWheel}
      onPointerDown={hold}
      onPointerMove={drag}
      onDragStart={(event) => event.preventDefault()}
    >
      <div
        ref={content}
        class="zoom-content"
        style={{
          width: `${picture.width * view.scale}px`,
          height: `${picture.height * view.scale}px`,
          translate: `${view.left}px ${view.top}px`,
        }}
      />
      <div class="zoom-tools">
        <button type="button" class="icon-button icon-zoom-out" title="縮小" onClick={() => zoom(1 / zoomStep)} />
        <button type="button" class="icon-button icon-zoom-in" title="拡大" onClick={() => zoom(zoomStep)} />
        <button type="button" class="icon-button icon-close" title="閉じる" onClick={close} autofocus />
      </div>
    </dialog>
  )
}

/** 本文で元の大きさより大きく表示していれば、その大きさを等倍とみなす。 */
function pictureOf(target: Zoomable): Picture {
  const vector = target instanceof SVGSVGElement
  const shown = vector ? target.getBoundingClientRect() : target
  const natural = vector ? target.viewBox.baseVal : { width: target.naturalWidth, height: target.naturalHeight }
  const { width, height } = natural.width > shown.width ? natural : shown
  return { width, height, maxInitialScale: vector ? 2 : 1 }
}

function copy(target: Zoomable): Element {
  if (target instanceof SVGSVGElement) return target.cloneNode(true) as Element
  const image = new Image()
  image.src = target.currentSrc
  image.alt = target.alt
  return image
}

/** 全体が収まる大きさで、画面の中央に置く。 */
function initialView({ width, height, maxInitialScale }: Picture): View {
  const scale = Math.min((innerWidth - margin * 2) / width, (innerHeight - margin * 2) / height, maxInitialScale)
  return { scale, left: (innerWidth - width * scale) / 2, top: (innerHeight - height * scale) / 2 }
}

/** (x, y) にある点を動かさずに拡大する。 */
function zoomed(picture: Picture, { scale, left, top }: View, factor: number, x: number, y: number): View {
  const { scale: initialScale } = initialView(picture)
  const next = clamp(scale * factor, initialScale / 2, Math.max(initialScale, 1) * 10)
  const ratio = next / scale
  return moved(picture, { scale: next, left: x - (x - left) * ratio, top: y - (y - top) * ratio }, 0, 0)
}

/** 画面の外に見失わない範囲で動かす。 */
function moved({ width, height }: Picture, { scale, left, top }: View, x: number, y: number): View {
  return {
    scale,
    left: clamp(left + x, margin - width * scale, innerWidth - margin),
    top: clamp(top + y, margin - height * scale, innerHeight - margin),
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)
