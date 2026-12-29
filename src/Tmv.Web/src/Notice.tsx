import { useEffect } from 'preact/hooks'
import './notice.css'

/** 利用者の操作の結果。 */
export interface Result {
  text: string
  failed: boolean
}

/** 直前の操作の結果を、画面と読み上げの両方で伝える。成功の知らせは、しばらくすると消える。 */
export function Notice({ result, onClose }: { result: Result | null; onClose(): void }) {
  useEffect(() => {
    if (!result || result.failed) return
    const timer = setTimeout(onClose, 3_000)
    return () => clearTimeout(timer)
  }, [result])

  // 同じ結果が続いたときも、keyが変わって要素が作り直され、もう一度伝わる。
  return (
    <>
      <div role="status">
        {result && !result.failed && (
          <p key={result} class="notice">
            {result.text}
          </p>
        )}
      </div>
      {result?.failed && (
        <div key={result} class="notice" role="alert">
          <p>{result.text}</p>
          <button type="button" class="icon-button icon-close" title="閉じる" onClick={onClose} />
        </div>
      )}
    </>
  )
}
