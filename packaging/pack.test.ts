import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { createTemporaryFolder, isWindows, tmvPath } from '../tests/e2e/processes.ts'
import { archiveName, releaseFolder, tar } from './pack.ts'

test('実物のアーカイブに、実行ファイル、ライセンス、同梱ライブラリの表記だけが入っている', () => {
  const folder = createTemporaryFolder('tmv-pack-')
  try {
    const archive = path.join(releaseFolder, archiveName)
    const names = execFileSync(tar, ['-tf', archive], { encoding: 'utf8' }).trim().split(/\r?\n/)
    assert.deepEqual(names, [isWindows ? 'tmv.exe' : 'tmv', 'LICENSE', 'THIRD-PARTY-NOTICES.txt'])

    execFileSync(tar, ['-xf', archive, '-C', folder])
    assert.match(readFileSync(path.join(folder, 'LICENSE'), 'utf8'), /MIT License\s+Copyright \(c\) 2026 Keito654/)
    assert.match(readFileSync(path.join(folder, 'THIRD-PARTY-NOTICES.txt'), 'utf8'), /\nmarkdown-it /)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('READMEに書いたmacOSの下限が、実行ファイルの求める版と合っている', { skip: process.platform !== 'darwin' }, () => {
  const required = /\bminos (\d+)\.0\b/.exec(execFileSync('otool', ['-l', tmvPath], { encoding: 'utf8' }))![1]
  const readme = readFileSync(path.join(import.meta.dirname, '../README.md'), 'utf8')

  assert.deepEqual([...new Set(readme.match(/macOS \d+以降/g))], [`macOS ${required}以降`])
})
