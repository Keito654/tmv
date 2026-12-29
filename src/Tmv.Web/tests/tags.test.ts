import { expect, test } from 'vitest'
import { toHtml } from '../src/viewers/markdown/syntax'
import { allowedTags, keepAllowedTags } from '../src/viewers/markdown/tags'
import { show } from './show'

/**
 * タグ、壊れたタグ、コメント、記法を乱数でつないだ文書。
 * どの断片も、そのものか、直前の断片の `<` とつながった所で閉じるので、間に挟む「語1。」は必ずタグの外にある。
 */
const names = 'a b br code details div i image img input li p pre span summary table td tr u title style script T EOF font my-el svg template video'
const attributes = ['', '', '', '/', ' x', ' a="b > c"', " a='<b>'", ' a="</title><svg>"b=c', ' a=b"', ' ="', ' =\'', ' a = "\'"', ' is="x"', '\na=1\n', '\u3000a="b']
const pieces = {
  tag: names.split(' ').flatMap((name) => [`<${name}`, `<${name}`, `</${name}`]),
  broken: ['<', '<<', '</', '<!', '<?', '< ', '<>', '</>', '<1', 'title>', 'svg>', 'b>', '/b>', 'EOF >x', 'x<y z>', 'List<Map<String, T>>', '<!-- x -->', '<!-- <svg> <style "\' -->', '!-- x -->', '<!-->', '<!--->', '<!-- x --!>', '-->', '<![CDATA[x]]>', '<![CDATA[<b>]]>', '<?php x ?>', '<?= x > 1 ?>', '<!DOCTYPE html>', '<!doctype html>'],
  text: ['"', "'", '=', '`', '**', '&lt;b&gt;', '&lt;!-- ', '\\<b>', '`<style>`', '<https://example.com/>'],
  block: ['\n', '\n\n', '\n\n## ', '\n- ', '\n1. ', '\n> ', '\n\n    ', '\n```\n', '\n```html\n', '\n\n| 列 |\n|---|\n| ', ' |\n\n', '\n\n<div>\n', '\n</div>\n\n', '\n\n<pre>\n', '\n</pre>\n\n', '\n<details><summary>', '</summary>\n\n'],
}
/** 閉じない断片と、その後ろに置くと閉じてしまうもの。 */
const unclosed: [string, RegExp][] = [["<div title='", /'/], ["<b x=1 y='", /'/], ['<!-- ', /--!?>/], ['<!--', /--!?>/]]

function documents(count: number): { source: string; words: string[] }[] {
  // 種を固定した乱数（mulberry32）。失敗した文書を、いつでも作り直せる。
  let seed = 1
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
  const pick = <T,>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!
  const kinds = Object.keys(pieces) as (keyof typeof pieces)[]

  return Array.from({ length: count }, () => {
    const words: string[] = []
    let source = ''
    let closer: RegExp | undefined
    for (let rest = 2 + Math.floor(random() * 10); rest > 0; rest--) {
      const kind = pick(kinds)
      let piece = pick(pieces[kind]) + (kind === 'tag' ? `${pick(attributes)}>` : '')
      if (!closer && random() < 0.05) [piece, closer] = pick(unclosed)
      else if (closer?.test(piece)) continue
      source += piece
      if (random() < 0.6) source += words[words.push(`語${words.length}。`) - 1]!
    }
    return { source, words }
  })
}

test('タグの外にある文は、どれも1回だけ表示される', () => {
  const failures = documents(4000).flatMap(({ source, words }) => {
    const text = show(source).textContent
    const wrong = words.filter((word) => text.split(word).length !== 2)
    return wrong.length ? [{ source, wrong, text }] : []
  })
  expect(failures.slice(0, 3), `${failures.length}本`).toEqual([])
})

test('ブラウザーに読ませるHTMLの生の「<」は、許可したタグの始まりだけになる', () => {
  const failures = documents(4000).flatMap(({ source }) => {
    const html = keepAllowedTags(toHtml(source))
    const { body } = new DOMParser().parseFromString(html, 'text/html')
    const unexpected = Array.from(body.querySelectorAll('*'), ({ localName }) => localName).filter((name) => !allowedTags.includes(name))
    if (document.createNodeIterator(body, NodeFilter.SHOW_COMMENT).nextNode()) unexpected.push('コメント')
    if (keepAllowedTags(html) !== html) unexpected.push('もう一度通すと変わる「<」')
    return unexpected.length ? [{ source, html, unexpected }] : []
  })
  expect(failures.slice(0, 3), `${failures.length}本`).toEqual([])
})

test.each(['<', '<a ', '<a b="', '<a==/', "<a b='c\" d=\"", '<!-- ', '<!--!>', '<!X '])('閉じない書き方が続いても、時間は長さに比例する: %s', (unit) => {
  const html = unit.repeat(300_000 / unit.length)
  const start = performance.now()
  keepAllowedTags(html)
  // 比例していれば数十ミリ秒、長さの2乗なら数秒以上かかる。
  expect(performance.now() - start).toBeLessThan(1000)
})
