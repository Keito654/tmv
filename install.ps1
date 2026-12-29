# tmvの最新版を %LOCALAPPDATA%\Programs\tmv に導入する。更新にも同じコマンドを使う。
#
#   irm https://raw.githubusercontent.com/Keito654/tmv/main/install.ps1 | iex
#
# iex は呼び出し元のスコープで動くので、利用者のセッションに変数や設定を残さないように、全体をブロックに入れる。
# ファイルにBOMを付けない。irm はBOMを取り除かず、iex がBOMをコマンド名の一部として読んでしまう。
& {
    $ErrorActionPreference = 'Stop'
    # Windows PowerShell 5.1 は、進み具合を表示するとダウンロードが極端に遅くなる。
    $ProgressPreference = 'SilentlyContinue'

    if ($env:OS -ne 'Windows_NT') {
        throw 'install.ps1 はWindows用です。macOSとLinuxでは install.sh を使ってください: https://github.com/Keito654/tmv#インストール'
    }
    # 64ビットのWindowsで動く32ビットのPowerShellでは、PROCESSOR_ARCHITECTURE が x86 になる。
    $architecture = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if ($architecture -ne 'AMD64') {
        throw "Windowsの $architecture には対応していません。対応しているのは、macOS（Apple Silicon）、Linux（x64、glibc）、Windows（x64）です。"
    }

    $archive = 'tmv-windows-x64.zip'
    $source = if ($env:TMV_DOWNLOAD_URL) { $env:TMV_DOWNLOAD_URL } else { 'https://github.com/Keito654/tmv/releases/latest/download' }
    $folder = Join-Path $env:LOCALAPPDATA 'Programs\tmv'
    $installed = Join-Path $folder 'tmv.exe'
    $work = Join-Path $folder ".tmv-install.$([guid]::NewGuid())"
    $downloaded = Join-Path $work 'tmv.exe'

    New-Item -ItemType Directory -Force -Path $work | Out-Null
    try {
        Write-Host 'tmvをダウンロードしています…'
        foreach ($name in 'SHA256SUMS', $archive) {
            try {
                Invoke-WebRequest -UseBasicParsing -Uri "$source/$name" -OutFile (Join-Path $work $name)
            }
            catch {
                throw "$source/$name をダウンロードできませんでした。ネットワークの接続を確かめて、もう一度実行してください。（$($_.Exception.Message)）"
            }
        }

        $expected = foreach ($line in Get-Content -LiteralPath (Join-Path $work 'SHA256SUMS')) {
            $hash, $name = -split $line
            if ($name -eq $archive) { $hash }
        }
        if (-not $expected) { throw "SHA256SUMS に $archive がありません。" }

        # Get-FileHash と Expand-Archive は、Windowsの既定の実行ポリシーでは読み込めないことがある。
        $bytes = [IO.File]::ReadAllBytes((Join-Path $work $archive))
        $actual = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)) -replace '-'
        if ($actual -ne $expected) {
            throw "$archive のチェックサムが一致しません。壊れているか、差し替えられたおそれがあります。導入を中止しました。"
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $work $archive), $work)

        try {
            $version = & $downloaded --version
            $started = $LASTEXITCODE -eq 0
        }
        catch {
            $started = $false
        }
        if (-not $started) { throw 'ダウンロードしたtmvを、この環境では起動できませんでした。導入を中止しました。' }

        if (Test-Path -LiteralPath $installed) {
            # 実行中のファイルは消せないが、名前は変えられる。古い版は、使い終わった後の更新で消す。
            [IO.File]::Replace($downloaded, $installed, (Join-Path $folder "tmv.exe.$([guid]::NewGuid()).old"))
        }
        else {
            [IO.File]::Move($downloaded, $installed)
        }
        Get-ChildItem -LiteralPath $folder -Filter 'tmv.exe.*.old' | Remove-Item -Force -ErrorAction SilentlyContinue
    }
    finally {
        Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    }

    Write-Host "$version を $installed に導入しました。"
    $path = "$env:Path;$([Environment]::GetEnvironmentVariable('Path', 'User'))" -split ';'
    if ($path -notcontains $folder) {
        # PowerShellは、’ なども引用符とみなす。
        $quoted = [Management.Automation.Language.CodeGeneration]::EscapeSingleQuotedStringContent($folder)
        # SetEnvironmentVariable でPathを書くと、%USERPROFILE% などが展開したままになるので、レジストリに直接書く。
        # その後の SetEnvironmentVariable は、存在しない変数を消すだけだが、環境変数の変更をWindowsに通知する。
        # 通知しないと、新しく開くターミナルに反映されない。
        Write-Host @"

$folder がPATHに含まれていません。
次のコマンドを実行してからターミナルを開き直すと、tmv で起動できます。

  Set-ItemProperty -Path HKCU:\Environment -Name Path -Type ExpandString -Value ((Get-Item HKCU:\Environment).GetValue('Path', '', 'DoNotExpandEnvironmentNames') + ';$quoted'); [Environment]::SetEnvironmentVariable('TMV_PATH_UPDATED', [NullString]::Value, 'User')
"@
    }
}
