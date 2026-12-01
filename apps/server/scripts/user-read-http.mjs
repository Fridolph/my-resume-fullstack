import assert from 'node:assert/strict'
import { PrismaClient } from '../dist/generated/prisma/client.js'
import { PrismaPg } from '@prisma/adapter-pg'
import { hashPassword } from '../dist/common/password.js'

const databaseUrl = process.env.RESUME_TEST_DATABASE_URL
assert.ok(databaseUrl?.startsWith('postgresql://resume_user_read@127.0.0.1:55434/'), '仅允许指定的隔离数据库')
const base = process.env.RESUME_TEST_API_BASE ?? 'http://127.0.0.1:4060/api'
assert.equal(base, 'http://127.0.0.1:4060/api', '仅允许隔离本机服务')
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })

async function request(path, token, method = 'GET', body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { status: response.status, body: await response.json() }
}

async function login(username) {
  const result = await request('/auth/login', undefined, 'POST', { account: username, password: 'UserRead-62!' })
  assert.equal(result.status, 200, `${username} 登录失败`)
  assert.ok(result.body.data.token)
  return result.body.data.token
}

try {
  const passwordHash = await hashPassword('UserRead-62!')
  const roles = {}
  for (const key of ['admin', 'super_admin', 'user']) {
    roles[key] = await prisma.role.upsert({ where: { key }, create: { key, name: `隔离测试 ${key}` }, update: {} })
  }
  const viewPermission = await prisma.permission.upsert({
    where: { key: 'Settings.Users:view' },
    create: { key: 'Settings.Users:view' },
    update: {},
  })
  for (const key of ['admin', 'super_admin']) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: roles[key].id, permissionId: viewPermission.id } },
      create: { roleId: roles[key].id, permissionId: viewPermission.id },
      update: {},
    })
  }

  const users = {}
  for (const [username, roleKey, email, phone] of [
    ['read_admin', 'admin', 'admin@example.com', '+8613800000001'],
    ['read_super', 'super_admin', 'super@example.com', '+8613800000002'],
    ['read_user', 'user', 'user@example.com', '+8613800000003'],
    ['read_target', 'user', 'target@example.com', '+8613800000004'],
  ]) {
    users[username] = await prisma.user.upsert({
      where: { username },
      create: {
        username,
        nickname: username,
        email,
        phone,
        passwordHash,
        roles: { create: { roleId: roles[roleKey].id } },
      },
      update: { passwordHash, email, phone, deletedAt: null },
    })
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: users[username].id, roleId: roles[roleKey].id } },
      create: { userId: users[username].id, roleId: roles[roleKey].id },
      update: {},
    })
  }

  const adminToken = await login('read_admin')
  const superToken = await login('read_super')
  const userToken = await login('read_user')
  const targetId = users.read_target.id

  assert.equal((await request('/user')).status, 401)
  const adminList = await request('/user?page=1&pageSize=20&q=target', adminToken)
  assert.equal(adminList.status, 200)
  const adminTarget = adminList.body.data.items.find(item => item.id === targetId)
  assert.ok(adminTarget)
  assert.equal(adminTarget.email, 't***@example.com')
  assert.equal(adminTarget.phone, '+86****0004')

  const adminDetail = await request(`/user/${targetId}`, adminToken)
  assert.equal(adminDetail.status, 200)
  assert.equal(adminDetail.body.data.email, 'target@example.com')
  assert.equal(adminDetail.body.data.phone, '+8613800000004')

  const superList = await request('/user?page=1&pageSize=20&q=target@example.com', superToken)
  assert.equal(superList.status, 200)
  const superTarget = superList.body.data.items.find(item => item.id === targetId)
  assert.equal(superTarget.email, 'target@example.com')
  assert.equal(superTarget.phone, '+8613800000004')

  const me = await request('/user/me', userToken)
  assert.equal(me.status, 200)
  assert.equal(me.body.data.email, 'user@example.com')
  assert.equal(me.body.data.phone, '+8613800000003')

  const userForbidden = await request(`/user/${targetId}`, userToken)
  assert.equal(userForbidden.status, 403)
  assert.equal(userForbidden.body.errorCode, 'Users.User:viewForbidden')

  const missing = await request('/user/not-found', adminToken)
  assert.equal(missing.status, 404)
  assert.equal(missing.body.errorCode, 'Users.User:notFound')
  console.log('PASS: 用户查询授权 HTTP 矩阵（隔离 PostgreSQL）')
} finally {
  await prisma.$disconnect()
}
