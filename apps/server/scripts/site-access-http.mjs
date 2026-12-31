import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { PrismaClient } from '../dist/generated/prisma/client.js'
import { PrismaPg } from '@prisma/adapter-pg'
import { defaultResumePdfConfig } from '@rs/common'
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
    body: body === undefined ? undefined : JSON.stringify(body),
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
  const link = await call(first, 'POST', path + '/shares', 201, { expiresIn: '7d' })
  await call(second, 'GET', '/shares/' + link.id, 404)
  await call(second, 'DELETE', '/shares/' + link.id, 404)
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
  console.log('隔离角色与简历链路通过，HTTP 请求数', checked)
} finally {
  await db.$disconnect()
}
