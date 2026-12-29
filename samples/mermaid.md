# Mermaid

## フローチャート

```mermaid
flowchart LR
  start([開始]) --> read[/文書を読み込む/]
  read --> check{Mermaidの図を含む？}
  check -->|はい| load[Mermaidを読み込む]
  check -->|いいえ| show
  subgraph viewer [ビューアー]
    load --> draw[[図を描く]] --> show[(画面に表示する)]
  end
```

## 図の中のリンク

```mermaid
flowchart LR
  A[GitHub記法の見本] --> B[構文エラーの節] --> C[外部のサイト] --> D[スクリプトのリンク]
  click A "github.md"
  click B "#構文エラー" "このページの下の方へ移る"
  click C "https://example.com/"
  click D "javascript:document.title='スクリプトが動いた'"
```

## 作者が付けた色

```mermaid
flowchart LR
  plan[計画]:::done --> build[実装]:::doing --> ship[配布]
  classDef done fill:#dafbe1,stroke:#1a7f37
  classDef doing fill:#fff8c5,stroke:#9a6700
```

```mermaid
---
config:
  theme: forest
---
flowchart LR
  A[作者が選んだ配色] --> B[フォレスト]
```

## シーケンス図

```mermaid
sequenceDiagram
  autonumber
  actor 利用者
  participant 端末
  participant tmv
  利用者->>端末: tmv a.md
  端末->>+tmv: 子プロセスとして起動する
  tmv-->>-端末: URL
  loop 開いている間
    利用者->>tmv: 文書を読む
  end
  alt ページを閉じた
    tmv->>tmv: 5秒待って終わる
  else 接続が切れた
    tmv->>tmv: 1時間待つ
  end
  Note over 端末,tmv: 端末を閉じても読み続けられる
```

## クラス図

```mermaid
classDiagram
  class ビューアー {
    <<interface>>
    +accepts(名前) bool
    +描画する(文書) void
  }
  class 画面の枠 {
    -拡大中の図
    +拡大する(図) void
  }
  ビューアー <|.. Markdown用
  画面の枠 "1" o-- "1..*" ビューアー : 選ぶ
```

## 状態遷移図

```mermaid
stateDiagram-v2
  [*] --> 接続待ち
  接続待ち --> 接続中: ページが開く
  接続中 --> 終了待ち: ページを離れる
  終了待ち --> 接続中: 5秒以内に戻る
  終了待ち --> [*]: 5秒たつ
```

## ER図

```mermaid
erDiagram
  著者 ||--o{ 文書 : 書く
  文書 ||--|{ 見出し : 含む
  文書 {
    string パス PK
    string 文字コード
  }
```

## ガントチャート

```mermaid
gantt
  title 実装の順序
  dateFormat YYYY-MM-DD
  section 表示
    最小の縦切り   :done, a, 2026-01-05, 5d
    Markdownの表示 :done, b, after a, 7d
    図とズーム     :active, c, after b, 5d
  section 仕上げ
    ツールバー     :d, after c, 5d
    配布           :milestone, after d, 0d
```

## 円グラフ

```mermaid
pie showData
  title 実行ファイルの内訳
  "実行環境" : 62
  "画面" : 12
  "Mermaid" : 26
```

## マインドマップ

```mermaid
mindmap
  root((tmv))
    表示
      Markdown
      図
    軽さ
      起動の速さ
      メモリ
    安全性
```

## Gitのグラフ

```mermaid
gitGraph
  commit id: "最初のコミット"
  branch "機能"
  commit id: "図を追加"
  commit id: "ズームを追加"
  checkout main
  merge "機能" tag: "v0.1.0"
```

## そのほかの図

```mermaid
timeline
  title 描画の流れ
  本文 : 記法を変換する : 検査する
  図 : 読み込む : 描く
```

```mermaid
quadrantChart
  title 機能の優先順位
  x-axis 手間が少ない --> 手間が多い
  y-axis 効果が小さい --> 効果が大きい
  図: [0.6, 0.8]
  ズーム: [0.4, 0.6]
```

```mermaid
xychart-beta
  title "起動から最初のHTMLまで"
  x-axis ["1回目", "2回目", "3回目", "4回目"]
  y-axis "ミリ秒" 0 --> 50
  bar [16, 10, 10, 11]
  line [16, 10, 10, 11]
```

## 構文エラー

間違いのある図は、ほかの図と本文に影響しない。

```mermaid
flowchart LR
  A[開始] --> --> B[終了]
```

```mermaid
図の種類を書き忘れた
```

> [!NOTE]
> 引用の中の図も描く。
>
> ```mermaid
> flowchart LR
>   A[引用] --> B[図]
> ```
