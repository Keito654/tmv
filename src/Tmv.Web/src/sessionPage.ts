export interface SessionPage {
  /** `/{token}`。末尾に `/` を付けない。 */
  root: string
  /** 画面のURL。文書の相対リンクはこのURLを基準に解決する。 */
  url: URL
  /** 文書の内容を返すURL。 */
  sourceUrl: URL
  fileName: string
}

/** 画面のURL `/{token}/view/{path}` を読み解く。 */
export function sessionPage(url: URL): SessionPage {
  const [, token = '', , ...path] = url.pathname.split('/')
  return {
    root: `/${token}`,
    url,
    sourceUrl: new URL(`/${token}/doc/${path.join('/')}`, url),
    fileName: decodeURIComponent(path.at(-1) ?? ''),
  }
}
