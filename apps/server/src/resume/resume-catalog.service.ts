import { Injectable } from '@nestjs/common'
import { resumeAccess, type ResumeOverview, type ManagedResumePage, type PublishedResumePage } from '@rs/common'
import type { AuthUser } from '../common/http-context'
import { Prisma } from '../generated/prisma/client'
import { resumeScope } from './resume-scope'
import { careerSummary } from './resume-overview'
import { PrismaService } from '../prisma/prisma.service'
import type { ManagedResumeListDto, PublishedResumeListDto } from './dto/resume-list.schema'

/** 目录分页不加载正文。分页、总数和投影共用同一可见范围。 */
@Injectable()
export class ResumeCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 已发布由 publishedAt 判定，与分享链接数、默认与否、搜索收录无关。
   * 仅返回是否属于当前账号，避免向普通管理员暴露其他人的身份关系。
   */
  async listPublished(currentUser: AuthUser, query: PublishedResumeListDto): Promise<PublishedResumePage> {
    const { page = 1, pageSize = 20, q } = query
    const where: Prisma.ResumeWhereInput = {
      publishedAt: { not: null },
      workspace: { user: { deletedAt: null } },
      draft: { isNot: null },
      ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}),
    }
    const [rows, total] = await this.prisma.$transaction(
      [
        this.prisma.resume.findMany({
          where,
          skip: (page - 1) * pageSize,
          take: pageSize,
          orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            name: true,
            locale: true,
            isDefault: true,
            publishedAt: true,
            workspaceUserId: true,
            draft: { select: { updatedAt: true } },
          },
        }),
        this.prisma.resume.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    )
    return {
      page,
      pageSize,
      total,
      items: rows.flatMap(row =>
        row.draft && row.publishedAt
          ? [
              {
                id: row.id,
                name: row.name,
                locale: row.locale,
                isDefault: row.isDefault,
                updatedAt: row.draft.updatedAt.toISOString(),
                publishedAt: row.publishedAt.toISOString(),
                ownedByMe: row.workspaceUserId === currentUser.userId,
              },
            ]
          : [],
      ),
    }
  }

  /**
   * 仅经超管策略进入。按账号和简历名称联合查询，作者只取显示所需字段。
   * 搜索与总数都排除已软删除账号、缺草稿记录，禁止返回密码或联系方式。
   */
  async listManaged(query: ManagedResumeListDto): Promise<ManagedResumePage> {
    const { page = 1, pageSize = 20, q, published } = query
    const match = { contains: q, mode: 'insensitive' as const }
    const where: Prisma.ResumeWhereInput = {
      workspace: { user: { deletedAt: null } },
      draft: { isNot: null },
      ...(published === undefined ? {} : { publishedAt: published ? { not: null } : null }),
      ...(q
        ? { OR: [{ name: match }, { workspace: { user: { OR: [{ username: match }, { nickname: match }] } } }] }
        : {}),
    }
    const [rows, total] = await this.prisma.$transaction(
      [
        this.prisma.resume.findMany({
          where,
          skip: (page - 1) * pageSize,
          take: pageSize,
          orderBy: [{ draft: { updatedAt: 'desc' } }, { id: 'desc' }],
          select: {
            id: true,
            name: true,
            locale: true,
            isDefault: true,
            indexable: true,
            publishedAt: true,
            draft: { select: { revision: true, updatedAt: true } },
            workspace: {
              select: {
                user: {
                  select: { username: true, nickname: true, roles: { select: { role: { select: { key: true } } } } },
                },
              },
            },
          },
        }),
        this.prisma.resume.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    )
    const items: ManagedResumePage['items'] = []
    for (const row of rows) {
      const {
        draft,
        workspace: { user },
        publishedAt,
        ...summary
      } = row
      if (!draft) continue
      items.push({
        ...summary,
        revision: draft.revision,
        updatedAt: draft.updatedAt.toISOString(),
        publishedAt: publishedAt?.toISOString() ?? null,
        ownerName: user.username ?? user.nickname ?? '未命名账号',
        ownerRoles: user.roles.map(item => item.role.key).sort(),
      })
    }
    return { page, pageSize, total, items }
  }

  /**
   * 使用同一快照统计风格和发布数、选出最近五份简历，只读取最近一份的文档。
   * 工作区由恢复身份确定。JSON 路径为固定常量，账号 ID 通过 Prisma 参数绑定。
   */
  async overview(currentUser: AuthUser): Promise<ResumeOverview> {
    const site = resumeAccess(currentUser).manageAll
    const workspace = site ? Prisma.empty : Prisma.sql`AND r.workspace_user_id = ${currentUser.userId}`
    return this.prisma.$transaction(
      async tx => {
        const groups = await tx.$queryRaw<{ style: string | null; total: number; published: number }[]>`
        SELECT d.document #>> '{display,style,id}' AS style, count(*)::int AS total,
               count(r.published_at)::int AS published
        FROM resumes r
        JOIN resume_drafts d ON d.resume_id = r.id
        JOIN users u ON u.id = r.workspace_user_id
        WHERE u."deletedAt" IS NULL ${workspace}
        GROUP BY 1
      `
        const styles: ResumeOverview['styles'] = { minimal: 0, standard: 0, pro: 0, other: 0 }
        let total = 0
        let published = 0
        for (const group of groups) {
          const { style } = group
          styles[style === 'minimal' || style === 'standard' || style === 'pro' ? style : 'other'] += group.total
          total += group.total
          published += group.published
        }
        const drafts = await tx.resumeDraft.findMany({
          where: { resume: resumeScope(currentUser) },
          orderBy: [{ updatedAt: 'desc' }, { resumeId: 'desc' }],
          take: 5,
          select: {
            revision: true,
            updatedAt: true,
            resume: {
              select: { id: true, name: true, locale: true, indexable: true, isDefault: true, publishedAt: true },
            },
          },
        })
        const recent = drafts.map(({ resume, revision, updatedAt }) => ({
          ...resume,
          revision,
          updatedAt: updatedAt.toISOString(),
          publishedAt: resume.publishedAt?.toISOString() ?? null,
        }))
        const latest =
          recent[0] &&
          (await tx.resumeDraft.findUnique({ where: { resumeId: recent[0].id }, select: { document: true } }))
        return {
          scope: site ? 'site' : 'mine',
          total,
          published,
          styles,
          recent,
          career: latest ? careerSummary(latest.document) : null,
        }
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
}
