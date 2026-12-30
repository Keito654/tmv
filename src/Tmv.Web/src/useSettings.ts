import { useEffect, useLayoutEffect, useState } from 'preact/hooks'
import { applySettings, loadSettings, type Settings, saveSettings, type Theme } from './settings'

const darkOs = matchMedia('(prefers-color-scheme: dark)')
const osTheme = (): Theme => (darkOs.matches ? 'dark' : 'light')

/** 設定を画面に当て、変えた設定を次のセッションのために残す。 */
export function useSettings() {
  const [settings, setSettings] = useState(loadSettings)
  const [fallbackTheme, setFallbackTheme] = useState(osTheme)

  useLayoutEffect(() => applySettings(settings), [settings])

  useEffect(() => {
    // Safariは、JSで書いたCookieを7日で消す。
    saveSettings(settings)
    darkOs.addEventListener('change', () => setFallbackTheme(osTheme))
    addEventListener('pageshow', ({ persisted }) => {
      if (persisted) setSettings(loadSettings())
    })
  }, [])

  return {
    settings,
    /** 今見えている明暗。 */
    shownTheme: settings.theme ?? fallbackTheme,
    changeSettings(changed: Partial<Settings>) {
      saveSettings(changed)
      setSettings((current) => ({ ...current, ...changed }))
    },
  }
}
