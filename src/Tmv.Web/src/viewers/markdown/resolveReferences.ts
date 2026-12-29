import { mapCandidates } from '../../pictures'
import type { References } from '..'

/** 本文や図のリンクと画像のURLを、画面から開けるURLに直す。開けないURLは取り除く。 */
export function resolveReferences(body: ParentNode, references: References): void {
  for (const anchor of body.querySelectorAll('a[href]')) {
    const link = references.link(anchor.getAttribute('href')!)
    if (!link) {
      anchor.removeAttribute('href')
      continue
    }
    anchor.setAttribute('href', link.href)
    if (link.newTab) {
      anchor.setAttribute('target', '_blank')
      anchor.setAttribute('rel', 'noopener')
    }
  }

  for (const image of body.querySelectorAll('img[src]')) {
    replaceAttribute(image, 'src', references.image(image.getAttribute('src')!))
  }

  for (const image of body.querySelectorAll('image[href]')) {
    replaceAttribute(image, 'href', references.image(image.getAttribute('href')!))
  }

  for (const image of body.querySelectorAll('[srcset]')) {
    replaceAttribute(image, 'srcset', mapCandidates(image.getAttribute('srcset')!, references.image))
  }
}

function replaceAttribute(element: Element, name: string, value: string | null) {
  if (value) element.setAttribute(name, value)
  else element.removeAttribute(name)
}
