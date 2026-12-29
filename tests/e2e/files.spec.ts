import type { Page } from '@playwright/test'
import { expect, test, type Workspace } from './test.ts'

const fileUrl = (url: string, name: string) => new URL(name, url.replace('/view/', '/file/')).href

async function openFile(page: Page, workspace: Workspace, name: string) {
  workspace.write('a.md', '# 文書A\n')
  const session = await workspace.open('a.md')
  await page.goto(session.url)
  const file = await page.context().newPage()
  await file.goto(fileUrl(session.url, name))
  return file
}

test('ローカルのHTMLは、CSSと画像を表示し、スクリプトを実行しない', async ({ page, workspace }) => {
  workspace.write('style.css', 'p { color: rgb(1, 2, 3) }')
  workspace.write('dot.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="7"/>')
  workspace.write('evil.js', 'document.title = "実行された"')
  workspace.write(
    'page.html',
    `<!doctype html><meta charset="utf-8"><title>元のまま</title><link rel="stylesheet" href="style.css">
     <p>本文</p><img src="dot.svg"><script>document.title = "実行された"</script><script src="evil.js"></script>`,
  )

  const file = await openFile(page, workspace, 'page.html')

  await expect(file.locator('p')).toHaveCSS('color', 'rgb(1, 2, 3)')
  await expect(file.locator('img')).toHaveJSProperty('naturalWidth', 7)
  await expect(file).toHaveTitle('元のまま')
})

test('ローカルのHTMLは、外部の画像を読み込まない', async ({ page, workspace }) => {
  const requests: string[] = []
  await page.context().route('https://tmv.example/**', (route) => {
    requests.push(route.request().url())
    return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="7"/>' })
  })
  workspace.write('dot.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="7"/>')
  workspace.write(
    'page.html',
    `<!doctype html><img src="https://tmv.example/a.svg" referrerpolicy="unsafe-url">
     <p style="background: url(https://tmv.example/b.svg)">本文</p><img src="dot.svg">`,
  )

  const file = await openFile(page, workspace, 'page.html')

  await expect(file.locator('img').last()).toHaveJSProperty('naturalWidth', 7)
  await expect(file.locator('img').first()).toHaveJSProperty('complete', true)
  expect(requests).toEqual([])
})

test('ローカルのSVGは、スクリプトを実行しない', async ({ page, workspace }) => {
  workspace.write(
    'evil.svg',
    `<svg xmlns="http://www.w3.org/2000/svg"><title>元のまま</title><rect width="9" height="9"/>
     <script>document.querySelector('title').textContent = '実行された'</script></svg>`,
  )

  const file = await openFile(page, workspace, 'evil.svg')

  await expect(file.locator('rect')).toBeVisible()
  await expect(file.locator('title')).toHaveText('元のまま')
})

test('ローカルのスクリプトは、画面のページにも読み込めない', async ({ page, workspace }) => {
  workspace.write('a.md', '# 文書A\n')
  workspace.write('evil.js', 'document.title = "実行された"')
  const session = await workspace.open('a.md')
  await page.goto(session.url)
  await expect(page).toHaveTitle('a.md')

  const outcome = await page.evaluate(
    (src) =>
      new Promise((resolve) => {
        const script = document.createElement('script')
        script.src = src
        script.onload = () => resolve('読み込めた')
        script.onerror = () => resolve('読み込めない')
        document.head.append(script)
      }),
    fileUrl(session.url, 'evil.js'),
  )

  expect(outcome).toBe('読み込めない')
  await expect(page).toHaveTitle('a.md')
})
