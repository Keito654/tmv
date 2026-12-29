import { isWindows, listWindowsProcesses } from './processes.ts'
import { expect, test } from './test.ts'

test.skip(!isWindows || !process.env.CI, '本物の既定のブラウザーを開くので、WindowsのCIだけで確かめる')

test('既定のブラウザーを、トークンを含まないURLで開く', { tag: '@all-os' }, async ({ workspace }) => {
  workspace.write('a.md', '# 文書A\n')

  const result = await workspace.tmv(['a.md'])

  expect(result).toMatchObject({ code: 0, stderr: '' })
  const url = new URL(result.stdout)
  const token = url.pathname.split('/')[1]!
  const browsers = () =>
    listWindowsProcesses("Name <> 'powershell.exe'").filter((p) => p.commandLine.includes(`//127.0.0.1:${url.port}/`))
  await expect.poll(browsers, { timeout: 20_000 }).not.toEqual([])

  const opened = browsers()
  for (const { pid } of opened) process.kill(pid)
  for (const { commandLine } of opened) expect(commandLine).not.toContain(token)
})
