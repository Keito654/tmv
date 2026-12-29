import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { matchPictures } from './pictures'
import { keepPosition } from './position'
import { referencesFrom } from './references'
import type { SessionPage } from './sessionPage'
import { Toolbar } from './Toolbar'
import { useSettings } from './useSettings'
import { type ViewerProps, viewerFor, type Zoomable } from './viewers'
import { Zoom } from './Zoom'

type Content =
  | { state: 'loading' }
  | { state: 'ready'; source: string }
  | { state: 'failed'; message: string }

async function load(sourceUrl: string): Promise<Content> {
  try {
    const response = await fetch(sourceUrl)
    const text = await response.text()
    return response.ok ? { state: 'ready', source: text } : { state: 'failed', message: text }
  } catch {
    return {
      state: 'failed',
      message: 'tmvに接続できません。セッションが終了している場合は、もう一度 tmv を実行してください。',
    }
  }
}

export function App({ page }: { page: SessionPage }) {
  const [content, setContent] = useState<Content>({ state: 'loading' })
  const [zoomed, setZoomed] = useState<Zoomable | null>(null)
  const { settings, shownTheme, changeSettings } = useSettings()
  const main = useRef<HTMLElement>(null)
  const references = useMemo(() => referencesFrom(page), [page])

  useEffect(() => {
    document.title = page.fileName
    void load(page.sourceUrl).then(setContent)
  }, [page])

  useLayoutEffect(() => {
    if (content.state === 'ready') keepPosition(main.current!.firstElementChild!)
  }, [content.state])

  useLayoutEffect(() => matchPictures(main.current!, settings.theme), [settings.theme, content])

  return (
    <>
      <main ref={main}>{view(content, page, { references, zoom: setZoomed })}</main>
      <Toolbar theme={shownTheme} width={settings.width} onChange={changeSettings} />
      {zoomed && <Zoom target={zoomed} onClose={() => setZoomed(null)} />}
    </>
  )
}

function view(content: Content, page: SessionPage, props: Omit<ViewerProps, 'source'>) {
  switch (content.state) {
    case 'loading':
      return null
    case 'failed':
      return <p role="alert">{content.message}</p>
    case 'ready': {
      const { View } = viewerFor(page.fileName)
      return <View source={content.source} {...props} />
    }
  }
}
