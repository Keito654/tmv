import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { copyHtml, copyMarkdown, copyText } from './clipboard'
import { decodeText } from './decode'
import { Notice, type Result } from './Notice'
import { matchPictures } from './pictures'
import { keepPosition } from './position'
import { referencesFrom } from './references'
import type { SessionPage } from './sessionPage'
import { type CopyFormat, copyFormats, Toolbar } from './Toolbar'
import { useSettings } from './useSettings'
import { type ViewerProps, viewerFor, type Zoomable } from './viewers'
import { Zoom } from './Zoom'

/** 表示している文書。読み直しに失敗しても、前に読み込んだものを残す。 */
type OpenedDocument = Pick<ViewerProps, 'source' | 'references'>

async function fetchSource(url: string): Promise<string> {
  const response = await fetch(url).catch(() => {
    throw new Error('tmvに接続できません。セッションが終了している場合は、もう一度 tmv を実行してください。')
  })
  if (!response.ok) throw new Error(await response.text())
  return decodeText(await response.arrayBuffer())
}

export function App({ page }: { page: SessionPage }) {
  const [opened, setOpened] = useState<OpenedDocument | null>(null)
  const [loadResult, setLoadResult] = useState<Result | null>(null)
  const [copyResult, setCopyResult] = useState<Result | null>(null)
  const [zoomed, setZoomed] = useState<Zoomable | null>(null)
  const { settings, shownTheme, changeSettings } = useSettings()
  const main = useRef<HTMLElement>(null)
  const loadCount = useRef(0)

  async function load() {
    const count = ++loadCount.current
    try {
      const source = await fetchSource(page.sourceUrl)
      if (count !== loadCount.current) return
      setOpened({ source, references: referencesFrom(page, count) })
      setLoadResult(count > 1 ? { text: '読み直しました', failed: false } : null)
    } catch (error) {
      if (count === loadCount.current) setLoadResult({ text: (error as Error).message, failed: true })
    }
  }

  async function copy(format: CopyFormat) {
    const content = main.current!.firstElementChild!
    const formats = {
      markdown: () => copyMarkdown(opened!.source),
      text: () => copyText(content),
      html: () => copyHtml(content),
    }
    try {
      await formats[format]()
      setCopyResult({ text: `${copyFormats[format]}をコピーしました`, failed: false })
    } catch (error) {
      setCopyResult({ text: `コピーできませんでした: ${(error as Error).message}`, failed: true })
    }
  }

  useEffect(() => {
    document.title = page.fileName
    void load()
  }, [])

  useLayoutEffect(() => {
    if (opened) keepPosition(main.current!.querySelector('article')!)
  }, [opened !== null])

  useLayoutEffect(() => matchPictures(main.current!, settings.theme), [settings.theme, opened])

  const { View } = viewerFor(page.fileName)
  return (
    <>
      <main ref={main}>
        {opened ? <View {...opened} zoom={setZoomed} /> : loadResult && <p role="alert">{loadResult.text}</p>}
      </main>
      <Toolbar theme={shownTheme} width={settings.width} onChange={changeSettings} onReload={load} onCopy={opened && copy} />
      <div class="notices">
        <Notice result={opened && loadResult} onClose={() => setLoadResult(null)} />
        <Notice result={copyResult} onClose={() => setCopyResult(null)} />
      </div>
      {zoomed && <Zoom target={zoomed} onClose={() => setZoomed(null)} />}
    </>
  )
}
