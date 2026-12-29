import GithubSlugger from 'github-slugger'
import { contentIdPrefix } from '../../position'

/** 見出しに、GitHubと同じ名前のページ内リンクを付ける。 */
export function linkHeadings(body: DocumentFragment): void {
  const slugger = new GithubSlugger()
  for (const heading of body.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const slug = slugger.slug(heading.textContent)
    const anchor = document.createElement('a')
    anchor.className = 'anchor'
    // 見出しに付けると、本文のHTMLが指定したidを失う。
    anchor.id = contentIdPrefix + slug
    anchor.href = `#${slug}`
    anchor.tabIndex = -1
    anchor.ariaHidden = 'true'
    heading.prepend(anchor)
  }
}
