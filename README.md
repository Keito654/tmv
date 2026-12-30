# tmv

[mo](https://github.com/k1LoW/mo)を.NETで作り直した、Markdownファイルをブラウザーで読むためのツール。Windows（x64）、macOS（arm64）、Linux（x64）に対応する。

## 機能

### 初版
- GitHub風のMarkdown記法（表、タスクリスト、脚注など）
- GitHub Alerts（`> [!NOTE]` など）
- コードのシンタックスハイライト
- Mermaidの図の表示
- 画像とMermaidの図の拡大表示
- ダークテーマとライトテーマの切り替え
- 本文の幅の切り替え
- ボタンによる再読み込み
- 内容のコピー（Markdown、テキスト、書式付きのHTML）
- YAML frontmatterの表示（折りたたみ）

文書の中の検索には、ブラウザーの標準の検索を使う。

Mermaidの図では、数式、Font Awesomeのアイコン、ELKによる配置、手描き風の見た目を使えない。

### 対応予定
- ファイルのグループ化
- 目次パネル
- ファイル名と内容を対象とした全文検索
- 保存時の自動再読み込み
- 標準入力からの読み込み

### 作らないもの
- LaTeX数式
- Raw表示
- 文字サイズの変更
- MDX
- セッションの保存と復元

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

- [Releases](https://github.com/Keito654/tmv/releases)の最新版をダウンロードし、チェックサムを確かめてから導入する。
- 更新するときも、同じコマンドを実行する。tmvで文書を開いたままでよい。
- 管理者権限は要らない。
- Macでは、macOS 14以降が要る。
- Linuxでは、glibc 2.34以降（Ubuntu 22.04、Debian 12、RHEL 9など）が要る。Alpineなど、muslを使うものには対応しない。
- 表示するブラウザーは、Chrome 126、Edge 126、Firefox 127、Safari 18以降が要る。
- 導入先がPATHに含まれていなければ、設定に使うコマンドを表示する。

削除するには、tmvで開いたページをすべて閉じてから、導入したファイルを消す。PATHに導入先を加えた場合は、その設定も消す。

```sh
rm ~/.local/bin/tmv
```

```powershell
Remove-Item -Recurse "$env:LOCALAPPDATA\Programs\tmv"
```

## 使い方

```sh
tmv a.md
```

既定のブラウザーで文書が開き、ターミナルはすぐ次の入力に戻る。ページを閉じると、tmvも数秒で終わる。ブラウザーの強制終了などで、閉じたことがtmvに伝わらなかったときと、一度もページを開かなかったときは、1時間後に終わる。何度実行しても、それぞれが独立して開く。

| オプション | 内容 |
|---|---|
| `--port <番号>` | 使うポートを指定する。省略すると、空いているポートを選ぶ |
| `--no-open` | ブラウザーを開かず、URLだけを表示する |
| `--help` | 使い方を表示する |
| `--version` | バージョンを表示する |

SSH先の文書を手元のブラウザーで読むには、ポート転送を使う。

```sh
ssh -L 8080:127.0.0.1:8080 <接続先>
tmv --no-open --port 8080 a.md  # SSH先で実行し、表示されたURLを手元のブラウザーで開く
```

手元の8080番が使用中なら、`-L 9000:127.0.0.1:8080` のように空いている番号を使い、URLの番号も9000に書き換えて開く。
