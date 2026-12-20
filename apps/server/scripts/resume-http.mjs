import assert from 'node:assert/strict'
import { PrismaClient } from '../dist/generated/prisma/client.js'
import { PrismaPg } from '@prisma/adapter-pg'
import { defaultResumePdfConfig } from '@rs/common'
import { hashPassword } from '../dist/common/password.js'
import { verifyDisplayOptions } from './resume-display-http.mjs'
// ⚠️ 这个 fixture **不在** `@rs/common` 的构建产物里（它的 tsconfig 只编 `src`），
// 所以必须指向 `.ts` 源文件，并由 `tsx` 直接运行本脚本（见 package.json 的 test:resume:http）。
// 之前写的是 `.mjs` —— 扩展名与产物都不对，脚本一启动就 import 失败。
import { resumeFixture } from '../../../packages/common/test/fixtures/resume.ts'

const databaseUrl = process.env.RESUME_TEST_DATABASE_URL
assert.ok(databaseUrl === 'postgresql://resume_test@127.0.0.1:55433/postgres', '仅允许指定的隔离数据库')
const base = process.env.RESUME_TEST_API_BASE ?? 'http://127.0.0.1:4059/api'
assert.ok(base === 'http://127.0.0.1:4059/api', '仅允许隔离本机服务')
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
let checkedRequests = 0

