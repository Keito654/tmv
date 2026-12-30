import { chmodSync, symlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { findTmv, isWindows, run, tmvPath } from './processes.ts'
import { expect, test } from './test.ts'

for (const args of [[], ['--help']]) {
  test(`使い方を表示する: tmv ${args.join(' ')}`, async ({ workspace }) => {
    const result = await workspace.tmv(args)

    expect(result).toMatchObject({ code: 0, stderr: '' })
    expect(result.stdout).toContain('使い方: tmv')
    for (const option of ['--port', '--stdin-filepath', '--no-open', '--help', '--version']) expect(result.stdout).toContain(option)
  })
}

test('バージョンを表示する', async ({ workspace }) => {
  const result = await workspace.tmv(['--version'])

  expect(result).toMatchObject({ code: 0, stderr: '' })
  expect(result.stdout).toMatch(/^tmv \d+\.\d+\.\d+\n$/)
})

const failures: [name: string, args: string[], message: string][] = [
  ['ファイルがない', ['ない.md'], 'ファイルが見つかりません: ない.md'],
  ['フォルダー', ['.'], 'フォルダーは表示できません: .'],
  ['複数のファイル', ['a.md', 'b.md'], '複数のファイルを一度に開くことはできません'],
  ['オプションだけ', ['--no-open'], '表示するファイルを指定してください'],
  ['空の名前', [''], 'ファイルの名前が空です'],
  ['空白だけの名前', [' '], 'ファイルの名前が空です'],
  ['不明なオプション', ['--watch', 'a.md'], '不明なオプションです: --watch'],
  ['数値でないポート', ['--port', 'abc', 'a.md'], '--port には1から65535までの番号'],
  ['範囲外のポート', ['--port=65536', 'a.md'], '--port には1から65535までの番号'],
  ['値のないポート', ['a.md', '--port'], '--port には1から65535までの番号'],
  ['標準入力とファイル', ['-', 'b.md'], '標準入力とファイルを同時に開くことはできません'],
  ['元のファイルとファイル', ['--stdin-filepath', 'a.md', 'b.md'], '標準入力とファイルを同時に開くことはできません'],
  ['値のない元のファイル', ['-', '--stdin-filepath'], '--stdin-filepath には元のファイルのパス'],
  ['空の元のファイル', ['--stdin-filepath='], '--stdin-filepath には元のファイルのパス'],
  ['空白だけの元のファイル', ['--stdin-filepath', ' '], '--stdin-filepath には元のファイルのパス'],
  ['元のファイルがフォルダー', ['--stdin-filepath', '.'], 'フォルダーは表示できません: .'],
]

for (const [name, args, message] of failures) {
  test(`エラーを標準エラー出力に表示し、1で終わる: ${name}`, async ({ workspace }) => {
    workspace.write('a.md', '')
    workspace.write('b.md', '')

    const result = await workspace.tmv(args)

    expect(result).toMatchObject({ code: 1, stdout: '' })
    expect(result.stderr).toContain(message)
  })
}

test('読めないファイルは、セッションを始めずにエラーにする', async ({ workspace }) => {
  test.skip(isWindows, 'WindowsのNode.jsでは、読む権限を外せない')
  symlinkSync('ない.md', path.join(workspace.folder, 'dangling.md'))
  chmodSync(workspace.write('secret.md', '# 秘密\n'), 0o000)

  const dangling = await workspace.tmv(['--no-open', 'dangling.md'])
  const secret = await workspace.tmv(['--no-open', 'secret.md'])
  const secretDraft = await workspace.tmv(['--no-open', '--stdin-filepath', 'secret.md'], { input: '# 下書き\n' })

  expect(dangling).toEqual({ code: 1, stdout: '', stderr: 'ファイルが見つかりません: dangling.md\n' })
  expect(secret).toEqual({ code: 1, stdout: '', stderr: 'ファイルを読む権限がありません: secret.md\n' })
  expect(secretDraft).toEqual(secret)
  expect(findTmv(workspace.folder)).toEqual([])
})

test('消えたフォルダーの中でも、相対パスはエラーにし、絶対パスは開く', async ({ workspace }) => {
  test.skip(isWindows, 'Windowsでは、作業フォルダーを消せない')
  const file = workspace.write('a.md', '')
  const inRemovedFolder = (...args: string[]) =>
    run('sh', ['-c', 'mkdir gone && cd gone && rmdir ../gone && exec "$0" "$@"', tmvPath, ...args], { cwd: workspace.folder })

  const relative = await inRemovedFolder('a.md')
  expect(relative).toMatchObject({ code: 1, stdout: '' })
  expect(relative.stderr).toContain('ファイルが見つかりません: a.md')

  expect(await inRemovedFolder('--no-open', file)).toMatchObject({ code: 0, stderr: '' })
})

test('指定したポートで待ち受け、使用中ならエラーにする', async ({ workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  const blocker = createServer().listen(0, '127.0.0.1')
  await new Promise((resolve) => blocker.once('listening', resolve))
  const { port } = blocker.address() as AddressInfo

  const refused = await workspace.tmv(['--no-open', '--port', String(port), 'a.md'])
  expect(refused).toMatchObject({ code: 1, stdout: '' })
  expect(refused.stderr).toContain(`ポート ${port} は使用中です`)
  expect(findTmv(workspace.folder)).toEqual([])

  await new Promise((resolve) => blocker.close(resolve))
  const accepted = await workspace.tmv(['--no-open', `--port=${port}`, 'a.md'])
  expect(accepted).toMatchObject({ code: 0, stderr: '' })
  expect(new URL(accepted.stdout).port).toBe(String(port))
})

test('URLだけを1行で表示し、「-」で始まる名前も開ける', async ({ page, workspace }) => {
  workspace.write('-a.md', '# 文書A\n')

  const result = await workspace.tmv(['--no-open', '--', '-a.md'])

  expect(result).toMatchObject({ code: 0, stderr: '' })
  expect(result.stdout).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/view\/\S+\/-a\.md\n$/)
  await page.goto(result.stdout.trim())
  await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
})
