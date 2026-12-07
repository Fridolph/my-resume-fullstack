import { describe, expect, it } from 'vitest'
import { resumeIndexingSchema } from '../dto/resume-indexing.schema'
import { ResumeService } from '../resume.service'
import type { AuthUser } from '../../common/http-context'

describe('独立收录设置', () => {
  it('只接受明确布尔值且拒绝额外字段', () => {
    for (const indexable of [true, false]) {
      expect(resumeIndexingSchema.parse({ indexable })).toEqual({ indexable })
    }
    for (const input of [{}, null, { indexable: 'false' }, { indexable: null }, { indexable: true, published: true }]) {
      expect(resumeIndexingSchema.safeParse(input).success).toBe(false)
    }
  })

  it('角色与权限缺一不可，拒绝发生在数据库访问之前', async () => {
    const service = new ResumeService(
      {} as ConstructorParameters<typeof ResumeService>[0],
      {} as ConstructorParameters<typeof ResumeService>[1],
    )
    for (const user of [
      { roleKeys: ['user'], permissionKeys: ['Resume.Sections:edit'] },
      { roleKeys: ['admin'], permissionKeys: [] },
      { roleKeys: ['super_admin'], permissionKeys: [] },
    ]) {
      await expect(service.setIndexing(1, true, user as AuthUser)).rejects.toMatchObject({ status: 403 })
    }
  })
})
