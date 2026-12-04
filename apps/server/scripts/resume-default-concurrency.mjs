import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { PrismaClient } from '../dist/generated/prisma/client.js'
import { PrismaPg } from '@prisma/adapter-pg'
import { buildResumeDocument } from '@rs/common'
import { ResumeService } from '../dist/resume/resume.service.js'
import { AuditService } from '../dist/audit/audit.service.js'
import { hashPassword } from '../dist/common/password.js'

const databaseUrl = process.env.RESUME_TEST_DATABASE_URL
assert.equal(databaseUrl, 'postgresql://resume_default_test@127.0.0.1:55435/postgres', '只允许指定的临时测试库')
const base = process.env.RESUME_TEST_API_BASE
assert.equal(base, 'http://127.0.0.1:4061/api', '只允许指定的临时 API')
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
const audit = new AuditService(prisma)
const service = new ResumeService(prisma, audit)
const reproduce = process.argv.includes('--reproduce-before-fix')
const password = 'Default-65-Test!'

function deferred() {
  let resolve
  const promise = new Promise(done => {
    resolve = done
  })
  return { promise, resolve }
}

async function bounded(promise, label) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`超时：${label}`)), 8000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function instrument(after) {
  return new ResumeService(
    {
      $transaction: (action, options) =>
        prisma.$transaction(
          transaction =>
            action(
              new Proxy(transaction, {
                get(target, key) {
                  if (key === 'resume')
                    return new Proxy(target.resume, {
                      get(delegate, method) {
                        const operation = delegate[method]
                        if (typeof operation !== 'function') return operation
                        return async (...args) => {
                          const result = await operation.apply(delegate, args)
                          await after(method, args[0], result)
                          return result
                        }
                      },
                    })
                  const value = target[key]
                  return typeof value === 'function' ? value.bind(target) : value
                },
              }),
            ),
          { ...options, timeout: 15000 },
        ),
    },
    audit,
  )
}

async function request(path, token, method = 'GET', body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { status: response.status, body: await response.json() }
}

async function login(username) {
  const response = await request('/auth/login', undefined, 'POST', { account: username, password })
  assert.equal(response.status, 200)
  return response.body.data.token
}

async function waitForBlocked() {
  for (let attempt = 0; attempt < 250; attempt++) {
    const rows = await prisma.$queryRaw`
        SELECT pid FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock' AND query LIKE '%resume_workspaces%'
      `
    if (rows.length) return
    await delay(20)
  }
  throw new Error('同作者请求没有等待工作区行锁')
}

