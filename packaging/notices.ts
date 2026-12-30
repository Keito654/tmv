/**
 * 同梱するライブラリの表記を作る。
 *
 *   node packaging/notices.ts <出力先> <一覧>...
 *
 * 一覧は、tmvに組み込んだファイルのパスを1行に1つ並べたもの。画面の分はViteが、.NETの分はMSBuildが書き出す。
 */
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'

interface Package {
  folder: string
  name: string
  version: string
  license: string | undefined
}

const repository = realpathSync.native(path.join(import.meta.dirname, '..'))
const licenseFile = /^(licen[cs]e|copying)/i
const noticeFile = /^(licen[cs]e|copying|notice|third[-_ ]?party)/i

function findNpmPackage(file: string): Package | undefined {
  const folder = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(file)?.[0]
  if (!folder) return undefined
  const { name, version, license } = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'))
  return { folder, name, version, license }
}

function findNuGetPackage(file: string): Package | undefined {
  for (let folder = path.dirname(file); folder !== path.dirname(folder); folder = path.dirname(folder)) {
    const manifest = readdirSync(folder).find((name) => name.endsWith('.nuspec'))
    if (!manifest) continue
    const xml = readFileSync(path.join(folder, manifest), 'utf8')
    const element = (name: string) => new RegExp(`<${name}(?: [^>]*)?>([^<]*)</${name}>`).exec(xml)?.[1]
    return { folder, name: element('id')!, version: element('version')!, license: element('license') }
  }
  return undefined
}

function findPackages(list: string): Package[] {
  const packages = new Map<string, Package>()
  for (const line of readFileSync(list, 'utf8').split(/\r?\n/).filter(Boolean)) {
    const file = realpathSync.native(line)
    const found = findNpmPackage(file) ?? findNuGetPackage(file)
    if (found) packages.set(found.folder, found)
    else if (!file.startsWith(repository + path.sep)) throw new Error(`どのパッケージのファイルか分かりません: ${file}`)
  }
  if (packages.size === 0) throw new Error(`一覧にパッケージのファイルがありません: ${list}`)
  return [...packages.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
}

function readNotices({ folder, name, version }: Package): string[] {
  const files = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && noticeFile.test(entry.name))
    .map((entry) => ({ name: entry.name, text: readFileSync(path.join(folder, entry.name), 'utf8').trim() }))
    .filter(({ text }) => text)
  if (!files.some((file) => licenseFile.test(file.name))) {
    throw new Error(`ライセンスの文が見つかりません: ${name} ${version}（${folder}）`)
  }
  return files.map(({ text }) => text)
}

const [output, ...lists] = process.argv.slice(2)
if (!output || lists.length === 0) throw new Error('使い方: node packaging/notices.ts <出力先> <一覧>...')

const heavyRule = '='.repeat(80)
const lightRule = '-'.repeat(80)
const sections = lists
  .flatMap(findPackages)
  .map((found) => {
    const title = `${found.name} ${found.version}${found.license ? ` (${found.license})` : ''}`
    return [heavyRule, title, ...readNotices(found).flatMap((text) => [lightRule, text])].join('\n')
  })
writeFileSync(output, `tmvには、次のライブラリが含まれています。\n\n${sections.join('\n\n')}\n`)
