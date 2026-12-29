import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'
import manifest from './package.json' with { type: 'json' }

// サーバーは資産を gzip のまま埋め込み、展開せずに返す。
const gzipAssets: Plugin = {
  name: 'tmv:gzip-assets',
  enforce: 'post',
  generateBundle(_, bundle) {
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
}

// packaging/notices.ts が、組み込んだライブラリの表記を作るために読む。
// CSSの url() と @import で取り込んだファイルはモジュールとして現れないので、dependencies のパッケージを必ず加える。
const listBundledFiles: Plugin = {
  name: 'tmv:list-bundled-files',
  enforce: 'post',
  generateBundle() {
    const modules = [...this.getModuleIds()].filter((id) => !id.startsWith('\0')).map((id) => id.replace(/\?.*$/, ''))
    const declared = Object.keys(manifest.dependencies).map((name) =>
      path.join(import.meta.dirname, 'node_modules', name, 'package.json'),
    )
    this.emitFile({
      type: 'asset',
      fileName: '.vite/bundled-files.txt',
      source: [...modules, ...declared].join('\n'),
    })
  },
}

export default defineConfig({
  // 一覧を圧縮しないように、gzipAssets の後に置く。
  plugins: [gzipAssets, listBundledFiles],
  build: {
    target: 'es2024',
    assetsDir: '',
    modulePreload: { polyfill: false },
  },
  experimental: {
    // __TMV_TOKEN__ は、サーバーが起動時にセッションのトークンへ置き換える。
    renderBuiltUrl: (fileName, { hostType }) =>
      hostType === 'html' ? `/__TMV_TOKEN__/assets/${fileName}` : { relative: true },
  },
})
