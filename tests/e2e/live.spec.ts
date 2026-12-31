import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, expectHeading, expectToExit, nextFrame, openInput, test } from './test.ts'

const paragraphs = (name: string, count = 40) => Array.from({ length: count }, (_, i) => `${name}の段落 ${i}\n`).join('\n')
const mermaid = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\`\n`
const topOf = (locator: Locator) => locator.evaluate((element) => Math.round(element.getBoundingClientRect().top))

/** エディターの保存のしかた。 */
const saves: Record<string, (file: string, content: string) => void> = {
  直接書き込む: writeFileSync,
  一時ファイルで置き換える(file, content) {
    writeFileSync(`${file}.tmp`, content)
    renameSync(`${file}.tmp`, file)
  },
  '元のファイルをよけて、新しく作る'(file, content) {
    renameSync(file, `${file}~`)
    writeFileSync(file, content)
  },
}

/** 本文が入れ替わるたびに、その文字を残す。 */
async function recordContents(page: Page): Promise<() => Promise<string[]>> {
  await page.getByRole('article').evaluate((article) => {
    const contents: string[] = []
    new MutationObserver(() => contents.push(article.textContent.trim())).observe(article, { childList: true })
    Object.assign(window, { contents })
  })
  return () => page.evaluate(() => (window as unknown as { contents: string[] }).contents)
}

for (const [style, save] of Object.entries(saves)) {
  test(`保存するたびに、開いているページに表示する: ${style}`, { tag: '@all-os' }, async ({ page, workspace }) => {
    const file = workspace.write('a.md', '# 0回目\n')
    const session = await workspace.open(file)
    await page.goto(session.url)
    await expectHeading(page, '0回目')

    for (const name of ['1回目', '2回目', '3回目']) {
      save(file, `# ${name}\n`)
      await expectHeading(page, name)
    }

    // 利用者が頼んだ読み直しではないので、知らせない。知らせはしばらくすると消えるので、待たずに確かめる。
    expect(await page.getByRole('status').allTextContents()).toEqual(['', ''])
    await page.close()
    await expectToExit(session)
  })
}

test('標準入力の内容を、元のファイルが保存されたら切り替え、その後の保存も表示する', { tag: '@all-os' }, async ({ page, workspace }) => {
  const file = workspace.write('a.md', '# 保存済み\n')
  await page.goto((await openInput(workspace, ['-', '--stdin-filepath', file], { input: '# 下書き\n' })).url)
  await expectHeading(page, '下書き')

  for (const name of ['最初の保存', '次の保存']) {
    writeFileSync(file, `# ${name}\n`)
    await expectHeading(page, name)
  }
})

test('下書きと同じ文章を別の文字コードで保存しても、本文を入れ替えない', async ({ page, workspace }) => {
  const file = workspace.write('a.md', '')
  await page.goto((await openInput(workspace, ['-', '--stdin-filepath', file], { input: 'かな\n' })).url)
  await expect(page.getByText('かな')).toBeVisible()
  const contents = await recordContents(page)
  const fetched = page.waitForResponse('**/doc/**')

  writeFileSync(file, Buffer.from([0x82, 0xa9, 0x82, 0xc8, 0x0a]))

  await (await fetched).finished()
  await nextFrame(page)
  expect(await contents()).toEqual([])
  await expect(page.getByText('かな')).toBeVisible()
})

test('まだないフォルダーのファイルも、保存されたら表示する', { tag: '@all-os' }, async ({ page, workspace }) => {
  await page.goto((await openInput(workspace, ['--stdin-filepath=new/a.md'], { input: '# 下書き\n' })).url)
  await expectHeading(page, '下書き')

  for (const name of ['最初の保存', '次の保存']) {
    workspace.write('new/a.md', `# ${name}\n`)
    await expectHeading(page, name)
  }
})

test('続けて保存しても、書きかけや空の内容を見せず、最後の内容を表示する', async ({ page, workspace }) => {
  const document = (name: string) => `${name}の始まり\n\n${paragraphs('本文', 2_000)}\n${name}の終わり\n`
  const file = workspace.write('a.md', document('0回目'))
  await page.goto((await workspace.open(file)).url)
  await expect(page.getByText('0回目の終わり')).toBeAttached()
  const contents = await recordContents(page)

  for (let i = 1; i <= 20; i++) {
    const content = document(`${i}回目`)
    writeFileSync(file, '')
    await page.waitForTimeout((i % 4) * 70)
    writeFileSync(file, content.slice(0, content.length / 2))
    await page.waitForTimeout((i % 3) * 20)
    writeFileSync(file, content)
    await page.waitForTimeout((i % 5) * 70)
  }

  await expect(page.getByText('20回目の終わり')).toBeAttached()
  const names = (await contents()).map((text) => /^(\d+回目)の始まり\n[^]*\n\1の終わり$/.exec(text)?.[1])
  expect(names.at(-1)).toBe('20回目')
  expect(names).not.toContain(undefined)
})

