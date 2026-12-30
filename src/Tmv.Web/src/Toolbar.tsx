import type { Settings, Theme } from './settings'
import './toolbar.css'

interface Props {
  theme: Theme
  width: Settings['width']
  onChange(changed: Partial<Settings>): void
  onReload(): void
  /** 文書を表示していなければ `null`。 */
  onCopy: ((format: CopyFormat) => void) | null
}

export type CopyFormat = 'markdown' | 'text' | 'html'

export const copyFormats: Record<CopyFormat, string> = {
  markdown: 'Markdown',
  text: 'テキスト',
  html: '書式付き（HTML）',
}

export function Toolbar({ theme, width, onChange, onReload, onCopy }: Props) {
  return (
    <header class="toolbar">
      {theme === 'light' ? (
        <IconButton icon="dark" title="ダークテーマにする" onClick={() => onChange({ theme: 'dark' })} />
      ) : (
        <IconButton icon="light" title="ライトテーマにする" onClick={() => onChange({ theme: 'light' })} />
      )}
      {width === 'narrow' ? (
        <IconButton icon="wide" title="本文を広くする" onClick={() => onChange({ width: 'wide' })} />
      ) : (
        <IconButton icon="narrow" title="本文を狭くする" onClick={() => onChange({ width: 'narrow' })} />
      )}
      <IconButton icon="reload" title="ファイルを読み直す" onClick={onReload} />
      <button type="button" class="icon-button icon-copy" title="コピー" popovertarget="copy-menu" disabled={!onCopy} />
      <div id="copy-menu" class="menu" popover="auto" role="group" aria-label="コピーする形式">
        {(Object.keys(copyFormats) as CopyFormat[]).map((format) => (
          <button key={format} type="button" popovertarget="copy-menu" onClick={() => onCopy!(format)}>
            {copyFormats[format]}
          </button>
        ))}
      </div>
    </header>
  )
}

function IconButton({ icon, title, onClick }: { icon: string; title: string; onClick(): void }) {
  return <button type="button" class={`icon-button icon-${icon}`} title={title} onClick={onClick} />
}
