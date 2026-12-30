import { spawn } from '@lydell/node-pty'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import type { APIRequestContext, Page } from '@playwright/test'
import { isWindows, run, type RunOptions, tmvPath } from './processes.ts'
import { expect, test, type Session, type Workspace } from './test.ts'

/** ブラウザーを開かずに、標準入力の内容を表示するセッションを始める。 */
async function openInput(workspace: Workspace, args: string[], options: RunOptions): Promise<Session> {
  const result = await workspace.tmv(['--no-open', ...args], options)
  expect(result).toMatchObject({ code: 0, stderr: '' })
  return workspace.session(result.stdout.trim())
}

async function readDocument(request: APIRequestContext, { url }: Session): Promise<string> {
  const response = await request.get(url.replace('/view/', '/doc/'))
  expect(response.status()).toBe(200)
  return response.text()
}

const expectHeading = (page: Page, name: string) => expect(page.getByRole('heading', { name, exact: true })).toBeVisible()

async function reload(page: Page) {
  await page.getByRole('button', { name: 'ファイルを読み直す' }).click()
  await expect(page.getByText('読み直しました')).toBeVisible()
}

test('元のファイルが保存されるまでは標準入力の内容を、保存された後はファイルを表示する', { tag: '@all-os' }, async ({ page, workspace }) => {
  const file = workspace.write('docs/a.md', '# 保存済み\n')
  const session = await openInput(workspace, ['-', '--stdin-filepath', file], { input: '# 下書き\n' })
  await page.goto(session.url)
  await expect(page).toHaveTitle('a.md')
  await expectHeading(page, '下書き')

  await reload(page)
  await expectHeading(page, '下書き')
  await page.reload()
  await expectHeading(page, '下書き')

  workspace.write('docs/a.md', '# 保存した内容\n')
  await reload(page)
  await expectHeading(page, '保存した内容')
  await page.reload()
  await expectHeading(page, '保存した内容')
})

test('元のファイルとそのフォルダーは、まだなくてもよい', async ({ page, workspace }) => {
  const session = await openInput(workspace, ['--stdin-filepath=new/a.md'], { input: '# 下書き\n' })
  await page.goto(session.url)
  await expectHeading(page, '下書き')

  workspace.write('new/a.md', '# 保存した内容\n')
  await reload(page)
  await expectHeading(page, '保存した内容')
})

test('相対パスは、元のファイルの場所を基準にし、なければ作業フォルダーを基準にする', async ({ page, workspace }) => {
  const image = (width: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="9"/>`
  workspace.write('docs/dot.svg', image(7))
  workspace.write('work/dot.svg', image(8))
  const options = { cwd: path.join(workspace.folder, 'work'), input: '![点](dot.svg)\n' }

  await page.goto((await openInput(workspace, ['--stdin-filepath', '../docs/a.md'], options)).url)
  await expect(page.getByAltText('点')).toHaveJSProperty('naturalWidth', 7)

  await page.goto((await openInput(workspace, ['-'], options)).url)
  await expect(page).toHaveTitle('標準入力')
  await expect(page.getByAltText('点')).toHaveJSProperty('naturalWidth', 8)
})

for (const [name, input] of [['空の内容', ''], ['パイプに一度に入らない長さの内容', '長い文書。'.repeat(100_000)]] as const) {
  test(`標準入力の内容を欠けずに渡す: ${name}`, async ({ request, workspace }) => {
    const session = await openInput(workspace, [], { input })

    expect(await readDocument(request, session)).toBe(input)
  })
}

test('標準入力につないだファイルを読む', async ({ request, workspace }) => {
  test.skip(isWindows, 'シェルの書き方が違うだけなので、LinuxとmacOSで確かめる')
  workspace.write('a.md', '# 文書A\n')

  const result = await run('sh', ['-c', '"$0" --no-open < a.md', tmvPath], { cwd: workspace.folder })

  expect(result).toMatchObject({ code: 0, stderr: '' })
  expect(await readDocument(request, workspace.session(result.stdout.trim()))).toBe('# 文書A\n')
})

test('ファイルを指定すると、閉じない標準入力がつながっていても、待たずにファイルを開く', async ({ request, workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  workspace.write('-', '# 名前が「-」の文書\n')

  const named = await openInput(workspace, ['a.md'], { input: null })
  const hyphen = await openInput(workspace, ['--', '-'], { input: null })

  expect(await readDocument(request, named)).toBe('# 文書A\n')
  expect(await readDocument(request, hyphen)).toBe('# 名前が「-」の文書\n')
})

test('引数の誤りは、標準入力を待たずに伝える', async ({ workspace }) => {
  workspace.write('b.md', '')
  mkdirSync(path.join(workspace.folder, 'docs'))

  const both = await workspace.tmv(['-', 'b.md'], { input: null })
  const folder = await workspace.tmv(['--stdin-filepath', 'docs'], { input: null })

  expect(both).toMatchObject({ code: 1, stdout: '' })
  expect(both.stderr).toContain('標準入力とファイルを同時に開くことはできません')
  expect(folder).toEqual({ code: 1, stdout: '', stderr: 'フォルダーは表示できません: docs\n' })
})

test('標準入力が閉じていれば、使い方を表示する', async ({ workspace }) => {
  test.skip(isWindows, 'シェルの書き方が違うだけなので、LinuxとmacOSで確かめる')
  // 閉じた番号は、.NETの診断用のソケットが埋めることも、空いたままになることもある。
  for (const DOTNET_EnableDiagnostics of ['1', '0']) {
    const env = { ...process.env, DOTNET_EnableDiagnostics }
    const result = await run('sh', ['-c', '"$0" <&-', tmvPath], { cwd: workspace.folder, env })
    expect(result).toMatchObject({ code: 0, stderr: '' })
    expect(result.stdout).toContain('使い方: tmv')
  }
})

test('端末では、「-」を指定したときだけ、入力の終わりまで読む', async ({ request, workspace }) => {
  test.skip(isWindows, '入力の終わりを表すキーが違うだけなので、LinuxとmacOSで確かめる')
  const runInTerminal = (args: string[], typed: string) =>
    new Promise<string>((resolve) => {
      let screen = ''
      const terminal = spawn(tmvPath, args, { cols: 500, cwd: workspace.folder })
      terminal.onData((data) => (screen += data))
      terminal.onExit(() => resolve(screen))
      terminal.write(typed)
    })

  expect(await runInTerminal([], '')).toContain('使い方: tmv')

  const screen = await runInTerminal(['--no-open', '-'], '# typed\r\x04')
  const session = workspace.session(/http:\/\/127\.0\.0\.1:\S+/.exec(screen)![0])
  expect(await readDocument(request, session)).toBe('# typed\n')
})
