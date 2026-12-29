<h1 align="center">
  <img src="images/figure.svg" alt="ロゴ" height="80"><br>
  生HTML
</h1>

<p align="center">
  <a href="https://example.com"><img src="https://img.example.com/badge.svg" alt="バッジ"></a>
</p>

## 使えるHTML

<details open>
<summary>開いた折りたたみ</summary>

中に **Markdown** を書けます。

</details>

<details>
<summary>閉じた折りたたみ</summary>

隠れていた本文です。

</details>

キー <kbd>Ctrl</kbd> + <kbd>C</kbd>、<mark>目印</mark>、H<sub>2</sub>O、x<sup>2</sup>、<ruby>漢字<rt>かんじ</rt></ruby>、<ins>挿入</ins>、<del>削除</del>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/dark.svg">
  <img src="images/light.svg" alt="明暗で変わる画像" width="120">
</picture>

<img src="images/square.png" align="right" width="64" alt="右寄せの画像">

右寄せの画像の左に、本文が回り込みます。

<table>
  <tr><th colspan="2">HTMLの表</th></tr>
  <tr><td align="right">右</td><td>左</td></tr>
</table>

## 取り除くHTML

<script>document.title = 'スクリプトが動いた'</script>
<style>body { display: none }</style>
<iframe src="https://frame.example.com"></iframe>
<img src="images/ない.png" alt="onerrorの画像" onerror="document.title = 'スクリプトが動いた'">
<svg onload="document.title = 'スクリプトが動いた'"></svg>

<div id="app" class="toolbar" style="position: fixed; inset: 0; background: red" onclick="document.title = 'スクリプトが動いた'">画面を覆えない要素</div>

[スクリプトのリンク](javascript:document.title='スクリプトが動いた')

<form action="https://form.example.com"><input name="q" value="フォーム"><button>送信</button></form>