try {
  const isolation = await prisma.$queryRaw`SHOW transaction_isolation`
  assert.equal(isolation[0].transaction_isolation, 'read committed')
  const hash = await hashPassword(password)
  const adminRole = await prisma.role.create({ data: { key: 'admin', name: '隔离测试管理员' } })
  const userRole = await prisma.role.create({ data: { key: 'user', name: '隔离测试用户' } })
  const permission = await prisma.permission.create({ data: { key: 'Resume.Sections:edit' } })
  await prisma.rolePermission.create({ data: { roleId: adminRole.id, permissionId: permission.id } })
  const owner = await prisma.user.create({
    data: {
      username: 'default65_owner',
      nickname: '作者65',
      passwordHash: hash,
      roles: { create: { roleId: adminRole.id } },
      resumeWorkspace: { create: {} },
    },
  })
  const other = await prisma.user.create({
    data: {
      username: 'default65_other',
      nickname: '另一作者65',
      passwordHash: hash,
      roles: { create: { roleId: adminRole.id } },
      resumeWorkspace: { create: {} },
    },
  })
  await prisma.user.create({
    data: {
      username: 'default65_reader',
      nickname: '只读65',
      passwordHash: hash,
      roles: { create: { roleId: userRole.id } },
    },
  })
  const actor = {
    userId: owner.id,
    nickname: owner.nickname,
    roleKeys: ['admin'],
    permissionKeys: ['Resume.Sections:edit'],
  }
  const otherActor = { ...actor, userId: other.id, nickname: other.nickname }
  const document = buildResumeDocument({ content: { sections: [{ type: 'profile', data: { name: '并发测试65' } }] } })
  const create = userId =>
    prisma.resume.create({
      data: {
        name: '测试简历65',
        locale: 'zh',
        workspaceUserId: userId,
        publishedAt: new Date(),
        draft: { create: { schemaVersion: 1, document, updatedBy: userId } },
      },
    })
  let first
  let second
  const otherResume = await create(other.id)
  await service.setDefault(otherResume.id, otherActor)

  async function reset() {
    await prisma.resume.deleteMany({ where: { workspaceUserId: owner.id } })
    first = await create(owner.id)
    second = await create(owner.id)
  }

  async function assertInvariant() {
    const rows = await prisma.resume.findMany({ where: { workspaceUserId: owner.id } })
    assert.ok(rows.filter(row => row.isDefault).length <= 1)
    assert.ok(rows.every(row => !row.isDefault || row.publishedAt !== null))
    assert.equal((await prisma.resume.findUniqueOrThrow({ where: { id: otherResume.id } })).isDefault, true)
  }

  if (reproduce) {
    await reset()
    const cleared = deferred()
    let arrived = 0
    const racing = instrument(async method => {
      if (method !== 'updateMany') return
      if (++arrived === 2) cleared.resolve()
      await bounded(cleared.promise, '旧实现两个事务都清过默认')
    })
    await Promise.all([racing.setDefault(first.id, actor), racing.setDefault(second.id, actor)])
    assert.equal(await prisma.resume.count({ where: { workspaceUserId: owner.id, isDefault: true } }), 2)
    console.log('REPRODUCED: 旧 Service 双设默认在真实 PostgreSQL 留下两份默认')

    await reset()
    const read = deferred()
    const release = deferred()
    const stale = instrument(async method => {
      if (method !== 'findFirst') return
      read.resolve()
      await bounded(release.promise, '取消发布旧读取释放')
    })
    const unpublish = stale.setPublished(first.id, false, actor)
    await bounded(read.promise, '取消发布读取旧 isDefault=false')
    await service.setDefault(first.id, actor)
    release.resolve()
    await unpublish
    const broken = await prisma.resume.findUniqueOrThrow({ where: { id: first.id } })
    assert.equal(broken.isDefault, true)
    assert.equal(broken.publishedAt, null)
    console.log('REPRODUCED: 旧 Service 取消发布交错后留下未发布默认')
  } else {
    const alternate = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
      transactionOptions: { isolationLevel: 'RepeatableRead' },
    })
    try {
      const measured = new ResumeService(
        {
          $transaction: (action, options) =>
            alternate.$transaction(async transaction => {
              const actual = await transaction.$queryRaw`SHOW transaction_isolation`
              assert.equal(actual[0].transaction_isolation, 'read committed')
              return action(transaction)
            }, options),
        },
        audit,
      )
      await reset()
      await measured.setDefault(first.id, actor)
      await measured.setPublished(first.id, false, actor)
      await measured.remove(first.id, actor)
      console.log('PASS: 三条 Service 事务覆盖客户端 RepeatableRead 默认值，实际使用 ReadCommitted')
    } finally {
      await alternate.$disconnect()
    }
    await reset()
    const locked = deferred()
    const releaseLock = deferred()
    const holder = prisma.$transaction(
      async transaction => {
        await transaction.$queryRaw`SELECT user_id FROM resume_workspaces WHERE user_id = ${owner.id} FOR UPDATE`
        locked.resolve()
        await bounded(releaseLock.promise, '释放工作区测试锁')
      },
      { timeout: 15000 },
    )
    await locked.promise
    const pending = service.setDefault(first.id, actor)
    try {
      await waitForBlocked()
      await bounded(service.setDefault(otherResume.id, otherActor), '另一作者不应等待本人的锁')
    } finally {
      releaseLock.resolve()
      await holder
    }
    await pending
    console.log('PASS: 实际工作区锁等待、跨作者独立执行')

    const pairs = [
      ['default/default', () => ['setDefault', first.id, actor], () => ['setDefault', second.id, actor], undefined],
      [
        'default/unpublish',
        () => ['setDefault', first.id, actor],
        () => ['setPublished', first.id, false, actor],
        undefined,
      ],
      ['unpublish/default', () => ['setPublished', first.id, false, actor], () => ['setDefault', first.id, actor], 400],
      ['default/delete', () => ['setDefault', first.id, actor], () => ['remove', first.id, actor], undefined],
      ['delete/default', () => ['remove', first.id, actor], () => ['setDefault', first.id, actor], 404],
    ]
    for (const [label, leading, trailing, expectedError] of pairs) {
      await reset()
      const read = deferred()
      const release = deferred()
      let paused = false
      const gated = instrument(async method => {
        if (method !== 'findFirst' || paused) return
        paused = true
        read.resolve()
        await bounded(release.promise, label)
      })
      const [leadingMethod, ...leadingArgs] = leading()
      const firstOperation = gated[leadingMethod](...leadingArgs)
      await bounded(read.promise, `${label} 锁后读取`)
      const [trailingMethod, ...trailingArgs] = trailing()
      const secondOperation = service[trailingMethod](...trailingArgs).then(
        value => ({ value }),
        error => ({ error }),
      )
      try {
        await waitForBlocked()
      } finally {
        release.resolve()
      }
      await firstOperation
      const result = await secondOperation
      if (expectedError) assert.equal(result.error?.getStatus(), expectedError)
      else assert.equal(result.error, undefined)
      await assertInvariant()
      if (label === 'default/default')
        assert.equal((await prisma.resume.findUniqueOrThrow({ where: { id: second.id } })).isDefault, true)
      if (label.includes('unpublish')) {
        const row = await prisma.resume.findUniqueOrThrow({ where: { id: first.id } })
        assert.equal(row.publishedAt, null)
        assert.equal(row.isDefault, false)
      }
      if (label.includes('delete')) assert.equal(await prisma.resume.findUnique({ where: { id: first.id } }), null)
      console.log(`PASS: 真库确定性交错 ${label}`)
    }

    for (const method of ['setDefault', 'setPublished', 'remove']) {
      await reset()
      await service.setDefault(second.id, actor)
      await prisma.shareLink.create({
        data: {
          token: `synthetic-${method}`,
          resumeId: second.id,
          createdBy: owner.id,
          expiresAt: new Date(Date.now() + 60000),
        },
      })
      const before = await prisma.resume.findMany({ where: { workspaceUserId: owner.id }, orderBy: { id: 'asc' } })
      const beforeDrafts = await prisma.resumeDraft.findMany({
        where: { resume: { workspaceUserId: owner.id } },
        orderBy: { id: 'asc' },
      })
      const beforeLinks = await prisma.shareLink.findMany({ where: { resume: { workspaceUserId: owner.id } } })
      const beforeAudit = await prisma.auditLog.count()
      const failAudit = new Proxy(audit, {
        get(target, key) {
          const original = target[key]
          return typeof original === 'function'
            ? async (...args) => {
                await original.apply(target, args)
                throw new Error('synthetic audit failure')
              }
            : original
        },
      })
      const failing = new ResumeService(prisma, failAudit)
      const operation =
        method === 'setDefault'
          ? failing.setDefault(first.id, actor)
          : method === 'setPublished'
            ? failing.setPublished(second.id, false, actor)
            : failing.remove(second.id, actor)
      await assert.rejects(operation, /synthetic audit failure/)
      assert.deepEqual(
        await prisma.resume.findMany({ where: { workspaceUserId: owner.id }, orderBy: { id: 'asc' } }),
        before,
      )
      assert.deepEqual(
        await prisma.resumeDraft.findMany({ where: { resume: { workspaceUserId: owner.id } }, orderBy: { id: 'asc' } }),
        beforeDrafts,
      )
      assert.deepEqual(
        await prisma.shareLink.findMany({ where: { resume: { workspaceUserId: owner.id } } }),
        beforeLinks,
      )
      assert.equal(await prisma.auditLog.count(), beforeAudit)
      await service.setDefault(first.id, actor)
      await assertInvariant()
      console.log(`PASS: ${method} 业务与审计真实回滚，锁释放`)
    }

    await reset()
    const token = await login(owner.username)
    const reader = await login('default65_reader')
    assert.equal((await request(`/resume/${first.id}/default`, undefined, 'PATCH')).status, 401)
    assert.equal((await request(`/resume/${first.id}/default`, reader, 'PATCH')).status, 403)
    assert.equal((await request(`/resume/${otherResume.id}/default`, token, 'PATCH')).status, 404)
    assert.equal((await request('/resume/invalid/default', token, 'PATCH')).status, 400)
    const defaults = await Promise.all([
      request(`/resume/${first.id}/default`, token, 'PATCH'),
      request(`/resume/${second.id}/default`, token, 'PATCH'),
    ])
    for (const result of defaults) {
      assert.equal(result.status, 200)
      assert.ok([first.id, second.id].includes(result.body.data.id))
    }
    await assertInvariant()
    const mixed = await Promise.all([
      request(`/resume/${first.id}/default`, token, 'PATCH'),
      request(`/resume/${first.id}/publish`, token, 'PATCH', { published: false }),
    ])
    assert.ok([200, 400].includes(mixed[0].status))
    assert.equal(mixed[1].status, 200)
    assert.equal((await request(`/resume/${first.id}/default`, token, 'PATCH')).status, 400)
    await assertInvariant()
    const deleted = await Promise.all([
      request(`/resume/${second.id}/default`, token, 'PATCH'),
      request(`/resume/${second.id}`, token, 'DELETE'),
    ])
    assert.ok([200, 404].includes(deleted[0].status))
    assert.equal(deleted[1].status, 200)
    await assertInvariant()
    console.log('PASS: 真实 HTTP 登录/401/403/404/400/并发设置/取消发布/删除')
  }
} finally {
  await prisma.$disconnect()
}
