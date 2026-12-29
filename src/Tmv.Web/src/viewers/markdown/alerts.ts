const titles: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
}

/** `[!NOTE]` などで始まる引用を、GitHub Alertsとして描画する。GitHubと同じく、ほかの要素の中の引用は変えない。 */
export function convertAlerts(body: DocumentFragment): void {
  for (const quote of [...body.children]) {
    const kind = quote.localName === 'blockquote' && takeMarker(quote)
    if (!kind) continue
    const title = document.createElement('p')
    title.className = 'markdown-alert-title'
    title.textContent = titles[kind]!
    const alert = document.createElement('div')
    alert.className = `markdown-alert markdown-alert-${kind}`
    alert.append(title, ...quote.childNodes)
    quote.replaceWith(alert)
  }
}

/** 印だけの行で始まり、続きがある引用なら、印を取り除いて種類を返す。 */
function takeMarker(quote: Element): string | undefined {
  const paragraph = quote.firstElementChild
  const text = paragraph?.firstChild
  if (paragraph?.localName !== 'p' || !(text instanceof Text)) return
  const match = /^\s*\[!(\w+)\][ \t]*(\n|$)/.exec(text.data)
  const kind = match?.[1]!.toLowerCase() ?? ''
  if (!match || !Object.hasOwn(titles, kind)) return

  const rest = text.data.slice(match[0].length)
  const next = text.nextSibling
  const lineBreak = !match[2] && next instanceof HTMLBRElement ? next : undefined
  if (!match[2] && next && !lineBreak) return
  if (!rest && !next && !paragraph.nextElementSibling) return

  lineBreak?.remove()
  text.data = rest
  if (!paragraph.firstElementChild && !paragraph.textContent.trim()) paragraph.remove()
  return kind
}