async function request(path, method, body, token) {
  const response = await fetch(`${base}${path}`, {
    method,
    signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const payload = await response.json()
  assert.equal(payload.code, response.ok ? 200 : response.status, `${method} ${path} 响应格式错误`)
  checkedRequests += 1
  return { status: response.status, body: payload }
}
try {
  assert.equal(await prisma.user.count(), 0, '回归需要已迁移的全新隔离库')
  const passwordHash = await hashPassword('ResumeTest-028!')
  const permission = await prisma.permission.upsert({
    where: { key: 'Resume.Sections:edit' },
    create: { key: 'Resume.Sections:edit' },
    update: {},
  })
  const editor = await prisma.role.upsert({
    where: { key: 'admin' },
    create: { key: 'admin', name: '测试管理员' },
    update: {},
  })
  const ordinary = await prisma.role.upsert({
    where: { key: 'user' },
    create: { key: 'user', name: '测试普通用户' },
    update: {},
  })
  await prisma.rolePermission.upsert({
    where: { roleId_permissionId: { roleId: editor.id, permissionId: permission.id } },
    create: { roleId: editor.id, permissionId: permission.id },
    update: {},
  })
  const displayPermission = await prisma.permission.create({ data: { key: 'Resume.Display:edit' } })
  await prisma.rolePermission.create({ data: { roleId: editor.id, permissionId: displayPermission.id } })
  for (const [username, role] of [
    ['resume_editor', editor],
    ['resume_other', editor],
    ['resume_reader', ordinary],
  ]) {
    await prisma.user.upsert({
      where: { username },
      create: { username, nickname: username, passwordHash, roles: { create: { roleId: role.id } } },
      update: { passwordHash },
    })
  }
  const login = async account => {
    const result = await request('/auth/login', 'POST', { account, password: 'ResumeTest-028!' })
    assert.equal(result.status, 200)
    assert.ok(result.body.data.token)
    assert.equal(JSON.stringify(result.body).includes('passwordHash'), false)
    return result.body.data.token
  }
  const token = await login('resume_editor')
  const otherToken = await login('resume_other')
  const readerToken = await login('resume_reader')
  assert.equal((await request('/resume/1/draft', 'GET')).status, 401)
  assert.equal(
    (await request('/auth/login', 'POST', { account: 'resume_editor', password: 'wrong-password' })).status,
    401,
  )
  assert.equal((await request('/auth/info', 'GET', null, token)).status, 200)
  const document = resumeFixture()
  const input = { name: '隔离测试', locale: 'zh', document }
  assert.equal((await request('/resume', 'POST', input, readerToken)).status, 403)
  const reader = await prisma.user.findUniqueOrThrow({ where: { username: 'resume_reader' } })
  await prisma.resumeWorkspace.upsert({ where: { userId: reader.id }, create: { userId: reader.id }, update: {} })
  const readerResume = await prisma.resume.create({
    data: {
      name: '只读草稿',
      locale: 'zh',
      workspaceUserId: reader.id,
      draft: { create: { document, schemaVersion: 1, updatedBy: reader.id } },
    },
  })
  assert.equal((await request(`/resume/${readerResume.id}/draft`, 'GET', null, readerToken)).status, 200)
  // 最小输入：只给姓名，服务端应补全为完整文档并固定 schemaVersion=1
  const minimal = await request(
    '/resume',
    'POST',
    {
      name: '最小输入',
      locale: 'zh',
      document: { content: { sections: [{ type: 'profile', data: { name: '最小求职者' } }] } },
    },
    token,
  )
  assert.equal(minimal.status, 201)
  assert.equal(minimal.body.data.document.schemaVersion, 1)
  assert.equal(minimal.body.data.document.content.sections[0].data.name, '最小求职者')
  assert.deepEqual(
    minimal.body.data.document.content.sections.map(section => section.type),
    ['profile', 'highlights', 'education', 'experience', 'projects', 'capabilities', 'evaluations'],
  )
  assert.deepEqual(
    minimal.body.data.document.display.sections.order,
    minimal.body.data.document.content.sections.map(section => section.id),
  )

  const created = await request('/resume', 'POST', input, token)
  assert.equal(created.status, 201)
  const id = created.body.data.resume.id
  assert.ok(Number.isInteger(id) && id > 0)
  assert.equal(created.body.data.revision, 1)
  const persistedDocument = created.body.data.document
  assert.deepEqual(
    persistedDocument.content.sections.slice(0, document.content.sections.length),
    document.content.sections,
  )
  assert.deepEqual(persistedDocument.display.pdf, defaultResumePdfConfig())
  assert.equal((await request(`/resume/${id}/draft`, 'GET', null, otherToken)).status, 404)
  assert.equal((await request(`/resume/${id}/draft`, 'PUT', { expectedRevision: 1, document }, otherToken)).status, 404)
  assert.equal((await request(`/resume/${id}`, 'PATCH', { name: '其他作者改名' }, otherToken)).status, 404)
  assert.equal((await request(`/resume/${id}`, 'DELETE', null, otherToken)).status, 404)
  assert.equal(
    (await request(`/resume/${id}/draft`, 'PUT', { expectedRevision: 1, document }, readerToken)).status,
    403,
  )
  const invalid = structuredClone(document)
  invalid.content.sections[1].data.dimensions[0].score = 99
  assert.equal(
    (await request(`/resume/${id}/draft`, 'PUT', { expectedRevision: 1, document: invalid }, token)).status,
    400,
  )
  const competingDocuments = ['编辑窗口一', '编辑窗口二'].map(name => {
    const changed = structuredClone(persistedDocument)
    changed.content.sections[0].data.name = name
    return changed
  })
  const [first, second] = await Promise.all(
    competingDocuments.map(changed =>
      request(`/resume/${id}/draft`, 'PUT', { expectedRevision: 1, document: changed }, token),
    ),
  )
  assert.deepEqual([first.status, second.status].sort(), [200, 409])
  const conflicting = first.status === 409 ? first : second
  assert.equal(conflicting.body.errorCode, 'Resume.Draft:conflict')
  const read = await request(`/resume/${id}/draft`, 'GET', null, token)
  assert.equal(read.status, 200)
  assert.equal(read.body.data.revision, 2)
  assert.deepEqual(read.body.data.document, {
    ...persistedDocument,
    content: competingDocuments[first.status === 200 ? 0 : 1].content,
  })

  const listed = await request('/resume?page=1&pageSize=20&q=隔离测试', 'GET', null, token)
  assert.equal(listed.status, 200)
  assert.equal(listed.body.data.total, 1)
  assert.equal(listed.body.data.items[0].id, id)
  const otherList = await request('/resume', 'GET', null, otherToken)
  assert.equal(otherList.status, 200)
  assert.deepEqual(otherList.body.data.items, [])

  const renamed = await request(`/resume/${id}`, 'PATCH', { name: '已重命名简历' }, token)
  assert.equal(renamed.status, 200)
  assert.equal(renamed.body.data.name, '已重命名简历')

  const renamedList = await request('/resume?page=1&pageSize=20&q=已重命名简历', 'GET', null, token)
  assert.equal(renamedList.status, 200)
  assert.equal(renamedList.body.data.items[0].name, '已重命名简历')
  const renamedDraft = await request(`/resume/${id}/draft`, 'GET', null, token)
  assert.equal(renamedDraft.status, 200)
  assert.equal(renamedDraft.body.data.resume.name, '已重命名简历')
  assert.equal(renamedDraft.body.data.revision, read.body.data.revision)
  assert.deepEqual(renamedDraft.body.data.document, read.body.data.document)

  assert.equal((await request(`/resume/public/${id}`, 'GET')).status, 404)
  assert.equal((await request(`/resume/${id}/publish`, 'PATCH', { published: true }, token)).status, 200)
  assert.equal((await request(`/resume/public/${id}`, 'GET')).status, 200)
  assert.equal((await request(`/resume/${id}/default`, 'PATCH', null, token)).status, 200)
  assert.equal((await request('/resume/default', 'GET', null, token)).status, 200)

  assert.equal((await request(`/resume/${id}`, 'DELETE', null, token)).status, 200)
  assert.equal((await request(`/resume/${id}/draft`, 'GET', null, token)).status, 404)
  assert.equal((await request(`/resume/public/${id}`, 'GET')).status, 404)
  assert.equal((await request('/resume/default', 'GET', null, token)).status, 404)
  assert.equal((await request(`/resume/${id}`, 'DELETE', null, token)).status, 404)
  const finalList = await request('/resume', 'GET', null, token)
  assert.equal(finalList.status, 200)
  assert.deepEqual(
    finalList.body.data.items.map(item => item.id),
    [minimal.body.data.resume.id],
  )
  assert.equal(await prisma.resume.findUnique({ where: { id } }), null)
  assert.equal(await prisma.resumeDraft.findUnique({ where: { resumeId: id } }), null)
  await verifyDisplayOptions({
    prisma,
    request,
    token,
    otherToken,
    readerToken,
    otherResumeId: minimal.body.data.resume.id,
  })
  console.log(`PASS: ${checkedRequests} 个 HTTP 请求。覆盖会话、权限、列表、创建、重命名、草稿并发、发布与硬删除级联。`)
} finally {
  await prisma.$disconnect()
}
