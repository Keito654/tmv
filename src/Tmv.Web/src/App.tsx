import { useEffect, useMemo, useState } from 'preact/hooks'
import { referencesFrom } from './references'
import type { SessionPage } from './sessionPage'
import { type References, viewerFor } from './viewers'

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
  const references = useMemo(() => referencesFrom(page), [page])

  useEffect(() => {
    document.title = page.fileName
    void load(page.sourceUrl).then(setContent)
  }, [page])

  return <main>{view(content, page, references)}</main>
}

function view(content: Content, page: SessionPage, references: References) {
  switch (content.state) {
    case 'loading':
      return null
    case 'failed':
      return <p role="alert">{content.message}</p>
    case 'ready': {
      const { View } = viewerFor(page.fileName)
      return <View source={content.source} references={references} />
    }
  }
}
