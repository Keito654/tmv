import { chmodSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { findTmv, isRunning, isWindows, run, tmvPath } from './processes.ts'
import { expect, test, type Workspace } from './test.ts'

test.skip(isWindows, 'Windowsではシェルが既定のブラウザーを選ぶので、PATHで差し替えられない')

const opener = process.platform === 'darwin' ? 'open' : 'xdg-open'

/** 既定のブラウザーを開くコマンドを、渡された引数を書き残すだけのものに差し替える。 */
function fakeOpener(workspace: Workspace, exitCode = 0) {
  const script = workspace.write(`bin/${opener}`, `#!/bin/sh\nprintf '%s\\n' "$@" > "$TMV_OPENED"\nexit ${exitCode}\n`)
  chmodSync(script, 0o755)
  const opened = path.join(workspace.folder, 'opened.txt')
  return {
    env: { ...process.env, PATH: `${path.dirname(script)}:${process.env.PATH}`, TMV_OPENED: opened },
    openedUrls: () => readFileSync(opened, 'utf8').trim().split('\n'),
  }
}

test('既定のブラウザーを、トークンを含まない1回限りのURLで開く', async ({ page, workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  const { env, openedUrls } = fakeOpener(workspace)

  const result = await workspace.tmv(['a.md'], { env })

  expect(result).toMatchObject({ code: 0, stderr: '' })
  const url = new URL(result.stdout)
  const token = url.pathname.split('/')[1]!
  const [launchUrl, ...rest] = openedUrls()
  expect(rest).toEqual([])
  expect(launchUrl).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${url.port}/[^/]+$`))
  expect(launchUrl).not.toContain(token)

  await page.goto(launchUrl!)
  await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
  expect(page.url()).toBe(url.href)
  expect((await page.request.get(launchUrl!)).status()).toBe(404)
})

test('引数がなくても、標準入力にパイプがつながっていれば、その内容を開く', async ({ page, workspace }) => {
  const { env, openedUrls } = fakeOpener(workspace)

  const result = await workspace.tmv([], { env, input: '# 下書き\n' })

  expect(result).toMatchObject({ code: 0, stderr: '' })
  await page.goto(openedUrls()[0]!)
  await expect(page.getByRole('heading', { name: '下書き' })).toBeVisible()
})

test('--no-open ではブラウザーを開かない', async ({ workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  const { env, openedUrls } = fakeOpener(workspace)

  const result = await workspace.tmv(['--no-open', 'a.md'], { env })

  expect(result).toMatchObject({ code: 0, stderr: '' })
  expect(openedUrls).toThrow('ENOENT')
})

/** 出力先を差し替えて実行する。パイプは最後のコマンドの終了コードを返すので、tmvの終了コードは書き残す。 */
async function tmvWith(redirection: string, workspace: Workspace, args: string[], env = process.env) {
  const script = `{ "$0" "$@"; echo $? > code.txt; } ${redirection}`
  const { stderr } = await run('sh', ['-c', script, tmvPath, ...args], { cwd: workspace.folder, env })
  return { code: Number(readFileSync(path.join(workspace.folder, 'code.txt'), 'utf8')), stderr }
}

const unwritableOutputs = [
  '>&-',
  '>&- 2>&-',
  '<&- >&- 2>&-',
  '| :',
  ...(process.platform === 'linux' ? ['>/dev/full', '>/dev/full 2>/dev/full'] : []),
]

for (const redirection of unwritableOutputs) {
  test(`URLを表示できなくても、ブラウザーを開く: ${redirection}`, async ({ page, workspace }) => {
    workspace.write('a.md', '# 文書A\n')
    const { env, openedUrls } = fakeOpener(workspace)

    // 閉じた番号は、.NETの診断用のソケットが埋めることも、空いたままになることもある。
    for (const DOTNET_EnableDiagnostics of ['1', '0']) {
      const result = await tmvWith(redirection, workspace, ['a.md'], { ...env, DOTNET_EnableDiagnostics })
      expect(result).toEqual({ code: 0, stderr: '' })
    }

    await page.goto(openedUrls()[0]!)
    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
  })

  test(`URLを表示できず、ブラウザーも開かなければ、セッションを残さない: ${redirection}`, async ({ workspace }) => {
    workspace.write('a.md', '# 文書A\n')

    const notOpened = await tmvWith(redirection, workspace, ['--no-open', 'a.md'])
    const failedToOpen = await tmvWith(redirection, workspace, ['a.md'], fakeOpener(workspace, 1).env)

    const stderr = redirection.includes('2>') ? '' : 'URLを表示できないので、セッションを終了しました。\n'
    expect(notOpened).toEqual({ code: 1, stderr })
    expect(failedToOpen).toEqual({ code: 1, stderr })
    expect(findTmv(workspace.folder)).toEqual([])
  })
}

test('エラーを表示できなくても、1で終わる', async ({ workspace }) => {
  for (const redirection of ['2>&-', '>&- 2>&-']) {
    expect(await tmvWith(redirection, workspace, ['ない.md'])).toEqual({ code: 1, stderr: '' })
  }
})

const openFailures: [name: string, env: (workspace: Workspace) => NodeJS.ProcessEnv][] = [
  ['コマンドがない', (workspace) => ({ ...process.env, PATH: workspace.folder })],
  ['コマンドが失敗した', (workspace) => fakeOpener(workspace, 1).env],
]

for (const [name, env] of openFailures) {
  test(`ブラウザーを開けなければ案内し、セッションは残す: ${name}`, async ({ page, workspace }) => {
    workspace.write('a.md', '# 文書A\n')

    const result = await workspace.tmv(['a.md'], { env: env(workspace) })

    expect(result.code).toBe(0)
    expect(result.stderr).toContain('ブラウザーを開けませんでした')
    const session = workspace.session(result.stdout.trim())
    expect(isRunning(session.pid)).toBe(true)
    await page.goto(session.url)
    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
  })
}
