import { gzipSync } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'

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

export default defineConfig({
  plugins: [gzipAssets],
  build: {
    target: 'es2024',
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
