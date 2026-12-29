import createDOMPurify from 'dompurify'

// GitHubが残すタグと属性に合わせる。classとstyleは、画面の枠の見た目を変えられるので残さない。
// tabindexとaccesskeyはGitHubでは残るが、画面の枠のキーボード操作を奪えるので残さない。
const allowedTags =
  'a abbr b bdo blockquote br caption cite code dd del details dfn div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 ' +
  'hr i img input ins kbd li mark ol p picture pre q rp rt ruby s samp section small source span strike strong sub ' +
  'summary sup table tbody td tfoot th thead time tr tt ul var wbr'
const allowedAttributes =
  'align alt aria-hidden aria-label cellpadding cellspacing checked clear colspan datetime dir disabled height href ' +
  'hspace id lang loading media name nowrap open reversed rowspan scope sizes span src srcset start title type valign ' +
  'value vspace width data-footnotes data-footnote-ref data-footnote-backref'

// 共有のインスタンスに登録したフックは、DOMPurifyを使うほかのライブラリにも効いてしまう。
const purifier = createDOMPurify(window)

purifier.addHook('uponSanitizeElement', (node) => {
  if (!(node instanceof HTMLInputElement)) return
  if (node.type === 'checkbox') node.disabled = true
  else node.remove()
})

/** 信用できないHTMLを、画面の文書とは別の文書に属する、安全な断片にする。 */
export function sanitize(html: string): DocumentFragment {
  return purifier.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: allowedTags.split(' '),
    ALLOWED_ATTR: allowedAttributes.split(' '),
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    SANITIZE_NAMED_PROPS: true,
    // スクリプト以外のURLを開いてよいかは、References が決める。
    ALLOW_UNKNOWN_PROTOCOLS: true,
  })!
}

/** Mermaidが描いたSVGにも、作者が書いた文字列が入るので、同じように検査する。 */
export function sanitizeDrawing(svg: string): SVGSVGElement {
  const drawing = purifier.sanitize(svg, {
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: { svg: true },
    // 動く矢印に使う。hrefを書き換えるanimateは、DOMPurifyが取り除く。
    ADD_TAGS: ['animate'],
    ADD_ATTR: ['from', 'to'],
    FORBID_TAGS: ['style'],
    FORBID_ATTR: ['xlink:href'],
    ALLOW_DATA_ATTR: false,
    ALLOW_UNKNOWN_PROTOCOLS: true,
  })!
  return drawing.firstElementChild as SVGSVGElement
}
