import { spawn } from '@lydell/node-pty'
import { renameSync } from 'node:fs'
import path from 'node:path'
import { findTmv, isRunning, isWindows, run, tmvPath } from './processes.ts'
import { expect, expectToExit, test } from './test.ts'

test('標準出力を取り込む呼び出しが、セッションの終わりを待たずに戻る', { tag: '@all-os' }, async ({ workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  const started = performance.now()

  const result = isWindows
    ? await run('powershell', ['-NoProfile', '-Command', `$url = & '${tmvPath}' --no-open a.md; "[$url]"`], { cwd: workspace.folder })
    : await run('sh', ['-c', 'url=$("$0" --no-open a.md); echo "[$url]"', tmvPath], { cwd: workspace.folder })

  expect(performance.now() - started).toBeLessThan(5_000)
  const url = /^\[(http:.*)\]\s*$/.exec(result.stdout)?.[1]
  expect(isRunning(workspace.session(url!).pid)).toBe(true)
})

test('端末を閉じても、セッションは続く', { tag: '@all-os' }, async ({ page, workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  const [shell, args] = isWindows ? ['cmd.exe', ['/d', '/q']] : ['/bin/sh', ['-i']]
  const terminal = spawn(shell as string, args as string[], { cols: 500, cwd: workspace.folder })
  let screen = ''
  terminal.onData((data) => (screen += data))
  const exited = new Promise((resolve) => terminal.onExit(resolve))

  terminal.write(`"${tmvPath}" --no-open a.md\r`)
  await expect.poll(() => screen, { timeout: 10_000 }).toMatch(/http:\/\/127\.0\.0\.1:\S+a\.md/)
  const session = workspace.session(/http:\/\/127\.0\.0\.1:\S+a\.md/.exec(screen)![0])

  terminal.kill()
  await exited
  await page.waitForTimeout(1_000)

  expect(isRunning(session.pid)).toBe(true)
  await page.goto(session.url)
  await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
  await page.close()
  await expectToExit(session)
})

test('文書のフォルダーを掴まない', { tag: '@all-os' }, async ({ workspace }) => {
  workspace.write('docs/a.md', '# 文書A\n')
  const folder = path.join(workspace.folder, 'docs')
  const result = await workspace.tmv(['--no-open', 'a.md'], { cwd: folder })
  expect(result.code).toBe(0)

  renameSync(folder, path.join(workspace.folder, 'renamed'))
})

test('起動の結果を受け取る親がいなければ、プロセスを残さない', async ({ workspace }) => {
  test.skip(isWindows, 'シェルの書き方が違うだけなので、LinuxとmacOSで確かめる')
  const file = workspace.write('a.md', '# 文書A\n')

  await run('sh', ['-c', '"$0" __session "$1" 0 | :', tmvPath, file])

  expect(findTmv(workspace.folder)).toEqual([])
})
