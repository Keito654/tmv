import createMarkdownIt, { type MarkdownIt, type Token } from 'markdown-it'
import footnote from 'markdown-it-footnote'

/** GitHubの記法に合わせる。生HTMLとURLは検査しないので、結果は必ず `sanitize` に通す。 */
const markdown = createMarkdownIt({ html: true, linkify: true })
  .use(tables)
  .use(taskLists)
  .use(strikethrough)
  .use(bareUrls)
  .use(footnotes)
  .use(codeBlocks)
  .use(frontmatter)
markdown.validateLink = () => true

export const toHtml = (source: string): string => markdown.render(source)

/** 列の揃えを、サニタイズで落ちるstyleではなくalignで表す。 */
function tables({ core }: MarkdownIt) {
  core.ruler.push('table_align', ({ tokens }) => {
    for (const token of tokens) {
      if (token.type !== 'th_open' && token.type !== 'td_open') continue
      const align = /^text-align:(\w+)$/.exec(String(token.attrGet('style')))
      if (align) token.attrs = [['align', align[1]!]]
    }
  })
}

function taskLists({ core }: MarkdownIt) {
  core.ruler.after('inline', 'task_list', ({ tokens, Token }) => {
    tokens.forEach(({ children }, index) => {
      const text = children?.[0]
      if (text?.type !== 'text' || tokens[index - 2]?.type !== 'list_item_open') return
      const mark = /^\[([ x])\](?=\s)/i.exec(text.content)
      if (!mark) return
      text.content = text.content.slice(mark[0].length)
      const checkbox = new Token('html_inline', '', 0)
      checkbox.content =
        mark[1] === ' '
          ? '<input type="checkbox" aria-label="未完了のタスク">'
          : '<input type="checkbox" aria-label="完了したタスク" checked>'
      children!.unshift(checkbox)
    })
  })
}

/** 同じ数の、1つか2つのチルダに挟まれた部分を打ち消す。標準の規則は2つだけを扱う。 */
function strikethrough({ inline }: MarkdownIt) {
  inline.ruler.at('strikethrough', (state, silent) => {
    if (silent || state.src[state.pos] !== '~') return false
    const { length, can_open, can_close } = state.scanDelims(state.pos, true)
    state.push('text', '', 0).content = '~'.repeat(length)
    if (length <= 2) {
      const token = state.tokens.length - 1
      // markerは同じ値どうしが対になる。負の値にして、文字コードを使うほかの記号と分ける。
      state.delimiters.push({ marker: -length, token, end: -1, open: can_open, close: can_close })
    }
    state.pos += length
    return true
  })

  inline.ruler2.at('strikethrough', ({ tokens, delimiters, tokens_meta }) => {
    const mark = (index: number, type: string, nesting: Token['nesting']) =>
      Object.assign(tokens[index]!, { type, tag: 's', nesting, content: '' })
    for (const pairs of [delimiters, ...tokens_meta.map((meta) => meta?.delimiters ?? [])]) {
      for (const { marker, token, end } of pairs) {
        if (marker >= 0 || end < 0) continue
        mark(token, 's_open', 1)
        mark(pairs[end]!.token, 's_close', -1)
      }
    }
    return true
  })
}

/** 標準の http(s):// とメールアドレスに www. を加える。スキームのない名前まで広げると、README.md もリンクになる。 */
function bareUrls({ linkify }: MarkdownIt) {
  // 標準の規則がURLに含める末尾の `:` や `~` などを、GitHubと同じく外す。
  for (const scheme of ['http:', 'https:']) {
    linkify.add(scheme, {
      validate(text, position, { re }) {
        const pattern = re.get_http_validator()
        pattern.lastIndex = position
        const url = pattern.exec(text)?.[0]
        if (!url) return 0
        let end = url.length
        while (`?!.,:*_~'"`.includes(url[end - 1]!)) end--
        return end
      },
    })
  }

  const slashes = '//'
  linkify.add('ftp:', null)
  linkify.add(slashes, null)
  linkify.add('www.', {
    validate: (text, position, self) =>
      Math.max(0, self.testSchemaAt(slashes + text.slice(position), 'http:', 0) - slashes.length),
    normalize: (match) => {
      match.url = `http://${match.url}`
    },
  })
}

function footnotes(markdown: MarkdownIt) {
  markdown.use(footnote)
  // `^[本文中に書く脚注]` はGitHubにない。
  markdown.disable('footnote_inline')

  /** 脚注の番号と、同じ脚注への何回目の参照か。どちらも1から数える。 */
  const read = (token: Token | undefined) => {
    const { id, subId = 0 } = token!.meta as { id: number; subId?: number }
    const number = id + 1
    const time = subId + 1
    return { number, time, reference: time > 1 ? `${number}-${time}` : `${number}` }
  }

  Object.assign(markdown.renderer.rules, {
    footnote_ref: (tokens: Token[], index: number) => {
      const { number, reference } = read(tokens[index])
      return `<sup><a href="#fn-${number}" id="fnref-${reference}" data-footnote-ref>${number}</a></sup>`
    },
    footnote_block_open: () => '<section data-footnotes aria-label="脚注"><ol>\n',
    footnote_block_close: () => '</ol></section>\n',
    footnote_open: (tokens: Token[], index: number) => `<li id="fn-${read(tokens[index]).number}">`,
    footnote_anchor: (tokens: Token[], index: number) => {
      const { time, reference } = read(tokens[index])
      // U+FE0Eがないと、↩が絵文字で表示される環境がある。
      const label = `↩\u{fe0e}${time > 1 ? `<sup>${time}</sup>` : ''}`
      return ` <a href="#fnref-${reference}" data-footnote-backref aria-label="本文の${reference}に戻る">${label}</a>`
    },
  } satisfies MarkdownIt['renderer']['rules'])
}

/** 言語名を `<pre lang>` で渡す。`ts:src/a.ts` や `rust,ignore` に続く情報は、GitHubと同じく言語名に含めない。 */
function codeBlocks({ renderer, utils }: MarkdownIt) {
  renderer.rules.fence = (tokens, index) => {
    const { info, content } = tokens[index]!
    const language = /^[^\s:,]*/.exec(utils.unescapeAll(info).trim())![0]
    return `<pre lang="${utils.escapeHtml(language)}"><code>${utils.escapeHtml(content)}</code></pre>\n`
  }
}

/** 文書の先頭で `---` に挟まれたYAMLを、解釈せずに見せる。 */
function frontmatter({ core }: MarkdownIt) {
  core.ruler.after('normalize', 'frontmatter', (state) => {
    const [whole, yaml] = /---[ \t]*\n(.*?)^(?:---|\.\.\.)[ \t]*$/msy.exec(state.src) ?? []
    if (whole === undefined) return
    state.src = state.src.slice(whole.length)
    if (!yaml!.trim()) return
    const push = (type: string, content: string, info = '') =>
      state.tokens.push(Object.assign(new state.Token(type, '', 0), { content, info }))
    push('html_block', '<details open><summary>文書の属性（frontmatter）</summary>\n')
    push('fence', yaml!, 'yaml')
    push('html_block', '</details>\n')
  })
}
