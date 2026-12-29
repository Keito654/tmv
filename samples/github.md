# GitHub記法

[はじめに（概要）](#はじめに概要)、[重複する見出しの2つ目](#重複-1)、[折りたたみの中](#折りたたみの中の見出し) に移動できます。

## はじめに（概要）

GitHubで使える記法の見本です。

## 表

| 左揃え | 中央揃え | 右揃え | 指定なし |
|:---|:---:|---:|---|
| a | b | 1 | `code` |
| 長めの文字列 | **強調** | 1,234 | [リンク](https://example.com) |
| 縦棒 \| を含む | | 56,789 | |

| column_0 | column_1 | column_2 | column_3 | column_4 | column_5 | column_6 | column_7 | column_8 |
|---|---|---|---|---|---|---|---|---|
| `very_long_value_0` | `very_long_value_1` | `very_long_value_2` | `very_long_value_3` | `very_long_value_4` | `very_long_value_5` | `very_long_value_6` | `very_long_value_7` | `very_long_value_8` |

## タスクリスト

- [x] 完了したタスク
- [ ] 未完了のタスク
  - [x] 入れ子のタスク
  - ふつうの項目
- [ ] **強調** を含むタスク

## 打ち消し線

~~2つのチルダ~~ と ~1つのチルダ~ が使えます。

## 裸のURL

https://example.com/path?q=1 と www.example.com と mail@example.com はリンクになります。
README.md や example.com はリンクになりません。

## 脚注

脚注は本文から参照できます[^1]。名前も付けられます[^名前]。同じ脚注を2回参照できます[^1]。

[^1]: 1つ目の脚注です。
[^名前]: 名前を付けた脚注です。

    2つ目の段落と、`コード` を含みます。

## 重複

1つ目です。

## 重複

2つ目です。

<details>
<summary>折りたたみ</summary>

### 折りたたみの中の見出し

ページ内リンクで移動すると、自動で開きます。

</details>
