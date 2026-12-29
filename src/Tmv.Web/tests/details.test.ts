import { expect, test } from 'vitest'
import { show, showAgain } from './show'

const details = (summary: string, body: string, attributes = '') =>
  `<details${attributes}><summary>${summary}</summary>\n\n${body}\n\n</details>\n`
const opened = (article: HTMLElement) => Array.from(article.querySelectorAll('details'), ({ open }) => open)
const toggle = (article: HTMLElement, index: number) => article.querySelectorAll('summary')[index]!.click()

test('利用者が開閉した折りたたみは、読み直しても、中身が書き換わっても、同じ状態にする', () => {
  const article = show(details('甲', '一') + details('乙', '二', ' open'))
  toggle(article, 0)
  toggle(article, 1)

  expect(opened(showAgain(details('甲', '一') + details('乙', '二', ' open')))).toEqual([true, false])
  expect(opened(showAgain(details('甲', '書き換え') + details('乙', '書き換え', ' open')))).toEqual([true, false])
})

test('利用者が触れていない折りたたみは、書き直した文書のとおりにする', () => {
  show(details('甲', '一') + details('乙', '二', ' open'))

  expect(opened(showAgain(details('甲', '一', ' open') + details('乙', '二')))).toEqual([true, false])
})

test('同じ見出しの折りたたみが上に増えても、開いたものだけを開く', () => {
  const article = show(details('詳細', '一') + details('詳細', '二'))
  toggle(article, 1)

  expect(opened(showAgain(details('詳細', '増えた') + details('詳細', '一') + details('詳細', '二')))).toEqual([false, false, true])
})
