import { resumeAccess } from '@rs/common'
import type { AuthUser } from '../common/http-context'
import type { Prisma } from '../generated/prisma/client'

/**
 * 单份简历、PDF 和分享复用同一归属条件。只读已发布清单不会扩大草稿权限。
 * 本人列表、新建、个人预设仍单独限定当前账号，不由查询串决定工作区。
 */
export function resumeScope(actor: AuthUser): Prisma.ResumeWhereInput {
  return {
    ...(resumeAccess(actor).manageAll ? {} : { workspaceUserId: actor.userId }),
    workspace: { user: { deletedAt: null } },
  }
}
