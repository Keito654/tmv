export type Theme = 'light' | 'dark'

export interface Settings {
  /** `null` の間はOSの設定に従う。 */
  theme: Theme | null
}

/** 前のセッションで選んだ設定。Cookieはほかのプログラムも書けるので、知らない値は選んでいないものとして扱う。 */
export function loadSettings(): Settings {
  const cookies = new URLSearchParams(document.cookie.replaceAll('; ', '&'))
  const load = <Value extends string>(name: keyof Settings, values: readonly Value[]) =>
    values.find((value) => value === cookies.get(`tmv-${name}`))
  return { theme: load('theme', ['light', 'dark']) ?? null }
}

/** ポートはセッションごとに違うので、ポートによらず共有できるCookieに残す。 */
export function saveSettings(settings: Partial<Settings>): void {
  for (const [name, value] of Object.entries(settings)) {
    if (value) document.cookie = `tmv-${name}=${value}; path=/; max-age=31536000; samesite=strict`
  }
}

export function applySettings({ theme }: Settings): void {
  document.documentElement.style.colorScheme = theme ?? ''
}
