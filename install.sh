#!/bin/sh
# tmvの最新版を ~/.local/bin に導入する。更新にも同じコマンドを使う。
#
#   curl -fsSL https://raw.githubusercontent.com/Keito654/tmv/main/install.sh | sh
#
# ダウンロードが途中で切れたときに何も実行しないように、処理はすべて関数に入れ、最後の行で呼び出す。
set -eu

fail() {
  printf 'エラー: %s\n' "$1" >&2
  exit 1
}

unsupported() {
  fail "$1には対応していません。対応しているのは、macOS（Apple Silicon）、Linux（x64、glibc）、Windows（x64）です。"
}

detect_archive() {
  system=$(uname -s)
  machine=$(uname -m)
  case $system in
    Darwin)
      # Rosettaで動くシェルでは、Apple Siliconでも x86_64 になる。
      if [ "$machine" != arm64 ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" != 1 ]; then
        unsupported 'Intel Mac'
      fi
      archive=tmv-macos-arm64.tar.gz
      ;;
    Linux)
      [ "$machine" = x86_64 ] || unsupported "Linuxの $machine "
      case $(ldd --version 2>&1) in
        *musl*) unsupported 'Alpineなど、muslを使うLinux' ;;
      esac
      archive=tmv-linux-x64.tar.gz
      ;;
    MINGW* | MSYS* | CYGWIN*)
      fail 'WindowsではPowerShellで install.ps1 を使ってください: https://github.com/Keito654/tmv#インストール'
      ;;
    *) unsupported "$system " ;;
  esac
}

download() {
  curl -fsSL -o "$work/$1" "$source/$1" ||
    fail "$source/$1 をダウンロードできませんでした。ネットワークの接続を確かめて、もう一度実行してください。"
}

sha256() {
  if command -v sha256sum >/dev/null; then sha256sum <"$1"; else shasum -a 256 <"$1"; fi | cut -d ' ' -f 1
}

verify() {
  expected=$(awk -v name="$1" '$2 == name { print $1 }' "$work/SHA256SUMS")
  [ -n "$expected" ] || fail "SHA256SUMS に $1 がありません。"
  [ "$(sha256 "$work/$1")" = "$expected" ] ||
    fail "$1 のチェックサムが一致しません。壊れているか、差し替えられたおそれがあります。導入を中止しました。"
}

show_path_help() {
  login_shell=${SHELL:-sh}
  case ${login_shell##*/} in
    zsh) profile=.zshrc ;;
    bash)
      if [ "$system" = Darwin ]; then
        # macOSのターミナルはbashをログインシェルとして起動するので、.bashrc は読まれない。
        # 次の順で最初に見つかったものだけが読まれる。どれもなければ .bash_profile を作る。
        for profile in .bash_profile .bash_login .profile .bash_profile; do
          [ ! -r "$HOME/$profile" ] || break
        done
      else
        profile=.bashrc
      fi
      ;;
    *) profile=.profile ;;
  esac
  target=\~/$profile
  # ZDOTDIR を設定したzshは、~/.zshrc を読まない。
  # zsh 5.9 は、環境変数から受け取った $ZDOTDIR の日本語を壊すので、変数のままでは案内しない。
  if [ "$profile" = .zshrc ] && [ "${ZDOTDIR:-$HOME}" != "$HOME" ]; then
    target="'$(printf %s "$ZDOTDIR/$profile" | sed "s/'/'\\\\''/g")'"
  fi
  case ${login_shell##*/} in
    fish) command='fish_add_path ~/.local/bin' ;;
    # 設定ファイルの最後の行が改行で終わっていないと、その行の続きに書き込んでしまうので、改行から始める。
    *) command="printf '\\nexport PATH=\"\$HOME/.local/bin:\$PATH\"\\n' >> $target" ;;
  esac
  printf '\n%s がPATHに含まれていません。\n' "$folder"
  printf '次のコマンドを実行してからターミナルを開き直すと、tmv で起動できます。\n\n  %s\n' "$command"
}

main() {
  detect_archive
  source=${TMV_DOWNLOAD_URL:-https://github.com/Keito654/tmv/releases/latest/download}
  folder=$HOME/.local/bin
  # mv はフォルダーを置き換えず、その中にファイルを移してしまう。
  [ ! -d "$folder/tmv" ] ||
    fail "$folder/tmv がフォルダーなので、導入できません。移動するか、名前を変えてから、もう一度実行してください。"

  command -v sha256sum >/dev/null || command -v shasum >/dev/null ||
    fail 'チェックサムの検証には、sha256sum か shasum が必要です。どちらかを使えるようにしてから、もう一度実行してください。'

  # 最後の置き換えを名前の変更だけで済ませるために、導入先と同じ場所で作業する。
  mkdir -p "$folder" || fail "$folder を作れませんでした。"
  work=$(mktemp -d "$folder/.tmv-install.XXXXXX") || fail "$folder に書き込めませんでした。"
  trap 'rm -rf "$work"' EXIT
  trap 'exit 1' HUP INT TERM

  echo 'tmvをダウンロードしています…'
  download SHA256SUMS
  download "$archive"
  verify "$archive"
  tar -xzof "$work/$archive" -C "$work" tmv || fail "$archive を展開できませんでした。"
  version=$("$work/tmv" --version 2>&1 </dev/null) ||
    fail "ダウンロードしたtmvを、この環境では起動できませんでした。導入を中止しました。
$version"

  mv -f "$work/tmv" "$folder/tmv"
  echo "$version を $folder/tmv に導入しました。"
  case :$PATH: in
    *":$folder:"*) ;;
    *) show_path_help ;;
  esac
}

main
