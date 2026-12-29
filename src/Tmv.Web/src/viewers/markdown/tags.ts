/** GitHubが残すタグに合わせる。 */
export const allowedTags = (
  'a abbr b bdo blockquote br caption cite code dd del details dfn div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 ' +
  'hr i img input ins kbd li mark ol p picture pre q rp rt ruby s samp section small source span strike strong sub ' +
  'summary sup table tbody td tfoot th thead time tr tt ul var wbr'
).split(' ')

// ブラウザーは `<image>` を `<img>` として読む。
const keptTags = new Set([...allowedTags, 'image'])

/** GitHubがタグとして扱わず、文字で見せるもの。GFMの仕様の「Disallowed Raw HTML」にあたる。 */
const literalTags = new Set('title textarea style xmp iframe noembed noframes script plaintext'.split(' '))

/** `<` と、その種類が決まる所まで。コメント、宣言とCDATAと処理命令、タグのどれでもなければ `<` だけ。 */
const opening = /<(?:(!--)|(![A-Z]|!\[CDATA\[|\?[A-Za-z])|\/?([A-Za-z][^\t\n\f\r />]*))?/g

/** タグの名前より後ろの、HTMLの仕様と同じ読み方。今の状態の行と、次の文字の種類の列から、次の状態を引く。 */
const transitions = [
  // ほか 空白 / = > " '
  [1, 0, 0, 1, 6, 1, 1], // 0: 属性の前
  [1, 1, 0, 2, 6, 1, 1], // 1: 属性の名前と、その後ろの空白
  [5, 2, 5, 5, 6, 3, 4], // 2: 値の前
  [3, 3, 3, 3, 3, 0, 3], // 3: 「"」で囲んだ値
  [4, 4, 4, 4, 4, 4, 0], // 4: 「'」で囲んだ値
  [5, 0, 5, 5, 6, 5, 5], // 5: 囲まない値
] as const
const closed = 6
const columns = new Map(['\t\n\f\r ', '/', '=', '>', '"', "'"].flatMap((kind, index) => [...kind].map((char) => [char, index + 1])))

/**
 * 生の `<` を、許可したタグの始まりにだけ残す。
 * 許可しないタグ、コメント、宣言などは除き、ほかの `<` は文字にする。閉じていないものも、後ろを巻き込まないように文字にする。
 *
 * ブラウザーに読ませてからでは遅い。`<svg>` や閉じていないタグは後ろの本文を取り込み、コメントのある段落は、
 * 文字としての `<x` もあるとDOMPurifyが捨てる。先頭から1回だけ読むので、除いた跡の前後がタグになることもない。
 */
export function keepAllowedTags(html: string): string {
  const endOfComment = reader(html, /-?>|[^]*?--!?>/y)
  const endOfDeclaration = reader(html, /[^>]*>/y)
  const endOfTag = tagReader(html)
  let result = ''
  // ここまでは `result` に写した。大半は許可したタグなので、変える所に来たときにまとめて写す。
  let copied = 0
  let position = 0
  for (;;) {
    opening.lastIndex = position
    const found = opening.exec(html)
    if (!found) return result + html.slice(copied)
    position = opening.lastIndex

    const [text, comment, declaration, name] = found
    const tag = name?.toLowerCase() ?? ''
    let end = 0
    if (comment) end = endOfComment(position)
    else if (declaration) end = endOfDeclaration(position)
    else if (tag && !literalTags.has(tag)) end = endOfTag(position)

    position = end || position
    if (end && keptTags.has(tag)) continue

    result += html.slice(copied, found.index)
    if (!end) result += text.replaceAll('<', '&lt;')
    copied = position
  }
}

/** `pattern` に合う部分の終わりを返す関数。なければ0。一度なければ、その後ろにもないので探さない。 */
function reader(html: string, pattern: RegExp) {
  let exists = true
  return (position: number): number => {
    pattern.lastIndex = position
    exists &&= pattern.test(html)
    return exists ? pattern.lastIndex : 0
  }
}

/** 名前の後ろから読んで、タグの終わりを返す関数。閉じていなければ0。 */
function tagReader(html: string) {
  // 位置ごとに、読んだ状態を1ビットずつ記録する。同じ組に戻ったら、前と同じく閉じない。
  // どの組も1回しか読まないので、時間は長さに比例する。
  const visited = new Uint8Array(html.length)
  return (position: number): number => {
    for (let state = 0; position < html.length; position++) {
      const states = visited[position]!
      if (states & (1 << state)) return 0
      visited[position] = states | (1 << state)
      state = transitions[state]![columns.get(html[position]!) ?? 0]!
      if (state === closed) return position + 1
    }
    return 0
  }
}
