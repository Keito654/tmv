/**
 * 軽さの上限を確かめる。`pnpm --filter tmv-e2e measure` で、手元でもCIでも同じものを使う。
 *
 * メモリは、画面、資産、77 KBの文書を配信し、ページの接続を保った状態で測る。
 * 図を含む文書は、必要なMermaidの資産が図の種類で変わるので、実物のブラウザーで開いて測る。
 * 上限と比べるのは、ほかのセッションと共有する実行ファイルのページも含む、最も大きく出る値とする。
 *   Linux    /proc/{pid}/smaps_rollup の Rss
 *   macOS    ps の rss
 *   Windows  Get-Process の WorkingSet64
 * セッションを増やしたときに1つあたり増える量の目安として、共有分を除いた値も記録する。
 *   Linux    Private_Clean + Private_Dirty
 *   macOS    footprint の phys_footprint
 *   Windows  Win32_PerfFormattedData_PerfProc_Process の WorkingSetPrivate
 */
import { chromium } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import { createTemporaryFolder, findTmv, isWindows, tmvPath } from './processes.ts'

const MB = 1024 * 1024
const limits = { binary: 15 * MB, memory: 20 * MB, startupMs: 50 }
const startupRuns = 20
const memorySessions = 5

interface Memory {
  resident: number
  private: number
}

const readMemory: Record<string, (pid: number) => Memory> = {
  linux(pid) {
    const rollup = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8')
    const field = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(rollup)![1]) * 1024
    return { resident: field('Rss'), private: field('Private_Clean') + field('Private_Dirty') }
  },
  darwin(pid) {
    const footprint = execFileSync('footprint', ['-f', 'bytes', '-p', String(pid)], { encoding: 'utf8' })
    return {
      resident: Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' })) * 1024,
      private: Number(/phys_footprint: (\d+) B/.exec(footprint)![1]),
    }
  },
  win32(pid) {
    const query =
      `(Get-Process -Id ${pid}).WorkingSet64; ` +
      `(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Filter 'IDProcess=${pid}').WorkingSetPrivate`
    const output = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', query], { encoding: 'utf8' })
    const [resident, privateBytes] = output.trim().split(/\s+/).map(Number)
    return { resident: resident!, private: privateBytes! }
  },
}

function sampleDocument(ending = ''): string {
  const section = (i: number) =>
    `## 節 ${i}\n\n本文の段落です。[リンク](b.md) と **強調** と \`code\` を含みます。\n\n- 項目1\n- 項目2\n\n` +
    `| 列A | 列B |\n|---|---|\n| ${i} | 値 |\n\n\`\`\`ts\nconst n = ${i}\n\`\`\`\n\n`
  let text = '# 見本\n\n'
  for (let i = 1; Buffer.byteLength(text + ending) < 77 * 1024; i++) text += section(i)
  return text + ending
}

/** `tmv` を起動し、標準出力にURLが出るまで待つ。 */
function start(document: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(tmvPath, ['--no-open', document], { stdio: ['ignore', 'pipe', 'inherit'] })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk
      if (output.includes('\n')) resolve(output.trim())
    })
    child.on('error', reject)
    child.on('close', (code) => reject(new Error(`tmvがURLを表示せずに終わった（終了コード ${code}）`)))
  })
}

async function get(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.text()
}

async function measureStartup(document: string): Promise<number> {
  const started = performance.now()
  const html = await get(await start(document))
  const elapsed = performance.now() - started
  if (!html.includes('<script type="module"')) throw new Error('画面のHTMLが返らなかった')
  return elapsed
}

