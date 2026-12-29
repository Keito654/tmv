# tmv

[mo](https://github.com/k1LoW/mo)を.NETで作り直したMarkdownビュアー。Windows(x64), macos(arm64), linux(x64)対応。

## 機能

### 初版
- GitHub風のMarkdown記法（表、タスクリスト、脚注など）
- コードのシンタックスハイライト
- Mermaidのレンダリング
- Fullscreen zoom modal for images and Mermaid diagrams
- dark theme Dark / light theme light theme
- YAML frontmatter display (collapsible metadata block)
- Copy content (Markdown / Text / HTML)
- md内の検索
- コンテンツの幅を広く／狭い表示狭く切り替える
- ボタンによる再読み込み機能

### 対応予定
- ファイルグループ化
- 目次パネル
- ファイル名とコンテンツ全体を対象とした全文検索
- 保存時にリアルタイムでファイルを再読み込み（CLI経由で開いたファイルの場合）

## 目指すもの
- 軽量である
  - 複数個起動にも対応

## インストール

macOS（Apple Silicon）とLinux（x64）では、次のコマンドを実行する。`~/.local/bin/tmv` に入る。

```sh
curl -fsSL https://raw.githubusercontent.com/Keito654/tmv/main/install.sh | sh
```

Windows（x64）では、PowerShellで次のコマンドを実行する。`%LOCALAPPDATA%\Programs\tmv\tmv.exe` に入る。

```powershell
irm https://raw.githubusercontent.com/Keito654/tmv/main/install.ps1 | iex
```

- [Releases](https://github.com/Keito654/tmv/releases)の最新版をダウンロードし、チェックサムを確かめてから導入する。Releasesに何もないうちは、エラーになる。
- 更新するときも、同じコマンドを実行する。tmvで文書を開いたままでよい。
- 管理者権限は要らない。
- Macでは、macOS 14以降が要る。
- Linuxでは、glibc 2.34以降（Ubuntu 22.04、Debian 12、RHEL 9など）が要る。Alpineなど、muslを使うものには対応しない。
- 導入先がPATHに含まれていなければ、設定に使うコマンドを表示する。

削除するには、tmvで開いたページをすべて閉じてから、導入したファイルを消す。PATHに導入先を加えた場合は、その設定も消す。

```sh
rm ~/.local/bin/tmv
```

```powershell
Remove-Item -Recurse "$env:LOCALAPPDATA\Programs\tmv"
```
