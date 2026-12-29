export interface SessionPage {
  /** `/{token}`。末尾に `/` を付けない。 */
  root: string
  /** 文書の内容を返すURL。 */
  sourceUrl: string
  /** 文書の絶対パスを、区切りごとに符号化したもの。`/Users/a/b.md` や `/C:/a/b.md` になる。 */
  path: string
  fileName: string
}

/** 画面のURL `/{token}/view/{path}` を読み解く。 */
export function sessionPage(url: URL): SessionPage {
  const [, token = '', , ...segments] = url.pathname.split('/')
  const path = `/${segments.join('/')}`
  return {
    root: `/${token}`,
    sourceUrl: `/${token}/doc${path}`,
    path,
    fileName: decode(segments.at(-1) ?? ''),
  }
}

/** `100%.md` のように、符号化されていない `%` を含む名前はそのまま返す。 */
export function decode(encoded: string): string {
  try {
    return decodeURIComponent(encoded)
  } catch {
    return encoded
  }
}
