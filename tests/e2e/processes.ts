import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const isWindows = process.platform === 'win32'

export const tmvPath = process.env.TMV_BIN
  ? path.resolve(process.env.TMV_BIN)
  : path.resolve(import.meta.dirname, '../../artifacts/tmv', isWindows ? 'tmv.exe' : 'tmv')

export interface Result {
  code: number | null
  stdout: string
  stderr: string
}

export interface RunOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  /** 標準入力に渡す内容。`null` なら、つないだまま何も書かず、閉じもしない。省略すると、何もつながない。 */
  input?: string | Buffer | null
}

/** 出力のパイプがすべて閉じるまで待つ。切り離したプロセスがパイプを掴んでいれば戻らない。 */
export function run(command: string, args: readonly string[], { input, ...options }: RunOptions = {}): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout!.setEncoding('utf8').on('data', (chunk) => (stdout += chunk))
    child.stderr!.setEncoding('utf8').on('data', (chunk) => (stderr += chunk))
    // 相手は、読まずに終わってもよい。
    child.stdin?.on('error', () => {})
    if (input !== null) child.stdin?.end(input)
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout, stderr }))
  })
}

/** Windowsの一時フォルダーは短い名前で返ることがあり、tmvが展開したパスと一致しないので、先に展開する。 */
export function createTemporaryFolder(prefix: string): string {
  return realpathSync.native(mkdtempSync(path.join(tmpdir(), prefix)))
}

/** コマンドラインに `text` を含む tmv のプロセス。 */
export function findTmv(text: string): number[] {
  const processes = isWindows ? listWindowsProcesses("Name='tmv.exe'") : listUnixProcesses()
  return processes
    .filter(({ commandLine }) => /\btmv(\.exe)?"? /.test(commandLine) && commandLine.includes(text))
    .map(({ pid }) => pid)
}

export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export interface ProcessInfo {
  pid: number
  commandLine: string
}

function listUnixProcesses(): ProcessInfo[] {
  return execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' })
    .split('\n')
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(.*)$/.exec(line)
      return match ? [{ pid: Number(match[1]), commandLine: match[2]! }] : []
    })
}

/** @param filter WQLの条件 */
export function listWindowsProcesses(filter: string): ProcessInfo[] {
  const query =
    `Get-CimInstance Win32_Process -Filter "${filter}" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }`
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', query], { encoding: 'utf8' })
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = /^(\d+) (.*)$/.exec(line)
      return match ? [{ pid: Number(match[1]), commandLine: match[2]! }] : []
    })
}
