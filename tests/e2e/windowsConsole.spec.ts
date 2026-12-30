import { spawn } from '@lydell/node-pty'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { isWindows, tmvPath } from './processes.ts'
import { expect, test, type Workspace } from './test.ts'

test.skip(!isWindows, 'コンソールのコードページはWindowsだけにある')

/** 新しいコンソールで cmd のコマンドを実行し、画面に出た文字を返す。 */
function runInConsole(workspace: Workspace, command: string): Promise<string> {
  const script = workspace.write('run.cmd', `@echo off\r\n${command.replaceAll('tmv ', `"${tmvPath}" `)}\r\n`)
  return new Promise((resolve) => {
    let screen = ''
    const terminal = spawn('cmd.exe', ['/d', '/c', script], { cols: 200, cwd: workspace.folder })
    terminal.onData((data) => (screen += data))
    terminal.onExit(() => resolve(screen))
  })
}

for (const codePage of [932, 437, 65001]) {
  test(`コンソールに日本語を表示し、コードページを変えない: ${codePage}`, { tag: '@all-os' }, async ({ workspace }) => {
    const screen = await runInConsole(
      workspace,
      `chcp ${codePage} > nul\r\ntmv --help\r\ntmv missing.md\r\nchcp`,
    )

    expect(screen).toContain('Markdownファイルを既定のブラウザーで開きます。')
    expect(screen).toContain('ファイルが見つかりません: missing.md')
    expect(screen).toMatch(new RegExp(`: ${codePage}\\b`))
  })
}

for (const [codePage, encoding] of [[932, 'shift_jis'], [65001, 'utf-8']] as const) {
  test(`リダイレクトした日本語は、コンソールのコードページに合わせる: ${codePage}`, { tag: '@all-os' }, async ({ workspace }) => {
    await runInConsole(workspace, `chcp ${codePage} > nul\r\ntmv --help > out.txt\r\ntmv missing.md 2> err.txt`)

    const read = (name: string) =>
      new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(readFileSync(path.join(workspace.folder, name)))
    expect(read('out.txt')).toMatch(/^使い方: tmv/)
    expect(read('err.txt')).toMatch(/^ファイルが見つかりません: missing\.md/)
  })
}

test('標準入力がパイプなら、リダイレクトしたエラーは、コードページによらずUTF-8で書く', { tag: '@all-os' }, async ({ workspace }) => {
  await runInConsole(
    workspace,
    'chcp 932 > nul\r\necho a | tmv missing.md 2> missing.txt\r\necho a | tmv --unknown 2> unknown.txt',
  )

  const read = (name: string) =>
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path.join(workspace.folder, name)))
  expect(read('missing.txt')).toMatch(/^ファイルが見つかりません: missing\.md/)
  expect(read('unknown.txt')).toMatch(/^不明なオプションです: --unknown/)
})
