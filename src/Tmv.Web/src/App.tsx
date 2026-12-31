import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { copyHtml, copyMarkdown, copyText } from './clipboard'
import { Notice, type Result } from './Notice'
import { matchPictures } from './pictures'
import { keepPosition } from './position'
import type { SessionPage } from './sessionPage'
import { type CopyFormat, copyFormats, Toolbar } from './Toolbar'
import { useDocument } from './useDocument'
import { useSettings } from './useSettings'
import { viewerFor, type Zoomable } from './viewers'
import { Zoom } from './Zoom'

export function App({ page }: { page: SessionPage }) {
  const { opened, result: loadResult, reload, dismiss } = useDocument(page)
  const [copyResult, setCopyResult] = useState<Result | null>(null)
  const [zoomed, setZoomed] = useState<Zoomable | null>(null)
  const { settings, shownTheme, changeSettings } = useSettings()
  const main = useRef<HTMLElement>(null)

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
      <Toolbar theme={shownTheme} width={settings.width} onChange={changeSettings} onReload={reload} onCopy={opened && copy} />
      <div class="notices">
        <Notice result={opened && loadResult} onClose={dismiss} />
        <Notice result={copyResult} onClose={() => setCopyResult(null)} />
      </div>
      {zoomed && <Zoom target={zoomed} onClose={() => setZoomed(null)} />}
    </>
  )
}
