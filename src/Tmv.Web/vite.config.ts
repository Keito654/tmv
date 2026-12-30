import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { build, defineConfig, type Plugin, type Rolldown } from 'vite'
import manifest from './package.json' with { type: 'json' }

// サーバーは資産を gzip のまま埋め込み、展開せずに返す。
const gzipAssets: Plugin = {
  name: 'tmv:gzip-assets',
  generateBundle: {
    // Viteが、遅れて読み込むチャンクの一覧を書き込んだ後にする。
    order: 'post',
    handler(_, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (fileName.endsWith('.html')) continue
        this.emitFile({
          type: 'asset',
          fileName: `${fileName}.gz`,
          source: gzipSync(output.type === 'chunk' ? output.code : output.source, { level: 9 }),
        })
        delete bundle[fileName]
      }
    },
  },
}

const target = 'es2024'

/** モジュールは最初の描画を待たせないので、描画の前に動かすスクリプトは、import を含まない1つのファイルにする。 */
const earlyScript: Plugin = {
  name: 'tmv:early-script',
  async buildStart() {
    const [result] = (await build({
      configFile: false,
      logLevel: 'warn',
      build: { target, write: false, lib: { entry: 'src/early.ts', formats: ['iife'], name: 'early' } },
    })) as Rolldown.RolldownOutput[]
    this.emitFile({ type: 'asset', fileName: 'early.js', source: result!.output[0].code })
  },
}

// Viteが使うRolldownは、直接の依存ではないので、Viteから探す。
const requireFromVite = createRequire(createRequire(import.meta.url).resolve('vite/package.json'))

/** ビルドツールが加える補助コードのID（`\0vite/preload-helper.js` など）から、そのパッケージのファイルを得る。 */
function findHelperPackage(id: string): string {
  const [name] = /^(@[^/]+\/)?[^/]+/.exec(id.slice(1))!
  return requireFromVite.resolve(`${name}/package.json`)
}

const helpers = new Set<string>()

// packaging/notices.ts が、組み込んだライブラリの表記を作るために読む。
// CSSの url() と @import で取り込んだファイルはモジュールとして現れないので、dependencies のパッケージを必ず加える。
const listBundledFiles: Plugin = {
  name: 'tmv:list-bundled-files',
  // getModuleIds() には、Rolldownの補助コードが現れない。
  renderChunk(_, { moduleIds }) {
    for (const id of moduleIds) if (id.startsWith('\0')) helpers.add(findHelperPackage(id))
  },
  // 画面の資産ではない。圧縮や埋め込みの対象にならないように、資産をすべて書き出した後に、別のファイルとして書く。
  writeBundle({ dir }) {
    const modules = [...this.getModuleIds()].filter((id) => !id.startsWith('\0')).map((id) => id.replace(/\?.*$/, ''))
    const declared = Object.keys(manifest.dependencies).map((name) =>
      path.join(import.meta.dirname, 'node_modules', name, 'package.json'),
    )
    const list = path.join(dir!, '.vite/bundled-files.txt')
    mkdirSync(path.dirname(list), { recursive: true })
    writeFileSync(list, [...modules, ...helpers, ...declared].join('\n'))
  },
}

export default defineConfig({
  plugins: [earlyScript, gzipAssets, listBundledFiles],
  build: {
    target,
    // light-dark() をそのまま残せる版にする。
    cssTarget: ['chrome123', 'firefox120', 'safari17.5'],
    assetsDir: '',
    modulePreload: { polyfill: false },
  },
  experimental: {
    // __TMV_TOKEN__ は、サーバーが起動時にセッションのトークンへ置き換える。
    renderBuiltUrl: (fileName, { hostType }) =>
      hostType === 'html' ? `/__TMV_TOKEN__/assets/${fileName}` : { relative: true },
  },
})
