import type { SessionPage } from './sessionPage'
import { hasViewer, type References } from './viewers'

// file: のURLは、ドライブ名や共有フォルダーの扱いがブラウザーとOSで違うので、相対パスの解決に使わない。
const localOrigin = 'http://tmv.invalid'

/** 文書を基準に、本文のURLをセッションの経路に直す。 */
export function referencesFrom({ root, path }: SessionPage): References {
  const drive = driveOf(path)

  const parse = (url: string) => {
    if (url.startsWith('//')) return URL.parse(`https:${url}`)
    return URL.parse(/^[a-z]:[\\/]/i.test(url) ? `/${url}` : url, localOrigin + path)
  }
  const local = (route: 'view' | 'file', { pathname, search, hash }: URL) =>
    `${root}/${route}${driveOf(pathname) ? '' : drive}${pathname}${search}${hash}`

  return {
    link(url) {
      if (url.startsWith('#')) return { href: url, newTab: false }
      const target = parse(url)
      if (target?.origin === localOrigin) {
        return hasViewer(target.pathname)
          ? { href: local('view', target), newTab: false }
          : { href: local('file', target), newTab: true }
      }
      switch (target?.protocol) {
        case 'http:':
        case 'https:':
          return { href: target.href, newTab: true }
        case 'mailto:':
          return { href: target.href, newTab: false }
        default:
          return null
      }
    },

    image(url) {
      const target = parse(url)
      if (target?.origin === localOrigin) return local('file', target)
      if (target?.protocol === 'https:') return target.href
      return /^data:image\//i.test(url) ? url : null
    },
  }
}

/** Windowsの `/C:/a/b.md` なら `/C:`。ほかのOSでは空。 */
const driveOf = (path: string) => /^\/[a-z]:(?=\/)/i.exec(path)?.[0] ?? ''
