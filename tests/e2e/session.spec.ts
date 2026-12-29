import { isRunning, isWindows } from './processes.ts'
import { expect, expectToExit, pastLeaveGrace, test } from './test.ts'

test('文書を表示し、ページを閉じるとプロセスが終わる', { tag: '@all-os' }, async ({ page, workspace }) => {
  workspace.write('日本語 100%.md', '# 見出し\n\n本文の **強調**\n')
  const session = await workspace.open('日本語 100%.md')

  await page.goto(session.url)
  await expect(page.getByRole('heading', { name: '見出し', level: 1 })).toBeVisible()
  await expect(page.locator('strong')).toHaveText('強調')
  await expect(page).toHaveTitle('日本語 100%.md')
  expect(isRunning(session.pid)).toBe(true)

  await page.close()
  await expectToExit(session)
})

test.describe('ページを離れてすぐ戻る操作では終わらない', () => {
  test.beforeEach(({ workspace }) => {
    workspace.write('a.md', '# 文書A\n\n[Bへ](sub/b.md)\n')
    workspace.write('sub/b.md', '# 文書B\n')
  })

  test('再読み込み', async ({ page, workspace }) => {
    const session = await workspace.open('a.md')
    await page.goto(session.url)
    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()

    await page.reload()
    await page.waitForTimeout(pastLeaveGrace)

    expect(isRunning(session.pid)).toBe(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
  })

  test('相対リンクで移り、「戻る」で戻る', async ({ page, workspace }) => {
    const session = await workspace.open('a.md')
    await page.goto(session.url)
    await page.getByRole('link', { name: 'Bへ' }).click()
    await expect(page.getByRole('heading', { name: '文書B' })).toBeVisible()
    await page.waitForTimeout(pastLeaveGrace)
    expect(isRunning(session.pid)).toBe(true)

    await page.goBack()
    await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
    await page.waitForTimeout(pastLeaveGrace)
    expect(isRunning(session.pid)).toBe(true)

    await page.close()
    await expectToExit(session)
  })
})

test('あるセッションを閉じても、別のセッションは続く', async ({ context, page, workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  workspace.write('b.md', '# 文書B\n')
  const a = await workspace.open('a.md')
  const b = await workspace.open('b.md')
  expect(new URL(a.url).port).not.toBe(new URL(b.url).port)

  const pageB = await context.newPage()
  await Promise.all([page.goto(a.url), pageB.goto(b.url)])
  await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()
  await expect(pageB.getByRole('heading', { name: '文書B' })).toBeVisible()

  await page.close()
  await expectToExit(a)
  expect(isRunning(b.pid)).toBe(true)
  await pageB.reload()
  await expect(pageB.getByRole('heading', { name: '文書B' })).toBeVisible()

  await pageB.close()
  await expectToExit(b)
})

test('リンク先の文書がなければ、日本語で知らせる', async ({ page, workspace }) => {
  workspace.write('a.md', '[ない](ない.md)\n')
  const session = await workspace.open('a.md')
  await page.goto(session.url)
  await page.getByRole('link', { name: 'ない' }).click()

  await expect(page.getByRole('alert')).toContainText('ファイルが見つかりません')
  await expect(page.getByRole('alert')).toContainText('ない.md')
})

test('SIGTERMを受けると、ページが開いていても終わる', async ({ page, workspace }) => {
  test.skip(isWindows, 'WindowsにはSIGTERMがない')
  workspace.write('a.md', '# 文書A\n')
  const session = await workspace.open('a.md')
  await page.goto(session.url)
  await expect(page.getByRole('heading', { name: '文書A' })).toBeVisible()

  process.kill(session.pid, 'SIGTERM')

  await expect.poll(() => isRunning(session.pid), { timeout: 3_000 }).toBe(false)
})
