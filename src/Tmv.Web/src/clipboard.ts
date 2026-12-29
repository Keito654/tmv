import './clipboard.css'

export async function copyMarkdown(source: string): Promise<void> {
  await navigator.clipboard.writeText(source)
}

export async function copyText(content: Element): Promise<void> {
  await navigator.clipboard.writeText(toText(content))
}

function toText(content: Element): string {
  const { copy, stage } = stageCopy(content)
  writeListMarkers(copy)
  const text = copy.innerText
  stage.remove()
  return text
}

/** 本文を写し、画面のための部品を文字に直すか取り除いて、画面の外に置く。大きさと書式は、置いてはじめて決まる。 */
function stageCopy(content: Element) {
  const copy = content.cloneNode(true) as HTMLElement
  for (const element of copy.querySelectorAll('button, .anchor, [data-footnote-backref]')) element.remove()
  for (const checkbox of copy.querySelectorAll('input')) {
    // 記号を付けない指定は、チェックボックスがなくなると外れる。
    checkbox.closest('li')?.style.setProperty('list-style-type', 'none')
    checkbox.replaceWith(checkbox.checked ? '☑' : '☐')
  }
  for (const reference of copy.querySelectorAll('[data-footnote-ref]')) reference.textContent = `[${reference.textContent}]`

  const stage = document.createElement('div')
  stage.className = 'clipboard-stage'
  stage.inert = true
  stage.append(copy)
  document.body.append(stage)
  return { copy, stage }
}

/** リストの記号と番号は、画面には見えるが、`innerText` に含まれない。 */
function writeListMarkers(copy: HTMLElement) {
  for (const list of copy.querySelectorAll('ul, ol')) {
    let number = list instanceof HTMLOListElement ? list.start : null
    let indent = ''
    for (let outer = list.closest('li'); outer; outer = outer.parentElement!.closest('li')) indent += '  '
    for (const item of list.querySelectorAll<HTMLLIElement>(':scope > li')) {
      if (item.hasAttribute('value')) number = item.value
      const hidden = getComputedStyle(item).listStyleType === 'none'
      const marker = document.createElement('span')
      marker.style.whiteSpace = 'pre'
      marker.textContent = indent + (hidden ? '' : number === null ? '• ' : `${number}. `)
      const first = item.firstElementChild
      ;(first?.localName === 'p' ? first : item).prepend(marker)
      if (number !== null) number++
    }
  }
}
