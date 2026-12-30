import { expect, type Page, test as base } from '@playwright/test'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createTemporaryFolder, findTmv, isRunning, type Result, run, type RunOptions, tmvPath } from './processes.ts'

export { expect }

export const workspacePrefix = process.env.TMV_E2E_PREFIX!

export interface Session {
  url: string
  pid: number
}

/** 試験ごとの一時フォルダー。ここの文書を開いたtmvは、試験の終わりに必ず止める。 */
export class Workspace {
  readonly folder = createTemporaryFolder(workspacePrefix)
  readonly #pids = new Set<number>()

  write(name: string, content: string | Buffer): string {
    const file = path.join(this.folder, name)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
    return file
  }

  copySamples(): void {
    cpSync(path.join(import.meta.dirname, '../../samples'), this.folder, { recursive: true })
  }

  tmv(args: readonly string[], options: RunOptions = {}): Promise<Result> {
    return run(tmvPath, args, { cwd: this.folder, ...options })
  }

  /** ブラウザーを開かずにセッションを始める。 */
  async open(file: string): Promise<Session> {
    const result = await this.tmv(['--no-open', file])
    expect(result).toMatchObject({ code: 0, stderr: '' })
    return this.session(result.stdout.trim())
  }

  /** 直前に始めたセッション。日本語のファイル名は `ps` の出力で化けるので、増えたプロセスで見分ける。 */
  session(url: string): Session {
    const added = findTmv(this.folder).filter((pid) => !this.#pids.has(pid))
    expect(added, '増えたtmvのプロセスは1つだけ').toHaveLength(1)
    this.#pids.add(added[0]!)
    return { url, pid: added[0]! }
  }

  dispose(): void {
    for (const pid of findTmv(this.folder)) process.kill(pid, 'SIGKILL')
    rmSync(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

export const test = base.extend<{ workspace: Workspace }>({
  workspace: async ({}, use) => {
    const workspace = new Workspace()
    await use(workspace)
    workspace.dispose()
  },
})

/** ブラウザーを開かずに、標準入力の内容を表示するセッションを始める。 */
export async function openInput(workspace: Workspace, args: string[], options: RunOptions): Promise<Session> {
  const result = await workspace.tmv(['--no-open', ...args], options)
  expect(result).toMatchObject({ code: 0, stderr: '' })
  return workspace.session(result.stdout.trim())
}

export const expectHeading = (page: Page, name: string) => expect(page.getByRole('heading', { name, exact: true })).toBeVisible()

export async function reload(page: Page) {
  await page.getByRole('button', { name: 'ファイルを読み直す' }).click()
  await expect(page.getByText('読み直しました')).toBeVisible()
}

/** 離れる通知の後にサーバーが待つ5秒と、その前後の遅れを合わせた時間。 */
export const exitTimeout = 10_000

/** 5秒の待ち時間を過ぎても終わらないことを確かめるために待つ時間。 */
export const pastLeaveGrace = 6_000

export function expectToExit({ pid }: Session) {
  return expect.poll(() => isRunning(pid), { message: 'プロセスが終わる', timeout: exitTimeout }).toBe(false)
}

/** スクロールした結果が、ページに `scroll` として届くまで待つ。 */
export const nextFrame = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
