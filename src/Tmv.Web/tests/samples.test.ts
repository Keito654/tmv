import { expect, test } from 'vitest'
import { showDrawn } from './show'

const samples = import.meta.glob<string>('../../../samples/**/*.md', { query: '?raw', import: 'default', eager: true })

test('見本がある', () => {
  expect(Object.keys(samples)).not.toHaveLength(0)
})

test.each(Object.entries(samples))('見本を描画できる: %s', async (_, source) => {
  const article = await showDrawn(source)

  expect(article.querySelectorAll('h1')).toHaveLength(1)
  expect(article.querySelector('script, style, iframe, form, :is(svg, button):not(.diagram > *)')).toBeNull()
  for (const link of article.querySelectorAll('a[href^="#"]')) {
    const target = `user-content-${decodeURIComponent(link.getAttribute('href')!.slice(1))}`
    expect(article.querySelector(`[id="${CSS.escape(target)}"]`), target).not.toBeNull()
  }
})
