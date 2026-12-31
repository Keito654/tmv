import type { SessionPage } from './sessionPage'

const firstRetryDelay = 1_000
const maxRetryDelay = 30_000

/**
 * ページが開いている間はWebSocketをつなぎ、離れるときにbeaconで知らせる。
 * サーバーは通知の有無で待つ時間を変えるので、通知は接続の切断と別に送る。
 * @param onAnnounce つながったときと、文書が保存されるたびに、文書の版を受け取る。
 */
export function keepPresence({ root, path }: SessionPage, onAnnounce: (version: string) => void): void {
  let id = ''
  let socket: WebSocket | undefined
  let retry: number | undefined
  let retryDelay = firstRetryDelay

  function connect() {
    id = crypto.randomUUID()
    const current = new WebSocket(`${root}/presence${path}?id=${id}`)
    socket = current
    current.onmessage = ({ data }) => onAnnounce(data)
    current.onopen = () => {
      retryDelay = firstRetryDelay
    }
    current.onclose = () => {
      if (socket !== current) return
      retry = window.setTimeout(connect, retryDelay)
      retryDelay = Math.min(retryDelay * 2, maxRetryDelay)
    }
  }

  function leave() {
    navigator.sendBeacon(`${root}/leave?id=${id}`)
    window.clearTimeout(retry)
    const current = socket
    socket = undefined
    current?.close()
  }

  addEventListener('pagehide', leave)
  addEventListener('pageshow', (event) => {
    if (event.persisted) connect()
  })
  connect()
}
