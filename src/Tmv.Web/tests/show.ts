import { createElement, render } from 'preact'
import { afterEach, expect } from 'vitest'
import { referencesFrom } from '../src/references'
import { sessionPage } from '../src/sessionPage'
import '../src/styles.css'
import { viewerFor } from '../src/viewers'

let container: HTMLElement | undefined

/** Markdownを画面と同じビューアーで描画し、本文の要素を返す。 */
export function show(source: string, path?: string): HTMLElement {
  clear()
  container = document.body.appendChild(document.createElement('main'))
  return showAgain(source, path)
}

/** 文書を読み直したときと同じように、表示している本文を入れ替える。 */
export function showAgain(source: string, path = '/docs/a.md'): HTMLElement {
  const page = sessionPage(new URL(`http://127.0.0.1:1234/token/view${path}`))
  const { View } = viewerFor(page.fileName)
  render(createElement(View, { source, references: referencesFrom(page), zoom: () => {} }), container!)
  return container!.querySelector('article')!
}

/** 図をすべて描き終えてから、本文の要素を返す。 */
export async function showDrawn(source: string, path?: string): Promise<HTMLElement> {
  const article = show(source, path)
  // 図の多い見本は、混んだCIで既定の1秒を超える。
  await expect.poll(() => article.querySelector('[aria-busy]'), { timeout: 10_000 }).toBeNull()
  return article
}

function clear() {
  if (!container) return
  render(null, container)
  container.remove()
  container = undefined
}

afterEach(clear)

export const texts = (root: ParentNode, selector: string): string[] =>
  Array.from(root.querySelectorAll(selector), (element) => element.textContent)

export const attributes = (root: ParentNode, selector: string, name: string): (string | null)[] =>
  Array.from(root.querySelectorAll(selector), (element) => element.getAttribute(name))
