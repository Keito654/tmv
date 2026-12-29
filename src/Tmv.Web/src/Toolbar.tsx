import type { Settings, Theme } from './settings'
import './toolbar.css'

interface Props {
  theme: Theme
  onChange(changed: Partial<Settings>): void
}

export function Toolbar({ theme, onChange }: Props) {
  return (
    <header class="toolbar">
      {theme === 'light' ? (
        <IconButton icon="dark" title="ダークテーマにする" onClick={() => onChange({ theme: 'dark' })} />
      ) : (
        <IconButton icon="light" title="ライトテーマにする" onClick={() => onChange({ theme: 'light' })} />
      )}
    </header>
  )
}

function IconButton({ icon, title, onClick }: { icon: string; title: string; onClick(): void }) {
  return <button type="button" class={`icon-button icon-${icon}`} title={title} onClick={onClick} />
}
