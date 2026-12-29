import { findTmv } from './processes.ts'
import { workspacePrefix } from './test.ts'

/** 試験が途中で落ちても、tmvのプロセスを残さない。 */
export default function globalTeardown(): void {
  const left = findTmv(workspacePrefix)
  for (const pid of left) process.kill(pid, 'SIGKILL')
  if (left.length > 0) throw new Error(`終わっていないtmvのプロセスがあった: ${left.join(', ')}`)
}
