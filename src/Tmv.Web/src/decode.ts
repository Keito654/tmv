export function decodeText(bytes: ArrayBuffer): string {
  const marked = encodingByBom(new Uint8Array(bytes))
  if (marked) return new TextDecoder(marked).decode(bytes)

  const utf8 = decodeStrictly(bytes, 'utf-8')
  if (utf8 !== null) return utf8

  const repaired = new TextDecoder().decode(bytes)
  if (isSlightlyBrokenUtf8(repaired)) return repaired
  return decodeStrictly(bytes, 'shift_jis') ?? repaired
}

function encodingByBom([first, second, third]: Uint8Array): string | undefined {
  if (first === 0xff && second === 0xfe) return 'utf-16le'
  if (first === 0xfe && second === 0xff) return 'utf-16be'
  if (first === 0xef && second === 0xbb && third === 0xbf) return 'utf-8'
}

function decodeStrictly(bytes: ArrayBuffer, encoding: string): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/**
 * 壊れたUTF-8には、Shift_JISとしても読めて、文書全体が化けるものがあるので、先に見分ける。
 * 3倍より多いことを求めるのは、ひらがなの多い短いShift_JISでも、半分ほどがUTF-8の文字に見えることがあるため。
 */
function isSlightlyBrokenUtf8(text: string): boolean {
  let read = 0
  let unread = 0
  for (const character of text) {
    if (character === '\u{fffd}') unread++
    else if (character > '\x7f') read++
  }
  return read > unread * 3
}
