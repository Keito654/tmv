import type { ViewerProps } from '..'

/**
 * 読み込めた画像を、クリックとキーボードで拡大できるようにする。
 * リンクと折りたたみの見出しの中では、クリックの元の動作を優先する。
 */
export function enlargeImages(body: DocumentFragment, zoom: ViewerProps['zoom']): void {
  for (const image of body.querySelectorAll('img')) {
    if (image.closest('a[href], summary')) continue
    image.addEventListener('load', () => makeZoomButton(image, zoom), { once: true })
  }
}

function makeZoomButton(image: HTMLImageElement, zoom: ViewerProps['zoom']) {
  image.role = 'button'
  image.tabIndex = 0
  image.ariaLabel = `${image.alt || '画像'}を拡大`
  image.addEventListener('click', () => zoom(image))
  image.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    zoom(image)
  })
}
