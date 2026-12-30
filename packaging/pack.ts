/** 配布物のアーカイブを作る。`node packaging/pack.ts` は、ビルドしたtmvを artifacts/release/ にまとめる。 */
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { isWindows, tmvPath } from '../tests/e2e/processes.ts'

const os = { darwin: 'macos', linux: 'linux', win32: 'windows' }[process.platform as string]

/** 常に最新版を指すURLで取れるように、名前にバージョンを入れない。 */
export const archiveName = `tmv-${os}-${process.arch}.${isWindows ? 'zip' : 'tar.gz'}`

export const releaseFolder = path.join(import.meta.dirname, '../artifacts/release')

/** WindowsではGitのtarがPATHの先にあることがあり、そちらはzipを作れない。 */
export const tar = isWindows ? path.join(process.env.SystemRoot!, 'System32/tar.exe') : 'tar'

/** `contents` のファイルを `folder` の配布用の名前でまとめる。 */
export function pack(contents: string, folder: string): string {
  mkdirSync(folder, { recursive: true })
  const archive = path.join(folder, archiveName)
  const files = [path.basename(tmvPath), 'LICENSE', 'THIRD-PARTY-NOTICES.txt']
  // macOSのtarは、これがないと拡張属性を別のファイルとして加える。
  const env = { ...process.env, COPYFILE_DISABLE: '1' }
  // Windowsのtarは、引数のパスに含まれる日本語を読めないので、フォルダーの中から相対パスで呼び出す。
  execFileSync(tar, ['-a', '-cf', path.relative(contents, archive), ...files], { cwd: contents, env, stdio: 'inherit' })
  return archive
}

if (import.meta.main) console.log(pack(path.dirname(tmvPath), releaseFolder))
