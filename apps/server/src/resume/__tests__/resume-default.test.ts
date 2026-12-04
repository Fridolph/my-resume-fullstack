import assert from 'node:assert/strict'
import { test } from 'vitest'
import { ResumeService } from '../resume.service'
import type { AuthUser } from '../../common/http-context'

const actor = {
  userId: 'author-65',
  roleKeys: ['admin'],
  permissionKeys: ['Resume.Sections:edit'],
} as AuthUser
type Operation = 'setDefault' | 'setPublished' | 'remove'

function invoke(service: ResumeService, operation: Operation, identity = actor) {
  return operation === 'setPublished' ? service.setPublished(65, false, identity) : service[operation](65, identity)
}

function fixture({ workspace = true, found = true } = {}) {
  const steps: string[] = []
  const transaction = {
    $queryRaw: async (query: TemplateStringsArray, ...values: unknown[]) => {
      steps.push('lock')
      assert.match(query.join('?'), /SELECT user_id FROM resume_workspaces WHERE user_id = \? FOR UPDATE/)
      assert.deepEqual(values, [actor.userId])
      return workspace ? [{ user_id: actor.userId }] : []
    },
    resume: {
      findFirst: async (input: { where: { id?: number; workspaceUserId?: string; workspace?: unknown } }) => {
        steps.push('read')
        assert.equal(steps[0], 'lock')
        assert.equal(input.where.workspaceUserId, actor.userId)
        if (input.where.id === 65) {
          assert.deepEqual(input.where.workspace, { user: { deletedAt: null } })
          return found ? { id: 65, name: '简历', publishedAt: new Date(), isDefault: true } : null
        }
        return null
      },
      updateMany: async () => {
        steps.push('write')
        return { count: 1 }
      },
      update: async () => {
        steps.push('write')
        return { id: 65, publishedAt: null }
      },
      deleteMany: async () => {
        steps.push('write')
        return { count: 1 }
      },
    },
    shareLink: {
      updateMany: async () => {
        steps.push('revoke')
        return { count: 1 }
      },
    },
  }
  const record = async (usedTransaction: unknown) => {
    assert.equal(usedTransaction, transaction)
    steps.push('audit')
  }
  const prisma = {
    $transaction: async (action: (value: unknown) => unknown, options: unknown) => {
      assert.deepEqual(options, { isolationLevel: 'ReadCommitted' })
      return action(transaction)
    },
  }
  const audit = { recordResumeSetDefault: record, recordResumeSetPublished: record, recordResumeDeletion: record }
  const service = new ResumeService(
    prisma as unknown as ConstructorParameters<typeof ResumeService>[0],
    audit as unknown as ConstructorParameters<typeof ResumeService>[1],
  )
  return { service, steps }
}

for (const operation of ['setDefault', 'setPublished', 'remove'] as const) {
  test(`${operation} 先锁本人工作区，再读取本人有效资源，最后同事务审计`, async () => {
    const { service, steps } = fixture()
    await invoke(service, operation)
    assert.deepEqual(steps.slice(0, 2), ['lock', 'read'])
    assert.equal(steps.at(-1), 'audit')
    assert.ok(steps.includes('write'))
  })

  test(`${operation} 工作区缺失时 404，不读取或写入目标`, async () => {
    const { service, steps } = fixture({ workspace: false })
    await assert.rejects(invoke(service, operation), (error: { getStatus(): number }) => error.getStatus() === 404)
    assert.deepEqual(steps, ['lock'])
  })

  test(`${operation} 锁后查不到本人目标时 404，不写入或审计`, async () => {
    const { service, steps } = fixture({ found: false })
    await assert.rejects(invoke(service, operation), (error: { getStatus(): number }) => error.getStatus() === 404)
    assert.deepEqual(steps, ['lock', 'read'])
  })

  test(`${operation} 无角色或权限时在获取数据库锁之前拒绝`, async () => {
    for (const invalid of [
      { ...actor, roleKeys: ['user'] },
      { ...actor, permissionKeys: [] },
    ]) {
      const { service, steps } = fixture()
      await assert.rejects(
        invoke(service, operation, invalid),
        (error: { getStatus(): number }) => error.getStatus() === 403,
      )
      assert.deepEqual(steps, [])
    }
  })
}
