/**
 * 導入スクリプトを、READMEに書いたコマンドのまま、手元のHTTPサーバーに置いた偽のリリースに対して動かす。
 * `dotnet publish src/Tmv -c Release` と `node packaging/pack.ts` で作った実物のアーカイブも使う。
 */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import { createTemporaryFolder, findTmv, isRunning, isWindows, type Result, run } from '../tests/e2e/processes.ts'
import { archiveName, pack, releaseFolder } from './pack.ts'

const repository = path.join(import.meta.dirname, '..')
const read = (name: string) => readFileSync(path.join(repository, name), 'utf8')
const realVersion = process.env.TMV_VERSION ?? /<Version>(.*)<\/Version>/.exec(read('src/Tmv/Tmv.csproj'))![1]!

type Handler = (response: ServerResponse) => void
type Release = Record<string, Buffer | Handler>

const requests: string[] = []
let release: Release = {}
const server = createServer(({ url }, response) => {
  if (url === '/install.sh' || url === '/install.ps1') {
    // raw.githubusercontent.com が返すヘッダーと同じ。
    response.setHeader('Content-Type', 'text/plain; charset=utf-8')
    response.end(read(url))
    return
  }

  const name = url!.replace('/release/', '')
  requests.push(name)
  const content = release[name]
  if (typeof content === 'function') content(response)
  else response.writeHead(content ? 200 : 404).end(content)
})
before(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)))
after(() => server.close())
const serverUrl = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`

let sandbox: string
beforeEach(() => {
  // 空白、日本語、引用符を含むホームフォルダーでも動くことを、すべての試験で確かめる。PowerShellでは ’ も引用符になる。
  sandbox = createTemporaryFolder("tmv 'O’Neil' 導入 ")
  requests.length = 0
  release = {}
})
afterEach(() => {
  for (const pid of findSessions()) process.kill(pid, 'SIGKILL')
  rmSync(sandbox, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})
/** プロセスの一覧では日本語が化けるので、一時フォルダーの末尾の無作為な文字で探す。 */
const findSessions = () => findTmv(sandbox.split(' ').at(-1)!)

const executable = isWindows ? 'tmv.exe' : 'tmv'
const installFolder = () => path.join(sandbox, isWindows ? 'Programs\\tmv' : '.local/bin')
const installed = () => path.join(installFolder(), executable)

function writeScript(file: string, lines: string[]): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, ['#!/bin/sh', ...lines, ''].join('\n'), { mode: 0o755 })
}

function releaseOf(archive: Buffer): Release {
  const hash = createHash('sha256').update(archive).digest('hex')
  return { [archiveName]: archive, SHA256SUMS: Buffer.from(`${'0'.repeat(64)}  another-file\n${hash}  ${archiveName}\n`) }
}

const realRelease = () => releaseOf(readFileSync(path.join(releaseFolder, archiveName)))

/** Windowsに標準で入っているコンパイラーで、C#の実行ファイルを作る。 */
function compile(output: string, source: string): void {
  writeFileSync(`${output}.cs`, source)
  const compiler = path.join(process.env.SystemRoot!, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  execFileSync(compiler, ['/nologo', `/out:${output}`, `${output}.cs`])
}

/** `--version` に答えるだけのtmvのリリース。 */
function fakeRelease(version: string, exitCode = 0): Release {
  const contents = path.join(sandbox, 'fake', version)
  mkdirSync(contents, { recursive: true })
  if (isWindows) {
    compile(
      path.join(contents, executable),
      `class Tmv { static int Main() { System.Console.WriteLine("tmv ${version}"); return ${exitCode}; } }`,
    )
  } else {
    writeScript(path.join(contents, executable), [`echo "tmv ${version}"`, `exit ${exitCode}`])
  }
  for (const name of ['LICENSE', 'THIRD-PARTY-NOTICES.txt']) writeFileSync(path.join(contents, name), '')
  return releaseOf(readFileSync(pack(contents, contents)))
}

/**
 * 環境変数の変更の通知を待ち始める。返した関数は、通知を受け取ったかを答える。
 * エクスプローラーは、この通知を受けて、新しく開く端末に渡す環境変数を読み直す。
 */
async function listenForEnvironmentChange(): Promise<() => Promise<boolean>> {
  const listener = path.join(sandbox, 'listener.exe')
  compile(
    listener,
    `class Listener : System.Windows.Forms.Form {
      protected override void WndProc(ref System.Windows.Forms.Message message) {
        const int WM_SETTINGCHANGE = 0x1A;
        if (message.Msg == WM_SETTINGCHANGE &&
            System.Runtime.InteropServices.Marshal.PtrToStringUni(message.LParam) == "Environment") {
          System.Environment.Exit(0);
        }
        base.WndProc(ref message);
      }
      static void Main() {
        using (var listener = new Listener()) {
          System.Console.WriteLine(listener.Handle);
          System.Windows.Forms.Application.Run();
        }
      }
    }`,
  )
  const child = spawn(listener, { stdio: ['ignore', 'pipe', 'inherit'], timeout: 20_000 })
  const received = new Promise<boolean>((resolve) => child.on('close', (code) => resolve(code === 0)))
  await new Promise((resolve) => child.stdout.once('data', resolve))
  return () => received
}

function environment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const source = { TMV_DOWNLOAD_URL: `${serverUrl()}/release` }
  if (!isWindows) {
    return {
      HOME: sandbox,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      SHELL: '/bin/sh',
      TMPDIR: sandbox,
      ...source,
      ...overrides,
    }
  }

  // PowerShell 7 から試験を動かすと、引き継いだ PSModulePath のために、5.1 が 7 のモジュールを読み込もうとする。
  const inherited = Object.entries(process.env).filter(([name]) => !/^(path|psmodulepath)$/i.test(name))
  return {
    ...Object.fromEntries(inherited),
    PATH: process.env.PATH,
    LOCALAPPDATA: sandbox,
    ...source,
    ...overrides,
  }
}

/** READMEに書いた1行のコマンド。取得先だけを手元のサーバーに替える。 */
const readmeCommand = (start: string) =>
  read('README.md')
    .split('\n')
    .find((line) => line.startsWith(start))!
    .replace('https://raw.githubusercontent.com/Keito654/tmv/main', serverUrl())

type Run = (command: string, overrides?: NodeJS.ProcessEnv) => Promise<Result>

const sh: Run = (command, overrides) => run('/bin/sh', ['-c', command], { env: environment(overrides) })

/** 実行ポリシーは、Windowsの既定のうち最も厳しいものにする。 */
const powershell =
  (program: string): Run =>
  (command, overrides) =>
    run(
      program,
      [
        ...['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Restricted', '-Command'],
        `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); ${command}`,
      ],
      { env: environment({ NO_COLOR: '1', ...overrides }) },
    )

const windowsPowerShell = (system: string) =>
  path.join(process.env.SystemRoot!, system, 'WindowsPowerShell/v1.0/powershell.exe')

const shells: Record<string, Run> = isWindows
  ? {
      'Windows PowerShell 5.1': powershell(windowsPowerShell('System32')),
      'PowerShell 7': powershell('pwsh'),
    }
  : { sh }
const installCommand = () => readmeCommand(isWindows ? 'irm ' : 'curl ')

/** `expected` のどれかを含む。PowerShellはエラー文を折り返し、行頭に「|」を付けることがあるので、無視して比べる。 */
function assertIncludes(text: string, ...expected: string[]): void {
  const compact = (value: string) => value.replace(/[\s|]/g, '')
  assert.ok(expected.some((candidate) => compact(text).includes(compact(candidate))), text)
}

const installedVersion = async () => (await run(installed(), ['--version'])).stdout.trim()

/** 起動できるtmvだけがあり、作業用のファイルが残っていない。 */
async function assertInstalled(version: string): Promise<void> {
  assert.equal(await installedVersion(), `tmv ${version}`)
  assert.deepEqual(readdirSync(installFolder()), [executable])
}

const cutOff = (content: Buffer): Handler => (response) => {
  response.writeHead(200, { 'Content-Length': content.length })
  response.write(content.subarray(0, content.length / 2), () => response.destroy())
}

const failures: [name: string, broken: () => Release, ...messages: string[]][] = [
  [
    'チェックサムが一致しない',
    () => ({ ...fakeRelease('2.0.0'), SHA256SUMS: fakeRelease('3.0.0').SHA256SUMS! }),
    'チェックサムが一致しません',
  ],
  [
    'チェックサムが載っていない',
    () => ({ ...fakeRelease('2.0.0'), SHA256SUMS: Buffer.from(`${'0'.repeat(64)}  another-file\n`) }),
    `SHA256SUMS に ${archiveName} がありません`,
  ],
  ['リリースがない', () => ({}), 'SHA256SUMS をダウンロードできませんでした'],
  [
    'アーカイブがない',
    () => ({ SHA256SUMS: fakeRelease('2.0.0').SHA256SUMS! }),
    `${archiveName} をダウンロードできませんでした`,
  ],
  [
    'アーカイブの途中で通信が切れる',
    () => {
      const complete = fakeRelease('2.0.0')
      return { ...complete, [archiveName]: cutOff(complete[archiveName] as Buffer) }
    },
    `${archiveName} をダウンロードできませんでした`,
    // Windows PowerShell 5.1 は途中までの内容を成功として扱うので、チェックサムで気付く。
    `${archiveName} のチェックサムが一致しません`,
  ],
  ['新しい版が起動しない', () => fakeRelease('2.0.0', 1), '起動できませんでした'],
]

for (const [shell, runIn] of Object.entries(shells)) {
  async function installSuccessfully(from: Release, overrides?: NodeJS.ProcessEnv): Promise<Result> {
    release = from
    const result = await runIn(installCommand(), overrides)
    assert.equal(result.code, 0, result.stderr)
    assert.equal(result.stderr, '')
    return result
  }

  describe(shell, () => {
    test('実物のリリースを新しく導入する', async () => {
      const result = await installSuccessfully(realRelease())

      assertIncludes(result.stdout, `tmv ${realVersion} を ${installed()} に導入しました。`)
      await assertInstalled(realVersion)
    })

    test('同じコマンドで更新する', async () => {
      await installSuccessfully(fakeRelease('1.0.0'))
      await installSuccessfully(fakeRelease('2.0.0'))

      await assertInstalled('2.0.0')
    })

    test('開いているセッションを止めずに更新し、古い実行ファイルを後に残さない', async () => {
      await installSuccessfully(realRelease())
      const document = path.join(sandbox, 'a.md')
      writeFileSync(document, '# 文書A\n')
      const opened = await run(installed(), ['--no-open', document])
      assert.equal(opened.code, 0, opened.stderr)
      const [session] = findSessions()
      assert.ok(session)

      await installSuccessfully(fakeRelease('2.0.0'))

      assert.equal(await installedVersion(), 'tmv 2.0.0')
      const response = await fetch(opened.stdout.trim().replace('/view/', '/doc/'))
      assert.equal(await response.text(), '# 文書A\n')

      process.kill(session, 'SIGKILL')
      while (isRunning(session)) await new Promise((resolve) => setTimeout(resolve, 20))
      await installSuccessfully(fakeRelease('3.0.0'))
      await assertInstalled('3.0.0')
    })

    for (const [name, broken, ...messages] of failures) {
      test(`前の版を残して失敗する: ${name}`, async () => {
        await installSuccessfully(fakeRelease('1.0.0'))
        release = broken()

        const result = await runIn(installCommand())

        assert.notEqual(result.code, 0)
        assertIncludes(result.stderr, ...messages)
        assert.ok(!result.stdout.includes('導入しました'))
        await assertInstalled('1.0.0')
      })
    }

    test('PATHに含まれていれば、設定方法を案内しない', async () => {
      const { stdout } = await installSuccessfully(fakeRelease('1.0.0'), {
        PATH: `${environment().PATH}${path.delimiter}${installFolder()}`,
      })

      assert.ok(!stdout.includes('PATH'), stdout)
    })

    // 利用者の環境変数を書き換えるので、使い捨ての環境でだけ動かす。
    const canChangeUserPath = isWindows && Boolean(process.env.CI)
    test('案内したコマンドは、利用者のPATHの変数を展開せずに導入先を加える', { skip: !canChangeUserPath }, async () => {
      const { stdout } = await installSuccessfully(fakeRelease('1.0.0'))
      assertIncludes(stdout, `${installFolder()} がPATHに含まれていません。`)
      const guided = stdout.trimEnd().split('\n').at(-1)!.trim()
      const reg = (...args: string[]) => execFileSync('reg', args, { stdio: 'ignore' })
      const backup = path.join(sandbox, 'environment.reg')
      reg('export', 'HKCU\\Environment', backup)
      try {
        const existing = '%USERPROFILE%\\bin;C:\\plain'
        reg('add', 'HKCU\\Environment', '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', existing, '/f')
        const receivedChange = await listenForEnvironmentChange()

        const result = await runIn(
          `${guided}; $key = Get-Item HKCU:\\Environment; $key.GetValueKind('Path')
          $key.GetValue('Path', '', 'DoNotExpandEnvironmentNames'); $key.GetValue('Path')`,
        )

        assert.equal(result.code, 0, result.stderr)
        assert.deepEqual(result.stdout.trim().split(/\r?\n/), [
          'ExpandString',
          `${existing};${installFolder()}`,
          `${process.env.USERPROFILE}\\bin;C:\\plain;${installFolder()}`,
        ])
        assert.ok(await receivedChange(), '環境変数の変更が通知されない')
      } finally {
        reg('delete', 'HKCU\\Environment', '/v', 'Path', '/f')
        reg('import', backup)
      }
    })
  })
}

describe('install.sh', { skip: isWindows }, () => {
  const install = (overrides?: NodeJS.ProcessEnv) => sh(installCommand(), overrides)
  const findCommand = (name: string) =>
    process.env.PATH!.split(':').map((folder) => path.join(folder, name)).find(existsSync)

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    test(`ダウンロード中に中断しても、前の版を残し、作業用のファイルを残さない: ${signal}`, async () => {
      release = fakeRelease('1.0.0')
      await install()
      const next = fakeRelease('2.0.0')
      let started = () => {}
      const downloading = new Promise<void>((resolve) => (started = resolve))
      release = {
        ...next,
        [archiveName]: (response) => {
          response.writeHead(200, { 'Content-Length': 1000 })
          response.write('x', started)
        },
      }

      // 標準出力をパイプにして、外側のシェルが先に終わっても、後始末をするシェルの終わりまで待つ。
      const child = spawn('/bin/sh', ['-c', installCommand()], {
        env: environment(),
        stdio: ['ignore', 'pipe', 'ignore'],
        detached: true,
      })
      const closed = new Promise((resolve) => child.on('close', resolve))
      child.stdout.resume()
      await downloading
      assert.equal(readdirSync(installFolder()).length, 2)
      process.kill(-child.pid!, signal)
      await closed

      await assertInstalled('1.0.0')
    })
  }

  test('スクリプトの途中で通信が切れたら、何も実行しない', async () => {
    release = fakeRelease('1.0.0')
    const script = read('install.sh').trimEnd()
    const ends = [...script.matchAll(/\n/g)].map(({ index }) => index)

    await Promise.all(
      [...ends, script.length - 1].map((end) => {
        const child = spawn('/bin/sh', { env: environment(), stdio: ['pipe', 'ignore', 'ignore'] })
        child.stdin.on('error', () => {}).end(script.slice(0, end))
        return new Promise((resolve) => child.on('close', resolve))
      }),
    )

    assert.deepEqual(requests, [])
    assert.ok(!existsSync(path.join(sandbox, '.local')))
  })

  const occupied: [name: string, occupy: (elsewhere: string) => void][] = [
    ['フォルダー', () => mkdirSync(installed())],
    ['フォルダーへのシンボリックリンク', (elsewhere) => symlinkSync(elsewhere, installed())],
  ]
  for (const [name, occupy] of occupied) {
    test(`導入先の tmv が${name}なら、理由を示して何もしない`, async () => {
      release = fakeRelease('1.0.0')
      const elsewhere = path.join(sandbox, 'elsewhere')
      mkdirSync(elsewhere)
      mkdirSync(installFolder(), { recursive: true })
      occupy(elsewhere)

      const result = await install()

      assert.notEqual(result.code, 0)
      assertIncludes(result.stderr, `${installed()} がフォルダーなので、導入できません。`)
      assert.ok(!result.stdout.includes('導入しました'))
      assert.deepEqual(readdirSync(installFolder()), ['tmv'])
      assert.deepEqual([...readdirSync(installed()), ...readdirSync(elsewhere)], [])
    })
  }

  test('チェックサムを計算するコマンドがなければ、そう伝えて何もしない', async () => {
    release = fakeRelease('1.0.0')
    const commands = path.join(sandbox, 'commands')
    mkdirSync(commands)
    for (const folder of environment().PATH!.split(':')) {
      for (const name of readdirSync(folder)) {
        const link = path.join(commands, name)
        if (!/^sha256sum$|^shasum/.test(name) && !existsSync(link)) symlinkSync(path.join(folder, name), link)
      }
    }

    const result = await install({ PATH: commands })

    assert.notEqual(result.code, 0)
    assertIncludes(result.stderr, 'sha256sum か shasum が必要です。')
    assert.ok(!result.stderr.includes('チェックサムが一致しません'), result.stderr)
    assert.ok(!existsSync(installFolder()))
  })

  describe('環境の判定', () => {
    /** `uname` などの答えを差し替えて導入する。 */
    async function installOn(system: string, machine: string, others: Record<string, string[]> = {}): Promise<Result> {
      const commands = path.join(sandbox, 'commands')
      writeScript(path.join(commands, 'uname'), [`[ "$1" = -s ] && echo '${system}' || echo '${machine}'`])
      for (const [name, lines] of Object.entries(others)) writeScript(path.join(commands, name), lines)
      return install({ PATH: `${commands}:${environment().PATH}` })
    }

    const musl = { ldd: ['echo "musl libc (x86_64)" >&2', 'exit 1'] }
    const unsupported: [system: string, machine: string, others: Record<string, string[]>, message: string][] = [
      ['Darwin', 'x86_64', { sysctl: ['exit 1'] }, 'Intel Macには対応していません'],
      ['Linux', 'aarch64', {}, 'Linuxの aarch64 には対応していません'],
      ['Linux', 'x86_64', musl, 'muslを使うLinuxには対応していません'],
      ['FreeBSD', 'amd64', {}, 'FreeBSD には対応していません'],
      ['MINGW64_NT-10.0-26100', 'x86_64', {}, 'WindowsではPowerShellで install.ps1 を使ってください'],
    ]
    for (const [system, machine, others, message] of unsupported) {
      test(`対象外なら、理由を示して何もしない: ${message}`, async () => {
        const result = await installOn(system, machine, others)

        assert.notEqual(result.code, 0)
        assertIncludes(result.stderr, message)
        assert.deepEqual(requests, [])
        assert.ok(!existsSync(path.join(sandbox, '.local')))
      })
    }

    const supported: [name: string, Parameters<typeof installOn>, archive: string][] = [
      ['Apple Silicon', ['Darwin', 'arm64'], 'tmv-macos-arm64.tar.gz'],
      ['Rosettaで動くシェル', ['Darwin', 'x86_64', { sysctl: ['echo 1'] }], 'tmv-macos-arm64.tar.gz'],
      ['Linux', ['Linux', 'x86_64', { ldd: ['echo "ldd (GNU libc) 2.36"'] }], 'tmv-linux-x64.tar.gz'],
    ]
    for (const [name, environmentOf, archive] of supported) {
      test(`対応する環境のアーカイブを選ぶ: ${name}`, async () => {
        release = { SHA256SUMS: Buffer.from('') }

        await installOn(...environmentOf)

        assert.deepEqual(requests, ['SHA256SUMS', archive])
      })
    }
  })

  describe('PATHの案内', () => {
    const existingLine = 'export EXISTING=設定済み'
    /** 導入し、案内されたコマンドをそのまま実行する。 */
    async function followGuide(shell: string, env: NodeJS.ProcessEnv): Promise<void> {
      release = fakeRelease('1.0.0')
      const { stdout } = await install({ ...env, SHELL: shell })
      assertIncludes(stdout, `${installFolder()} がPATHに含まれていません。`)
      const guided = stdout.trimEnd().split('\n').at(-1)!.trim()
      const result = await run(shell, ['-c', guided], { env })
      assert.equal(result.code, 0, result.stderr)
    }

    /** シェル、端末を新しく開いたときと同じ種類で起動する引数、そのシェルが読む設定ファイル。 */
    const terminals: [name: string, openTerminal: string, profile: string, ZDOTDIR?: string][] = [
      ['sh', '-lc', '.profile'],
      ['zsh', '-ic', '.zshrc'],
      ['zsh', '-ic', '.zshrc', '.config/zsh "$HOME"'],
      ['fish', '-c', '.config/fish/config.fish'],
    ]
    if (process.platform === 'darwin') {
      // macOSのbashは、この順で最初に見つかったものだけを読む。
      for (const profile of ['.bash_profile', '.bash_login', '.profile']) terminals.push(['bash', '-lc', profile])
    } else {
      terminals.push(['bash', '-ic', '.bashrc'])
    }
    const states: [name: string, content?: string][] = [
      ['ない'],
      ['空', ''],
      ['改行で終わる', `${existingLine}\n`],
      ['改行で終わらない', existingLine],
    ]

    for (const [name, openTerminal, profile, ZDOTDIR] of terminals) {
      const shell = findCommand(name)
      for (const [state, content] of states) {
        const title = `${name}、${ZDOTDIR ? 'ZDOTDIR の ' : ''}${profile} が${state}`
        test(`案内したコマンドを実行すると、元の設定が残り、新しい端末で tmv が見つかる: ${title}`, { skip: !shell }, async () => {
          const env = environment(ZDOTDIR ? { ZDOTDIR: path.join(sandbox, ZDOTDIR) } : {})
          const file = path.join(env.ZDOTDIR ?? sandbox, profile)
          mkdirSync(path.dirname(file), { recursive: true })
          if (content !== undefined) writeFileSync(file, content)

          await followGuide(shell!, env)

          const opened = await run(shell!, [openTerminal, 'echo "$EXISTING"; command -v tmv'], { env })
          assert.equal(opened.stdout, `${content ? '設定済み' : ''}\n${installed()}\n`, opened.stderr)
        })
      }
    }

    test('案内したコマンドは、元の行を変えず、変数を展開せずに書く', async () => {
      const file = path.join(sandbox, '.profile')
      writeFileSync(file, existingLine)

      await followGuide('/bin/sh', environment())

      assert.equal(readFileSync(file, 'utf8'), `${existingLine}\nexport PATH="$HOME/.local/bin:$PATH"\n`)
    })
  })

  test('install.ps1 は、Windows以外では install.sh を案内する', { skip: !findCommand('pwsh') }, async () => {
    const result = await run('pwsh', ['-NoProfile', '-Command', readmeCommand('irm ')], {
      env: { ...process.env, NO_COLOR: '1' },
    })

    assert.notEqual(result.code, 0)
    assertIncludes(result.stderr, 'install.sh を使ってください')
  })
})

describe('install.ps1', { skip: !isWindows }, () => {
  const run5 = powershell(isWindows ? windowsPowerShell('System32') : '')

  test('32ビットのPowerShellからも導入できる', async () => {
    release = fakeRelease('1.0.0')

    const result = await powershell(windowsPowerShell('SysWOW64'))(installCommand())

    assert.equal(result.code, 0, result.stderr)
    await assertInstalled('1.0.0')
  })

  test('スクリプトの途中で通信が切れたら、何も実行しない', async () => {
    release = fakeRelease('1.0.0')

    const result = await run5(
      `$script = (${installCommand().replace(' | iex', '')}).TrimEnd(); $cuts = 0
      for ($end = $script.IndexOf("\`n"); $end -gt 0; $end = $script.IndexOf("\`n", $end + 1)) {
        try { iex $script.Substring(0, $end) } catch {}
        $cuts++
      }
      try { iex $script.Substring(0, $script.Length - 1) } catch {}
      $cuts`,
    )

    assert.ok(Number(result.stdout.trim()) > 50, result.stdout + result.stderr)
    assert.deepEqual(requests, [])
    assert.ok(!existsSync(installFolder()))
  })

  test('利用者のセッションに、変数や設定を残さない', async () => {
    release = fakeRelease('1.0.0')

    const { stdout } = await run5(
      `${installCommand()}; "$ErrorActionPreference $ProgressPreference $(Test-Path variable:folder)"`,
    )

    assert.equal(stdout.trim().split(/\r?\n/).at(-1), 'Continue Continue False')
  })

  test('対象外の環境なら、理由を示して何もしない', async () => {
    const result = await run5(installCommand(), { PROCESSOR_ARCHITECTURE: 'ARM64' })

    assert.notEqual(result.code, 0)
    assertIncludes(result.stderr, 'Windowsの ARM64 には対応していません')
    assert.deepEqual(requests, [])
    assert.ok(!existsSync(installFolder()))
  })
})
