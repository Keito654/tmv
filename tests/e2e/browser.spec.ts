import { chmodSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { isRunning, isWindows } from './processes.ts'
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

test('--no-open ではブラウザーを開かない', async ({ workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  const { env, openedUrls } = fakeOpener(workspace)

  const result = await workspace.tmv(['--no-open', 'a.md'], { env })

  expect(result).toMatchObject({ code: 0, stderr: '' })
  expect(openedUrls).toThrow('ENOENT')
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
