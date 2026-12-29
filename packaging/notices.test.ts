import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { createTemporaryFolder, run, tmvPath } from '../tests/e2e/processes.ts'

let folder: string
beforeEach(() => (folder = createTemporaryFolder('tmv-notices-')))
afterEach(() => rmSync(folder, { recursive: true, force: true }))

function write(name: string, content: string): string {
  const file = path.join(folder, name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
  return file
}

function npmPackage(name: string, version: string, files: Record<string, string>): string {
  const root = `node_modules/.pnpm/${name.replace('/', '+')}@${version}/node_modules/${name}`
  write(`${root}/package.json`, JSON.stringify({ name, version, license: 'MIT' }))
  // 種類を示すだけの package.json を中に持つパッケージがある。
  write(`${root}/dist/package.json`, '{"type":"module"}')
  for (const [file, content] of Object.entries(files)) write(`${root}/${file}`, content)
  return write(`${root}/dist/index.js`, '')
}

function nugetPackage(id: string, version: string, files: Record<string, string>): string {
  const root = `packages/${id.toLowerCase()}/${version}`
  write(
    `${root}/${id.toLowerCase()}.nuspec`,
    `<package><metadata><id>${id}</id><version>${version}</version><license type="expression">MIT</license></metadata></package>`,
  )
  for (const [file, content] of Object.entries(files)) write(`${root}/${file}`, content)
  return write(`${root}/runtimes/lib/${id}.dll`, '')
}

async function generate(...lists: string[][]) {
  const output = path.join(folder, 'THIRD-PARTY-NOTICES.txt')
  const files = lists.map((list, i) => write(`list${i}.txt`, list.join('\n')))
  const result = await run(process.execPath, [path.join(import.meta.dirname, 'notices.ts'), output, ...files])
  return { ...result, read: () => readFileSync(output, 'utf8') }
}

test('組み込んだファイルのパッケージごとに、ライセンスとほかの表記を載せる', async () => {
  const ownFile = path.join(import.meta.dirname, 'notices.ts')
  const result = await generate(
    [
      ownFile,
      npmPackage('plain', '1.2.3', { LICENSE: 'plainの条件', 'README.md': 'plainの説明' }),
      npmPackage('@scope/bundler', '4.5.6', { 'LICENSE-MIT.txt': 'bundlerの条件', THIRD_PARTY_NOTICES: '内蔵ライブラリの条件' }),
    ],
    [nugetPackage('Some.Runtime', '7.8.9', { 'LICENSE.TXT': 'ランタイムの条件', 'THIRD-PARTY-NOTICES.TXT': 'ランタイムの内蔵分' })],
  )

  assert.equal(result.code, 0, result.stderr)
  const text = result.read()
  for (const expected of [
    'plain 1.2.3 (MIT)', 'plainの条件',
    '@scope/bundler 4.5.6 (MIT)', 'bundlerの条件', '内蔵ライブラリの条件',
    'Some.Runtime 7.8.9 (MIT)', 'ランタイムの条件', 'ランタイムの内蔵分',
  ]) assert.ok(text.includes(expected), expected)
  assert.ok(!text.includes('plainの説明'))
})

const incomplete: [name: string, files: Record<string, string>][] = [
  ['ライセンスのファイルがない', { 'README.md': 'MIT' }],
  ['ライセンスのファイルが空の', { LICENSE: '\n' }],
  ['内蔵分の表記だけを持つ', { THIRD_PARTY_NOTICES: '内蔵ライブラリの条件' }],
]

for (const [name, files] of incomplete) {
  test(`${name}依存があれば、名前を示して失敗する`, async () => {
    const complete = npmPackage('complete', '1.0.0', { LICENSE: '条件' })

    for (const file of [npmPackage('incomplete', '2.0.0', files), nugetPackage('Incomplete', '2.0.0', files)]) {
      const result = await generate([complete, file])

      assert.notEqual(result.code, 0)
      assert.match(result.stderr, /ライセンスの文が見つかりません: incomplete 2\.0\.0/i)
      assert.throws(result.read)
    }
  })
}

test('パッケージが分からないファイルや、パッケージのない一覧があれば失敗する', async () => {
  const known = npmPackage('known', '1.0.0', { LICENSE: '条件' })

  assert.match((await generate([known, write('vendor/copied.js', '')])).stderr, /どのパッケージのファイルか分かりません/)
  assert.match((await generate([known], [])).stderr, /一覧にパッケージのファイルがありません/)
})

const readBuiltNotices = () => readFileSync(path.join(path.dirname(tmvPath), 'THIRD-PARTY-NOTICES.txt'), 'utf8')

test('ビルドした表記に、画面の依存と.NETのランタイムがすべて載っている', () => {
  const text = readBuiltNotices()
  const web = JSON.parse(readFileSync(path.join(import.meta.dirname, '../src/Tmv.Web/package.json'), 'utf8'))

  for (const [name, version] of Object.entries(web.dependencies)) assert.ok(text.includes(`\n${name} ${version} (`), name)
  assert.match(text, /\nMicrosoft\.NETCore\.App\.Runtime\.NativeAOT\.\S+ 11\./)
  assert.match(text, /\nMicrosoft\.AspNetCore\.App\.Runtime\.\S+ 11\./)
})

test('ビルドした表記に、ビルドツールが画面に加えた補助コードの分も載っている', () => {
  const text = readBuiltNotices()
  const dist = path.join(import.meta.dirname, '../src/Tmv.Web/dist')
  const scripts = readdirSync(dist)
    .filter((name) => name.endsWith('.js.gz'))
    .map((name) => gunzipSync(readFileSync(path.join(dist, name))).toString())

  assert.match(text, /^rolldown \d+\.\d+\.\d+ \(MIT\)$/m)
  // Viteの補助コードは、遅れて読み込む部分がある画面にだけ入る。
  const usesVite = scripts.some((script) => script.includes('vite:preloadError'))
  assert.equal(/^vite \d+\.\d+\.\d+ \(MIT\)$/m.test(text), usesVite)
})
