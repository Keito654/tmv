import type { Settings, Theme } from './settings'
import './toolbar.css'

interface Props {
  theme: Theme
  width: Settings['width']
  onChange(changed: Partial<Settings>): void
  onReload(): void
}

export function Toolbar({ theme, width, onChange, onReload }: Props) {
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
    </header>
  )
}

function IconButton({ icon, title, onClick }: { icon: string; title: string; onClick(): void }) {
  return <button type="button" class={`icon-button icon-${icon}`} title={title} onClick={onClick} />
}
