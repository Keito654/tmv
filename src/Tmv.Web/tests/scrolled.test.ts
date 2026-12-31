import { expect, test } from 'vitest'
import { show, showAgain } from './show'

const table = (name: string) => `| ${name} |${' 長い見出し |'.repeat(60)}\n|${'---|'.repeat(61)}\n| 値 |\n\n`
const code = (name: string) => `\`\`\`\n${name}${' 長い行'.repeat(200)}\n\`\`\`\n\n`
const positions = (article: HTMLElement) => Array.from(article.querySelectorAll('table, pre'), ({ scrollLeft }) => scrollLeft)

test('横に動かした表とコードは、読み直しても、中身が書き換わっても、同じ所を見せる', () => {
  const article = show(table('甲') + code('乙') + table('丙'))
  article.querySelectorAll('table')[0]!.scrollLeft = 100
  article.querySelector('pre')!.scrollLeft = 200

  expect(positions(showAgain(`増えた段落\n\n${table('増えた表')}${table('甲')}${code('乙')}${table('丙')}`))).toEqual([0, 100, 200, 0])
  expect(positions(showAgain(table('増えた表') + table('書き換えた甲') + code('書き換えた乙') + table('丙')))).toEqual([0, 100, 200, 0])
})