/** ページの代わりに、画面が行うのと同じ要求を送って接続を保つ。 */
async function openLikePage(document: string, size: number): Promise<WebSocket> {
  const url = await start(document)
  const html = await get(url)
  const assets = [...html.matchAll(/ (?:src|href)="([^"]+\/assets\/[^"]+)"/g)].map(([, asset]) => new URL(asset!, url).href)
  if (assets.length === 0) throw new Error('画面のHTMLに資産の参照がない')
  await Promise.all(assets.map(get))
  const text = await get(url.replace('/view/', '/doc/'))
  if (Buffer.byteLength(text) !== size) throw new Error('文書の大きさが違う')

  const presence = new URL(`${url.replace('/view/', '/presence/')}?id=measure`)
  presence.protocol = 'ws:'
  const socket = new WebSocket(presence)
  // 文書の版が届けば、保存の見張りも始まっている。
  await new Promise((resolve, reject) => {
    socket.onmessage = resolve
    socket.onerror = reject
  })
  return socket
}

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!
const megabytes = (bytes: number) => `${(bytes / MB).toFixed(2)} MB`
const milliseconds = (value: number) => `${value.toFixed(1)} ms`
const spread = (values: number[], format: (value: number) => string) =>
  `${format(median(values))}（${format(Math.min(...values))}〜${format(Math.max(...values))}）`

const folder = createTemporaryFolder('tmv-measure-')
try {
  const sample = path.join(folder, 'sample.md')
  const content = sampleDocument()
  writeFileSync(sample, content)
  const size = Buffer.byteLength(content)

  await measureStartup(sample)
  const startups: number[] = []
  for (let i = 0; i < startupRuns; i++) startups.push(await measureStartup(sample))
  for (const pid of findTmv(folder)) process.kill(pid, 'SIGKILL')

  const sockets: WebSocket[] = []
  for (let i = 0; i < memorySessions; i++) sockets.push(await openLikePage(sample, size))
  const memory = findTmv(folder).map(readMemory[process.platform]!)
  if (memory.length !== memorySessions) throw new Error(`セッションが${memory.length}個しかない`)
  for (const socket of sockets) socket.close()

  for (const pid of findTmv(folder)) process.kill(pid, 'SIGKILL')

  const diagrams = path.join(folder, 'diagrams.md')
  writeFileSync(diagrams, sampleDocument(readFileSync(path.join(import.meta.dirname, '../../samples/mermaid.md'), 'utf8')))
  const browser = await chromium.launch()
  for (let i = 0; i < memorySessions; i++) {
    const page = await browser.newPage()
    await page.goto(await start(diagrams))
    await page.waitForFunction(() => document.querySelector('.diagram') && !document.querySelector('[aria-busy]'))
  }
  const diagramMemory = findTmv(folder).map(readMemory[process.platform]!)
  if (diagramMemory.length !== memorySessions) throw new Error(`セッションが${diagramMemory.length}個しかない`)
  await browser.close()

  const binary = statSync(tmvPath).size
  const resident = memory.map((m) => m.resident)
  const diagramResident = diagramMemory.map((m) => m.resident)
  const verdict = (ok: boolean) => (ok ? '収まる' : '超えた')
  const report = `### 軽さ（${process.platform} ${process.arch}、${availableParallelism()}コア）

| 指標 | 中央値（最小〜最大） | 回数 | 上限 | 結果 |
|---|---|---|---|---|
| 実行ファイル | ${megabytes(binary)} | 1 | ${megabytes(limits.binary)} | ${verdict(binary <= limits.binary)} |
| メモリ（共有分を含む） | ${spread(resident, megabytes)} | ${memorySessions}セッション | ${megabytes(limits.memory)} | ${verdict(Math.max(...resident) <= limits.memory)} |
| メモリ（図を含む文書、共有分を含む） | ${spread(diagramResident, megabytes)} | ${memorySessions}セッション | ${megabytes(limits.memory)} | ${verdict(Math.max(...diagramResident) <= limits.memory)} |
| メモリ（共有分を除く） | ${spread(memory.map((m) => m.private), megabytes)} | ${memorySessions}セッション | なし | 記録のみ |
| メモリ（図を含む文書、共有分を除く） | ${spread(diagramMemory.map((m) => m.private), megabytes)} | ${memorySessions}セッション | なし | 記録のみ |
| 起動から最初のHTMLまで | ${spread(startups, milliseconds)} | ${startupRuns} | ${milliseconds(limits.startupMs)} | 記録のみ |

文書は${(size / 1024).toFixed(1)} KB。
`
  console.log(report)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report)
  if (binary > limits.binary || Math.max(...resident, ...diagramResident) > limits.memory) process.exitCode = 1
} finally {
  for (const pid of findTmv(folder)) process.kill(pid, 'SIGKILL')
  if (isWindows) await new Promise((resolve) => setTimeout(resolve, 200))
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}
