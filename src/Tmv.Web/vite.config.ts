import { gzipSync } from 'node:zlib'
import { build, defineConfig, type Plugin, type Rolldown } from 'vite'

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

export default defineConfig({
  plugins: [earlyScript, gzipAssets],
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
