import type { Context } from '@deepseek-ai/cordis'
import type { FsTarget, FsWriteBytesOutcome, FsWriteIntent } from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'

/** Publish bytes through the active filesystem's own mutation and sandbox policy. */
export function writeWorkspaceBytes(
  ctx: Context,
  exec: ToolExecution,
  target: FsTarget,
  content: Uint8Array,
  expected?: FsWriteIntent,
): Promise<FsWriteBytesOutcome> {
  const policy = ctx.get('sandboxPolicy')?.resolve(
    exec.agent === undefined ? {} : { session: exec.agent.session },
  )
  return ctx.fs.writeBytes(target, content, expected, exec.signal, policy)
}
