import assert from 'node:assert/strict'
import { ConfigService } from '@nestjs/config'
import { buildResumeDocument, type ResumeDocument } from '@rs/common'
import { test } from 'vitest'
import type { AuthUser } from '../../common/http-context'
import { ResumeService } from '../resume.service'

const author = {
  userId: 'publication-author',
  roleKeys: ['admin'],
  permissionKeys: ['Resume.Sections:edit'],
} as AuthUser

function publicationFixture() {
  const document = buildResumeDocument({
    content: { sections: [{ type: 'profile', data: { name: '保存前' } }] },
  })
  let draft = {
    resumeId: 67,
    resume: { id: 67, name: '发布语义测试', locale: 'zh-CN', indexable: false },
    revision: 1,
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    document,
  }
  const prisma = {
    resume: {
      findFirst: async () => ({ id: 67 }),
      update: async () => ({ id: 67 }),
    },
    resumeDraft: {
      findUnique: async () => structuredClone(draft),
      findUniqueOrThrow: async () => structuredClone(draft),
      findFirst: async () => structuredClone(draft),
      findMany: async () => [structuredClone(draft)],
      updateMany: async (input: {
        where: { revision: number; document: { equals: ResumeDocument } }
        data: { document: ResumeDocument }
      }) => {
        if (input.where.revision !== draft.revision) return { count: 0 }
        assert.deepEqual(input.where.document.equals, draft.document)
        draft = {
          ...draft,
          document: structuredClone(input.data.document),
          revision: draft.revision + 1,
          updatedAt: new Date('2026-12-02T00:00:00Z'),
        }
        return { count: 1 }
      },
    },
    $transaction: async <Result>(action: (transaction: unknown) => Promise<Result>) => action(prisma),
  }
  const service = new ResumeService(
    prisma as unknown as ConstructorParameters<typeof ResumeService>[0],
    {} as ConstructorParameters<typeof ResumeService>[1],
    new ConfigService({ RESUME_SITE_OWNER_ID: author.userId }),
  )
  return { service }
}

test('已发布简历保存后，首页和指定公开读取使用新文档，旧响应保持原内容', async () => {
  const { service } = publicationFixture()
  const before = await service.findPublished(67)
  const nextDocument = structuredClone(before.document)
  const profile = nextDocument.content.sections.find(section => section.type === 'profile')
  assert.ok(profile)
  profile.data.name = '保存后'

  const saved = await service.saveDraft(67, { expectedRevision: before.revision, document: nextDocument }, author)
  assert.equal(saved.revision, before.revision + 1)
  assert.deepEqual(saved.document, nextDocument)

  for (const response of [await service.findPublished(67), await service.findPublishedDefault()]) {
    assert.equal(response.revision, saved.revision)
    assert.equal(response.updatedAt, saved.updatedAt)
    assert.deepEqual(response.document, saved.document)
  }
  const previousProfile = before.document.content.sections.find(section => section.type === 'profile')
  assert.ok(previousProfile)
  assert.equal(previousProfile.data.name, '保存前')
})

test('过时 revision 保存被拒后，后续公开读取仍是最近一次成功保存的内容', async () => {
  const { service } = publicationFixture()
  const before = await service.findPublished(67)
  const latestDocument = structuredClone(before.document)
  latestDocument.display.brand.title = '最新公开内容'
  const saved = await service.saveDraft(67, { expectedRevision: before.revision, document: latestDocument }, author)
  const staleDocument = structuredClone(before.document)
  staleDocument.display.brand.title = '不能覆盖的新输入'

  await assert.rejects(
    service.saveDraft(67, { expectedRevision: before.revision, document: staleDocument }, author),
    error => (error as { getStatus(): number }).getStatus() === 409,
  )
  for (const response of [await service.findPublished(67), await service.findPublishedDefault()]) {
    assert.equal(response.revision, saved.revision)
    assert.deepEqual(response.document, saved.document)
  }
})