test('文書を空にして保存すると、空の文書を表示する', async ({ page, workspace }) => {
  const file = workspace.write('a.md', '# 文書A\n')
  await page.goto((await workspace.open(file)).url)
  await expectHeading(page, '文書A')

  writeFileSync(file, '')

  await expect(page.getByRole('article')).toBeEmpty()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('何も変えずに保存しても、本文を入れ替えない', async ({ page, workspace }) => {
  const file = workspace.write('a.md', '# 文書A\n')
  await page.goto((await workspace.open(file)).url)
  await expectHeading(page, '文書A')
  const contents = await recordContents(page)

  for (const save of Object.values(saves)) {
    save(file, '# 文書A\n')
    await page.waitForTimeout(400)
  }
  expect(await contents()).toEqual([])

  writeFileSync(file, '# 文書B\n')
  await expectHeading(page, '文書B')
  expect(await contents()).toEqual(['文書B'])
})

test('上に段落が増えても読んでいた所を保ち、画像は読み込み直さない', { tag: '@all-os' }, async ({ page, workspace }) => {
  workspace.write('図.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"/>')
  const document = (above: string) => `# 文書A\n\n${above}\n![図](図.svg)\n\n${paragraphs('前')}\n## 読んでいる節\n\n${paragraphs('後')}`
  const file = workspace.write('a.md', document(''))
  await page.goto((await workspace.open(file)).url)
  await expect(page.getByAltText('図')).toHaveJSProperty('naturalWidth', 300)
  const heading = page.getByRole('heading', { name: '読んでいる節' })
  await heading.evaluate((element) => element.scrollIntoView())
  await nextFrame(page)
  const before = await topOf(heading)
  const requests: string[] = []
  page.on('request', (request) => requests.push(new URL(request.url()).pathname.split('/')[2]!))
  // 入れ替えた直後から元の大きさで見えていれば、次に描くまでの間も、ちらつかない。
  const heights = await page.evaluateHandle(() => {
    const heights: number[] = []
    new MutationObserver(() => heights.push(window.document.querySelector('img')!.height)).observe(
      window.document.querySelector('article')!,
      { childList: true },
    )
    return heights
  })

  writeFileSync(file, document(paragraphs('増えた')))
  await expect(page.getByText('増えたの段落 39')).toBeAttached()

  await expect.poll(() => topOf(heading)).toBe(before)
  expect(await heights.jsonValue()).toEqual([300])
  expect(requests).toEqual(['doc'])
})

test('図とコードのある長い文書でも、読んでいた所を保つ', async ({ page, workspace }) => {
  const nodes = Array.from({ length: 12 }, (_, i) => `n${i} --> n${i + 1}`).join('\n')
  const document = (title: string) =>
    `# ${title}\n\n${mermaid(`flowchart TB\n${nodes}`)}\n\`\`\`\nコード\n\`\`\`\n\n## 読んでいる節\n\n${paragraphs('後', 25)}`
  const file = workspace.write('a.md', document('一'))
  await page.goto((await workspace.open(file)).url)
  await expect(page.locator('.diagram svg')).toBeVisible()
  const heading = page.getByRole('heading', { name: '読んでいる節' })
  await heading.evaluate((element) => element.scrollIntoView())
  await nextFrame(page)
  const before = await topOf(heading)

  writeFileSync(file, document('二'))
  await expectHeading(page, '二')
  await nextFrame(page)

  expect(await topOf(heading)).toBe(before)
})

test('変わっていない図は描き直さず、変わった図は、描けるまで前の図を見せる', async ({ page, workspace }) => {
  const document = (title: string, second: string) => `# ${title}\n\n${mermaid('flowchart LR\nA[甲] --> B[乙]')}\n${mermaid(second)}`
  const file = workspace.write('a.md', document('一', 'pie\n"丙" : 1'))
  await page.goto((await workspace.open(file)).url)
  const figures = page.locator('.diagram')
  const drawn = () => expect(page.locator('.diagram[aria-busy]')).toHaveCount(0)
  await expect(figures).toHaveCount(2)
  await drawn()
  const first = await figures.nth(0).locator('svg').elementHandle()
  await page.evaluate(() => {
    const seen = { code: false }
    new MutationObserver(() => (seen.code ||= Boolean(window.document.querySelector('.diagram pre')))).observe(window.document.body, {
      childList: true,
      subtree: true,
    })
    Object.assign(window, { seen })
  })
  const sawCode = () => page.evaluate(() => (window as unknown as { seen: { code: boolean } }).seen.code)

  writeFileSync(file, document('二', 'pie\n"丁" : 1'))
  await expectHeading(page, '二')
  await expect(figures.nth(1)).toContainText('丁')
  expect(await figures.nth(0).locator('svg').evaluate((svg, before) => svg === before, first)).toBe(true)
  expect(await sawCode()).toBe(false)

  writeFileSync(file, document('三', 'pie\n"丁" : 間違い'))
  await expectHeading(page, '三')
  await expect(figures.nth(1).locator('figcaption')).toContainText('図を描画できません')
  await expect(figures.nth(1)).toContainText('間違い')
  await expect(figures.nth(1).locator('svg')).toHaveCount(0)
})

test('ファイルがなくなっても表示を残して知らせ、戻れば表示を更新する', { tag: '@all-os' }, async ({ page, workspace }) => {
  const file = workspace.write('docs/a.md', '# 文書A\n')
  await page.goto((await workspace.open(file)).url)
  await expectHeading(page, '文書A')

  rmSync(path.dirname(file), { recursive: true })
  await expect(page.getByRole('alert')).toContainText('ファイルが見つかりません')
  await expectHeading(page, '文書A')

  mkdirSync(path.dirname(file))
  writeFileSync(file, '# 戻した文書\n')
  await expectHeading(page, '戻した文書')
  await expect(page.getByRole('alert')).toHaveCount(0)

  writeFileSync(file, '# 次の保存\n')
  await expectHeading(page, '次の保存')
})

test('ファイルがなくなった直後に読み直しても、取り直しを繰り返さない', async ({ page, workspace }) => {
  const file = workspace.write('a.md', '# 文書A\n')
  // OSが変更を知らせない場所と同じように、つないだときの版だけを届ける。
  await page.routeWebSocket('**/presence/**', (socket) => {
    socket.connectToServer().onMessage((version) => {
      if (!announced) socket.send(version)
      announced = true
    })
  })
  let announced = false
  await page.goto((await workspace.open(file)).url)
  await expectHeading(page, '文書A')
  await expect.poll(() => announced).toBe(true)
  let requests = 0
  page.on('request', () => requests++)

  rmSync(file)
  await page.getByRole('button', { name: 'ファイルを読み直す' }).click()

  await expect(page.getByRole('alert')).toContainText('ファイルが見つかりません')
  await page.waitForTimeout(300)
  // 頼まれた1回と、知らせてきた版を取りに行く1回。
  expect(requests).toBeLessThanOrEqual(2)
})

test('リンクから開いた文書も、保存されたら表示する', async ({ page, workspace }) => {
  workspace.write('a.md', '[Bへ](sub/b.md)\n')
  workspace.write('sub/b.md', '# 文書B\n')
  await page.goto((await workspace.open('a.md')).url)
  await page.getByRole('link', { name: 'Bへ' }).click()
  await expectHeading(page, '文書B')

  workspace.write('sub/b.md', '# 書き直した文書B\n')

  await expectHeading(page, '書き直した文書B')
})

test('接続が切れている間の保存も、つながり直したら表示する', async ({ page, workspace }) => {
  const file = workspace.write('a.md', '# 文書A\n')
  let disconnect = async () => {}
  let isOnline = true
  await page.routeWebSocket('**/presence/**', async (socket) => {
    if (!isOnline) return socket.close()
    socket.connectToServer()
    disconnect = () => socket.close()
  })
  await page.goto((await workspace.open(file)).url)
  await expectHeading(page, '文書A')

  isOnline = false
  await disconnect()
  writeFileSync(file, '# 切れている間の保存\n')
  await page.waitForTimeout(500)
  await expectHeading(page, '文書A')
  isOnline = true

  await expectHeading(page, '切れている間の保存')
})
