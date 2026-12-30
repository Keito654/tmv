import { expect, expectHeading, openInput, reload, test } from './test.ts'

const latin1Bytes = (content: string) => Buffer.from(content, 'latin1')

test('Shift_JISの文書と、そこからリンクしたShift_JISの文書を表示する', async ({ page, workspace }) => {
  const file = workspace.write(
    'a.md',
    latin1Bytes(
      '# \x95\x5C\x82\xCC\x94\x5C\x97\xCD\n\n' +
        '\x97\x5C\x8E\x5A\x87\x40\x82\xCD\x87\x8A\xEE\xE0\xED\x95\x82\xCC\x8F\x5C\x95\xAA\x82\xC8\xC3\xBD\xC4\x81\x42' +
        '[\x83\x5C\x81\x5B\x83\x67](b.md)\n',
    ),
  )
  workspace.write(
    'b.md',
    latin1Bytes('# \x95\xCA\x82\xCC\x95\xB6\x8F\x91\n\n\x90\x5C\x82\xB5\x8D\x9E\x82\xDD\x82\xCC\x8D\x5C\x90\xAC\n'),
  )
  await page.goto((await workspace.open(file)).url)

  await expectHeading(page, '表の能力')
  await expect(page.getByText('予算①は㈱髙﨑の十分なﾃｽﾄ。ソート', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'ソート', exact: true }).click()
  await expectHeading(page, '別の文書')
  await expect(page.getByText('申し込みの構成', { exact: true })).toBeVisible()
})

test('UTF-8の下書きを開いた後、Shift_JISで保存されたファイルを表示する', { tag: '@all-os' }, async ({ page, workspace }) => {
  const file = workspace.write('a.md', latin1Bytes('# \x95\xDB\x91\xB6\x8D\xCF\x82\xDD\n'))
  const session = await openInput(workspace, ['-', `--stdin-filepath=${file}`], { input: '# 下書き\n' })
  await page.goto(session.url)
  await expectHeading(page, '下書き')

  workspace.write('a.md', latin1Bytes('# \x95\xDB\x91\xB6\x82\xB5\x82\xBD\x95\x5C\n'))
  await reload(page)
  await expectHeading(page, '保存した表')
  await page.reload()
  await expectHeading(page, '保存した表')
})

test('標準入力のShift_JISを表示する', { tag: '@all-os' }, async ({ page, workspace }) => {
  const input = latin1Bytes('# \x95\x57\x8F\x80\x93\xFC\x97\xCD\x82\xCC\x95\x5C\n')
  await page.goto((await openInput(workspace, ['-'], { input })).url)

  await expectHeading(page, '標準入力の表')
})
