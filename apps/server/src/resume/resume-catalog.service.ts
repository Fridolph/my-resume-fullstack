import { Injectable } from '@nestjs/common'
import type { ManagedResumePage, PublishedResumePage } from '@rs/common'
import type { AuthUser } from '../common/http-context'
import type { Prisma } from '../generated/prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { ManagedResumeListDto, PublishedResumeListDto } from './dto/resume-list.schema'

/** 只读目录不加载正文。分页、总数和投影共用同一可见范围。 */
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
}
