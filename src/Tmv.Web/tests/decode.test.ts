import { describe, expect, test } from 'vitest'
import { decodeText } from '../src/decode'

const latin1Bytes = (content: string) => Uint8Array.from(content, (character) => character.charCodeAt(0)).buffer

describe('Shift_JIS', () => {
  test.each([
    ['ひらがな', 'ひらがな', '\x82\xD0\x82\xE7\x82\xAA\x82\xC8'],
    ['カタカナ', 'カタカナ', '\x83\x4A\x83\x5E\x83\x4A\x83\x69'],
    ['漢字', '漢字', '\x8A\xBF\x8E\x9A'],
    ['半角カタカナ', 'ﾊﾝｶｸ', '\xCA\xDD\xB6\xB8'],
    ['2バイト目が「\\」の文字', '表ソ能十予', '\x95\x5C\x83\x5C\x94\x5C\x8F\x5C\x97\x5C'],
    ['Windowsの拡張文字', '①㈱髙﨑～－', '\x87\x40\x87\x8A\xEE\xE0\xED\x95\x81\x60\x81\x7C'],
    ['1文字だけ', '表', '\x95\x5C'],
    ['見出しだけ', '# 表\n', '# \x95\x5C\n'],
    ['UTF-8の文字に見える所が、読めない所より多い', 'てわさ', '\x82\xC4\x82\xED\x82\xB3'],
  ])('%s', (_, text, content) => {
    expect(decodeText(latin1Bytes(content))).toBe(text)
  })
})

describe('UTF-8とUTF-16', () => {
  test.each([
    ['UTF-8', '# 見出し\n', '# \xE8\xA6\x8B\xE5\x87\xBA\xE3\x81\x97\n'],
    ['BOM付きUTF-8', '# 見出し\n', '\xEF\xBB\xBF# \xE8\xA6\x8B\xE5\x87\xBA\xE3\x81\x97\n'],
    ['BOM付きUTF-16LE', '# 見出し\n', '\xFF\xFE\x23\x00\x20\x00\x8B\x89\xFA\x51\x57\x30\x0A\x00'],
    ['BOM付きUTF-16BE', '# 見出し\n', '\xFE\xFF\x00\x23\x00\x20\x89\x8B\x51\xFA\x30\x57\x00\x0A'],
    ['空', '', ''],
    ['Shift_JISの「縺ゅ＞」と同じバイト列', 'あい', '\xE3\x81\x82\xE3\x81\x84'],
    ['Shift_JISの「ﾃｩ」と同じバイト列', 'é', '\xC3\xA9'],
    ['Shift_JISの「縺ゑｿｽ」と同じバイト列で、U+FFFDを文字として含む', 'あ\u{fffd}', '\xE3\x81\x82\xEF\xBF\xBD'],
  ])('%s', (_, text, content) => {
    expect(decodeText(latin1Bytes(content))).toBe(text)
  })
})

describe('壊れた文書', () => {
  test('Shift_JISとしても読めるUTF-8は、壊れた1か所のほかをそのまま読む', () => {
    const content =
      '# \xE8\xA1\xA8\xE3\x81\xAE\xE8\xA6\x8B\xE6\x96\xB9\n\n' +
      '\xE6\xAE\x8B\xE3\x82\x8A\xE3\x81\xAF\xE8\xAA\xAD\xE3\x82\x81\xE3\x82\x8B\xE3\x80\n'
    expect(decodeText(latin1Bytes(content))).toBe('# 表の見方\n\n残りは読める\u{fffd}\n')
  })

  test('BOM付きUTF-8は、読める文字がなくてもUTF-8として読む', () => {
    expect(decodeText(latin1Bytes('\xEF\xBB\xBF\xE8\xA1'))).toBe('\u{fffd}')
  })

  test('UTF-8でもShift_JISでも読めなければ、UTF-8として読む', () => {
    expect(decodeText(latin1Bytes('r\xE9sum\xE9 du caf\xE9'))).toBe('r\u{fffd}sum\u{fffd} du caf\u{fffd}')
  })
})
