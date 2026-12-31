import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { PrismaClient } from '../dist/generated/prisma/client.js'
import { PrismaPg } from '@prisma/adapter-pg'
import { resumeOverviewSchema, publishedResumeSchema, defaultResumePdfConfig } from '@rs/common'
import { hashPassword } from '../dist/common/password.js'
import { ROLE_PERMISSION_PRESETS } from '../dist/auth/permission-keys.js'

const connectionString = process.env.RESUME_TEST_DATABASE_URL
const base = process.env.RESUME_TEST_API_BASE
assert.equal(connectionString, 'postgresql://resume_access@127.0.0.1:55486/postgres')
assert.equal(base, 'http://127.0.0.1:44686/api')
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
let checked = 0

async function call(actor, method, path, status, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(actor ? { authorization: 'Bearer ' + actor.token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10000),
  })
  const value = await res.json()
  assert.equal(
    res.status,
    status,
    method + ' ' + path + ' ' + (value.errorCode ?? '') + ' ' + res.status + ' expected ' + status,
  )
  assert.equal(value.code, res.ok ? 200 : status)
  if (!res.ok) assert.equal(value.data, null)
  checked++
  return res.ok ? value.data : value.errorCode
}

try {
  assert.equal(await db.user.count(), 0, '需要空白隔离库')
  const password = randomBytes(14).toString('base64url')
  for (const [key, permissions] of Object.entries(ROLE_PERMISSION_PRESETS)) {
    await db.role.create({
      data: {
        key,
        name: key,
        permissions: {
          create: permissions.map(permission => ({
            permission: { connectOrCreate: { where: { key: permission }, create: { key: permission } } },
          })),
        },
      },
    })
  }
  await db.user.create({
    data: {
      username: 'owner',
      passwordHash: await hashPassword(password),
      roles: { create: { role: { connect: { key: 'super_admin' } } } },
    },
  })
  const login = account => call(null, 'POST', '/auth/login', 200, { account, password })
  const owner = await login('owner')
  await call(null, 'GET', '/audit-logs', 401)
  await call(owner, 'GET', '/audit-logs', 200)
  const accounts = {}
  for (const [username, roleKey] of [
    ['first', 'admin'],
    ['second', 'admin'],
    ['viewer', 'guest'],
  ]) {
    await call(owner, 'POST', '/user', 201, { username, password, roleKey })
    accounts[username] = await login(username)
    await call(accounts[username], 'GET', '/audit-logs', 403)
  }
  const { first, second, viewer } = accounts
  assert.deepEqual(viewer.permissionKeys, [...ROLE_PERMISSION_PRESETS.guest].sort())
  await call(viewer, 'GET', '/user/me', 200)
  await call(viewer, 'GET', '/resume', 200)
  await call(viewer, 'GET', '/resume/pdf-preset', 200)
  await call(viewer, 'PATCH', '/user/me', 403, { nickname: '不能修改' })
  await call(viewer, 'PATCH', '/user/' + viewer.userId, 403, { nickname: '不能修改' })
  await call(viewer, 'PATCH', '/user/' + viewer.userId + '/password', 403, {
    oldPassword: password,
    newPassword: 'GuestChanged',
  })
  await call(viewer, 'POST', '/upload/files', 403)
  await call(first, 'POST', '/user', 403, { username: 'another', password })
  await call(owner, 'PATCH', '/user/' + viewer.userId + '/roles', 400, { roleKeys: ['admin', 'guest'] })
  const draftInput = name => ({
    name,
    locale: 'zh',
    document: { content: { sections: [{ type: 'profile', data: { name: '测试作者', availability: '开放交流' } }] } },
  })
  const draft = await call(first, 'POST', '/resume', 201, draftInput('前端开发'))
  const id = draft.resume.id
  const path = '/resume/' + id
  await call(second, 'GET', path + '/draft', 404)
  await call(second, 'DELETE', path, 404)
  assert.equal(await call(first, 'PATCH', path + '/default', 400), 'Resume.Publish:required')
  await call(first, 'PATCH', path + '/publish', 200, { published: true })
  await call(first, 'PATCH', path + '/default', 200)
  await call(null, 'GET', '/resume/public/' + id, 200)
  // 清单过滤与分享记录无关。普通管理员不得凭清单修改其他账号的简历。
  const overview = async actor => resumeOverviewSchema.parse(await call(actor, 'GET', '/resume/overview', 200))
  await call(null, 'GET', '/resume/overview', 401)
  const empty = await overview(viewer)
  assert.equal(empty.total, 0)
  assert.equal(empty.scope, 'mine')
  assert.equal(empty.career, null)
  assert.equal((await overview(first)).career.availability, '开放交流')
  const catalog = '/resume/published'
  await call(null, 'GET', catalog, 401)
  await call(viewer, 'GET', catalog, 403)
  await call(first, 'GET', catalog + '?published=false', 400)
  await call(first, 'GET', catalog + '?pageSize=101', 400)
  const other = await call(second, 'POST', '/resume', 201, draftInput('后端开发'))
  const privateDraft = await call(first, 'POST', '/resume', 201, draftInput('自己的草稿'))
  assert.equal((await call(owner, 'GET', catalog, 200)).total, 1)
  const otherPath = '/resume/' + other.resume.id
  await call(second, 'PATCH', otherPath + '/publish', 200, { published: true })
  const list = await call(first, 'GET', catalog + '?pageSize=1', 200)
  assert.equal(list.total, 2)
  assert.equal(list.items.length, 1)
  assert.equal(publishedResumeSchema.parse(list.items[0]).ownedByMe, false)
  const own = await call(first, 'GET', catalog + '?page=2&pageSize=1', 200)
  assert.equal(publishedResumeSchema.parse(own.items[0]).ownedByMe, true)
  assert.equal(own.items[0].id, id)
  assert.equal((await call(second, 'GET', catalog + '?q=' + encodeURIComponent('前端'), 200)).total, 1)
  await call(second, 'PATCH', path + '/publish', 404, { published: false })
  await call(second, 'PATCH', path + '/default', 404)
  await call(second, 'GET', '/resume/' + privateDraft.resume.id + '/draft', 404)
  // 超管个人列表仍只列本人。跨账号路径保留目标归属，所有审计与修改人取真实操作者。
  const managed = '/resume/managed'
  await call(null, 'GET', managed, 401)
  await call(first, 'GET', managed, 403)
  await call(viewer, 'GET', managed, 403)
  assert.equal((await call(owner, 'GET', '/resume', 200)).total, 0)
  const all = await overview(owner)
  assert.equal(all.scope, 'site')
  assert.equal(all.total, 3)
  assert.equal(all.published, 2)
  assert.equal((await overview(first)).total, 2)
  assert.equal((await overview(second)).published, 1)
  const site = await call(owner, 'GET', managed, 200)
  assert.equal(site.total, 3)
  assert.ok(site.items.every(item => item.ownerRoles.includes('admin') && !('document' in item)))
  const one = await call(owner, 'GET', managed + '?published=false&q=first', 200)
  assert.equal(one.total, 1)
  const managedPath = '/resume/' + privateDraft.resume.id
  const found = await call(owner, 'GET', managedPath + '/draft', 200)
  await call(owner, 'PATCH', managedPath, 200, { name: '已校对' })
  const revisionBody = { document: found.document, expectedRevision: found.revision }
  const saved = await call(owner, 'PUT', managedPath + '/draft', 200, revisionBody)
  assert.equal(saved.revision, found.revision + 1)
  await call(first, 'PUT', managedPath + '/draft', 409, revisionBody)
  await call(owner, 'PATCH', managedPath + '/display', 200, { display: found.document.display })
  await call(owner, 'GET', managedPath + '/pdf-config', 200)
  const meta = await db.resume.findUniqueOrThrow({ where: { id: privateDraft.resume.id }, include: { draft: true } })
  assert.equal(meta.workspaceUserId, first.userId)
  assert.equal(meta.draft.updatedBy, owner.userId)
  await call(owner, 'PATCH', managedPath + '/publish', 200, { published: true })
  await call(owner, 'PATCH', otherPath + '/default', 200)
  await Promise.all([call(owner, 'PATCH', managedPath + '/default', 200), call(first, 'PATCH', path + '/default', 200)])
  assert.equal(await db.resume.count({ where: { workspaceUserId: first.userId, isDefault: true } }), 1)
  await call(owner, 'PATCH', managedPath + '/default', 200)
  assert.equal((await call(first, 'GET', '/resume/default', 200)).resume.id, privateDraft.resume.id)
  assert.equal((await call(second, 'GET', '/resume/default', 200)).resume.id, other.resume.id)
  await call(owner, 'DELETE', managedPath, 200)
  await call(first, 'GET', managedPath + '/draft', 404)
  assert.equal(
    await db.auditLog.count({
      where: { action: 'resume.delete', actorId: owner.userId, resourceId: String(privateDraft.resume.id) },
    }),
    1,
  )
  await call(first, 'PATCH', path + '/default', 200)
  const link = await call(first, 'POST', path + '/shares', 201, { expiresIn: '7d' })
  await call(second, 'GET', '/shares/' + link.id, 404)
  await call(second, 'DELETE', '/shares/' + link.id, 404)
  await call(owner, 'GET', '/shares/' + link.id, 200)
  const before = await db.auditLog.count()
  const pdf = { config: defaultResumePdfConfig(), expectedConfig: null }
  const input = { expectedRevision: draft.revision, document: draft.document }
  for (const [method, url, body] of [
    ['POST', '/resume', draftInput('未授权')],
    ['PATCH', path, { name: '未授权' }],
    ['PUT', path + '/draft', input],
    ['DELETE', path],
    ['PATCH', path + '/default'],
    ['PATCH', path + '/publish', { published: false }],
    ['PATCH', path + '/indexing', { indexable: true }],
    ['PATCH', path + '/display', { display: draft.document.display }],
    ['PATCH', '/resume/pdf-preset', pdf],
    ['PATCH', path + '/pdf-config', pdf],
    ['GET', '/shares'],
    ['GET', '/shares/' + link.id],
    ['DELETE', '/shares/' + link.id],
    ['PATCH', '/shares/' + link.id, { note: '未授权' }],
    ['POST', path + '/shares', { expiresIn: '3d' }],
    ['DELETE', path + '/shares/' + link.id],
  ])
    await call(viewer, method, url, 403, body)
  assert.equal(await db.auditLog.count(), before)
  assert.equal(await db.uploadedFile.count(), 0)
  await call(first, 'PATCH', path + '/publish', 200, { published: false })
  assert.equal((await call(first, 'GET', catalog, 200)).total, 1)
  const row = await db.resume.findUniqueOrThrow({ where: { id } })
  assert.equal(row.isDefault, false)
  assert.equal(row.publishedAt, null)
  assert.ok((await db.shareLink.findUniqueOrThrow({ where: { id: link.id } })).revokedAt)
  await call(first, 'DELETE', path, 200)
  await call(owner, 'PATCH', '/user/' + second.userId + '/roles', 200, { roleKeys: ['guest'] })
  await call(second, 'POST', '/resume', 403, draftInput('已撤权'))
  await call(owner, 'POST', '/user/' + second.userId + '/force-logout', 201)
  await call(second, 'GET', '/auth/info', 401)
  await call(owner, 'DELETE', '/user/' + second.userId, 200)
  assert.equal((await call(first, 'GET', catalog, 200)).total, 0)
  assert.equal((await call(owner, 'GET', managed, 200)).total, 0)
  await call(owner, 'GET', otherPath + '/draft', 404)
  // 超过最近列表容量也要统计所有有效记录，并排除已软删除账号。
  for (let i = 0; i < 6; i++) {
    const example = draftInput('工作台' + i)
    example.document.display = { style: { id: i === 0 ? 'pro' : 'standard' } }
    await call(first, 'POST', '/resume', 201, example)
  }
  const dashboard = await overview(owner)
  assert.equal(dashboard.recent.length, 5)
  assert.equal(dashboard.total, 6)
  assert.equal(dashboard.published, 0)
  assert.deepEqual(dashboard.styles, { minimal: 0, standard: 5, pro: 1, other: 0 })
  assert.equal((await overview(viewer)).total, 0)
  console.log('隔离角色与简历链路通过，HTTP 请求数', checked)
} finally {
  await db.$disconnect()
}
