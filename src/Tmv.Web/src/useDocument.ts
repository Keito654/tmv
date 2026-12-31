import { useEffect, useRef, useState } from 'preact/hooks'
import { decodeText } from './decode'
import type { Result } from './Notice'
import { keepPresence } from './presence'
import { referencesFrom } from './references'
import type { SessionPage } from './sessionPage'
import type { ViewerProps } from './viewers'

/** 表示している文書。読み直しに失敗しても、前に読み込んだものを残す。 */
type OpenedDocument = Pick<ViewerProps, 'source' | 'references'>

/** 文書を取りに行った結果。`version` は、読めなかったときにもある。 */
type Fetched = { version: string | null } & ({ source: string } | { error: string })

/** @param wanted この版だけを受け取る。サーバーが渡せなければ `null`。省略すると、今の内容を受け取る。 */
async function fetchDocument(url: string, wanted?: string): Promise<Fetched | null> {
  try {
    const response = await fetch(url, { headers: wanted ? { 'If-Match': wanted } : {} })
    if (response.status === 412) return null
    const version = response.headers.get('ETag')
    if (!response.ok) return { version, error: await response.text() }
    return { version, source: decodeText(await response.arrayBuffer()) }
  } catch {
    if (wanted) return null
    return {
      version: null,
      error: 'tmvに接続できません。セッションが終了している場合は、もう一度 tmv を実行してください。',
    }
  }
}

/** ページの文書を読み込み、保存されるたびに読み直す。 */
export function useDocument(page: SessionPage) {
  const [opened, setOpened] = useState<OpenedDocument | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const loadCount = useRef(0)
  const loading = useRef(false)
  /** 最後に読み込んだ版と、サーバーが最後に知らせてきた版。違えば、読み直す。 */
  const loadedVersion = useRef<string | null>(null)
  const announcedVersion = useRef<string | null>(null)

  async function load(wanted?: string) {
    const count = ++loadCount.current
    loading.current = true
    const fetched = await fetchDocument(page.sourceUrl, wanted)
    if (count !== loadCount.current) return
    loading.current = false

    if (!fetched) {
      // 次の保存が始まっている。書き終えたら、また知らせが来る。
      if (announcedVersion.current === wanted) announcedVersion.current = null
    } else {
      loadedVersion.current = fetched.version
      if ('error' in fetched) {
        setResult({ text: fetched.error, failed: true })
      } else if (wanted) {
        // 画像のURLを変えず、読み込み済みの画像をそのまま見せる。
        setOpened((before) => ({ source: fetched.source, references: before?.references ?? referencesFrom(page) }))
        setResult((before) => (before?.failed ? null : before))
      } else {
        setOpened({ source: fetched.source, references: referencesFrom(page, count) })
        setResult(count > 1 ? { text: '読み直しました', failed: false } : null)
      }
    }
    followAnnounced()
  }

  function followAnnounced() {
    const wanted = announcedVersion.current
    if (!loading.current && wanted && wanted !== loadedVersion.current) void load(wanted)
  }

  useEffect(() => {
    void load()
    keepPresence(page, (version) => {
      announcedVersion.current = version
      followAnnounced()
    })
  }, [])

  return { opened, result, reload: () => load(), dismiss: () => setResult(null) }
}
