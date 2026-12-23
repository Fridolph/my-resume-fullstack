import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PrismaClient } from '../dist/generated/prisma/client.js'
import { PrismaPg } from '@prisma/adapter-pg'
import { JwtService } from '@nestjs/jwt'
import { buildResumeDocument } from '@rs/common'
import { chromium } from 'playwright'

const databaseUrl = process.env.RESUME_TEST_DATABASE_URL
assert.equal(databaseUrl, 'postgresql://resume_indexing@127.0.0.1:55438/postgres', '仅允许本脚本隔离库')
const testCwd = process.env.RESUME_TEST_CWD
assert.ok(testCwd?.startsWith('/tmp/resume-indexing.'))
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
const jwt = new JwtService({ secret: 'indexing-68-isolated-secret' })
const apiBase = 'http://127.0.0.1:4068/api'
const processes = []
let browser

async function request(path, token, method = 'GET', body) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { status: response.status, body: await response.json() }
}

async function startApp(relativePath, port) {
  const entry = fileURLToPath(new URL(relativePath, import.meta.url))
  const child = spawn(process.execPath, [entry], {
    cwd: testCwd,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      HOST: '127.0.0.1',
      NUXT_PUBLIC_API_BASE: apiBase,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  processes.push(child)
  let output = ''
  child.stdout.on('data', chunk => {
    output += chunk
  })
  child.stderr.on('data', chunk => {
    output += chunk
  })
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error(`Nuxt 启动失败: ${output}`)
    try {
      await fetch(`http://127.0.0.1:${port}/`)
      return
    } catch {
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
  throw new Error(`Nuxt 启动超时: ${output}`)
}

function robots(html) {
  const tags = html.match(/<meta\b[^>]*\bname="robots"[^>]*>/g) ?? []
  assert.equal(tags.length, 1, 'SSR 必须恰有一个 robots 标签')
  return tags[0].match(/content="([^"]+)"/)?.[1]
}

try {
  const role = await prisma.role.create({ data: { key: 'admin', name: '隔离管理员' } })
  const permission = await prisma.permission.create({ data: { key: 'Resume.Sections:edit' } })
  await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } })
  for (const id of ['indexing-author', 'indexing-other', 'indexing-reader']) {
    await prisma.user.create({
      data: {
        id,
        username: id,
        nickname: id,
        passwordHash: 'synthetic-no-login',
        resumeWorkspace: { create: {} },
        ...(id !== 'indexing-reader' ? { roles: { create: { roleId: role.id } } } : {}),
      },
    })
  }
  const token = jwt.sign({ sub: 'indexing-author', sessionVersion: 0 })
  const otherToken = jwt.sign({ sub: 'indexing-other', sessionVersion: 0 })
  const readerToken = jwt.sign({ sub: 'indexing-reader', sessionVersion: 0 })
  const document = buildResumeDocument({ content: { sections: [{ type: 'profile', data: { name: '收录隔离测试' } }] } })
  const created = await request('/resume', token, 'POST', { name: '收录测试 A', locale: 'zh-CN', document })
  assert.equal(created.status, 201)
  const id = created.body.data.resume.id
  assert.equal(created.body.data.resume.indexable, false)
  const second = await request('/resume', token, 'POST', { name: '收录测试 B', locale: 'zh-CN', document })
  const secondId = second.body.data.resume.id
  const path = `/resume/${id}/indexing`
  assert.equal((await request(path, undefined, 'PATCH', { indexable: true })).status, 401)
  assert.equal((await request(path, readerToken, 'PATCH', { indexable: true })).status, 403)
  assert.equal((await request(path, otherToken, 'PATCH', { indexable: true })).status, 404)
  assert.equal((await request('/resume/999999/indexing', token, 'PATCH', { indexable: true })).status, 404)
  await prisma.rolePermission.delete({
    where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
  })
  assert.equal((await request(path, token, 'PATCH', { indexable: true })).status, 403)
  await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } })
  for (const invalid of [{}, { indexable: 'false' }, { indexable: null }, { indexable: true, published: true }]) {
    assert.equal((await request(path, token, 'PATCH', invalid)).status, 400)
  }
  const before = await prisma.resumeDraft.findUniqueOrThrow({ where: { resumeId: id } })
  assert.equal((await request(path, token, 'PATCH', { indexable: true })).status, 200)
  assert.equal((await request(`/resume/public/${id}`)).status, 404)
  const audit = await prisma.auditLog.findFirstOrThrow({
    where: { action: 'resume.set_indexing', resourceId: String(id) },
  })
  assert.deepEqual(audit.metadata, { indexable: true })
  assert.equal(audit.actorId, 'indexing-author')
  assert.ok(audit.requestId)
  assert.equal((await prisma.resumeDraft.findUniqueOrThrow({ where: { resumeId: id } })).revision, before.revision)
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION reject_indexing_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'resume.set_indexing' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$`,
  )
  await prisma.$executeRawUnsafe(
    'CREATE TRIGGER reject_indexing_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION reject_indexing_audit()',
  )
  assert.equal((await request(path, token, 'PATCH', { indexable: false })).status, 500)
  assert.equal((await prisma.resume.findUniqueOrThrow({ where: { id } })).indexable, true)
  assert.equal(await prisma.auditLog.count({ where: { action: 'resume.set_indexing', resourceId: String(id) } }), 1)
  await prisma.$executeRawUnsafe('DROP TRIGGER reject_indexing_audit ON audit_logs')
  await prisma.$executeRawUnsafe('DROP FUNCTION reject_indexing_audit()')
  for (const resumeId of [id, secondId])
    assert.equal((await request(`/resume/${resumeId}/publish`, token, 'PATCH', { published: true })).status, 200)
  await request(`/resume/${id}/default`, token, 'PATCH')
  const share = await request(`/resume/${id}/shares`, token, 'POST', {
    expiresIn: '3d',
    allowPdf: false,
  })
  assert.equal(share.status, 201)
  const shareToken = share.body.data.token
  assert.ok(shareToken)
  assert.equal((await request('/resume', token)).body.data.items.find(item => item.id === id).indexable, true)
  assert.equal((await request('/resume/public')).body.data.resume.indexable, true)
  await startApp('../../web/.output/server/index.mjs', 4168)
  await startApp('../../admin/.output/server/index.mjs', 4268)
  async function checkPage(route, expected, status = 200) {
    const response = await fetch(`http://127.0.0.1:4168${route}`)
    assert.equal(response.status, status, route)
    assert.equal(robots(await response.text()), expected, route)
  }
  await checkPage('/', 'index, follow')
  await checkPage(`/resume/${id}`, 'index, follow')
  await checkPage(`/resume/${secondId}`, 'noindex, nofollow')
  await checkPage('/resume/999999', 'noindex, nofollow', 404)
  await checkPage('/resume/abc', 'noindex, nofollow', 404)
  await checkPage(`/share/${shareToken}`, 'noindex, nofollow')
  await request(`/resume/${secondId}/default`, token, 'PATCH')
  await checkPage('/', 'noindex, nofollow')
  assert.equal((await prisma.resume.findUniqueOrThrow({ where: { id } })).indexable, true)
  await request(`/resume/${id}/publish`, token, 'PATCH', { published: false })
  await checkPage(`/resume/${id}`, 'noindex, nofollow', 404)
  assert.equal((await prisma.resume.findUniqueOrThrow({ where: { id } })).indexable, true)
  await request(`/resume/${id}/publish`, token, 'PATCH', { published: true })
  await checkPage(`/resume/${id}`, 'index, follow')
  await request(`/resume/${id}/default`, token, 'PATCH')
  browser = await chromium.launch({
    headless: true,
    ...(process.env.RESUME_TEST_BROWSER_CHANNEL ? { channel: process.env.RESUME_TEST_BROWSER_CHANNEL } : {}),
  })
  const artifacts = await mkdtemp(join(tmpdir(), 'resume-indexing-ui-'))
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    for (const [port, route, view] of [
      [4168, '/my-resumes', 'card'],
      [4268, '/resume', 'card'],
      [4268, '/resume', 'list'],
    ]) {
      const context = await browser.newContext({ viewport, reducedMotion: 'reduce' })
      await context.addCookies([{ name: 'my-resume.token', value: token, domain: '127.0.0.1', path: '/' }])
      const page = await context.newPage()
      await page.goto(`http://127.0.0.1:${port}${route}`)
      await page.waitForLoadState('networkidle')
      if (view === 'list') await page.getByRole('button', { name: '列表视图', exact: true }).click()
      console.log(`UI: ${port} ${viewport.width} ${view}; artifacts ${artifacts}`)
      await page.screenshot({ path: join(artifacts, `${port}-${viewport.width}-${view}-entry.png`), fullPage: true })
      const trigger = page.getByRole('button', { name: '搜索引擎收录设置', exact: true }).first()
      if (viewport.width === 1440) await trigger.press('Enter')
      else await trigger.click()
      await page.getByRole('switch', { name: '允许搜索引擎收录' }).waitFor()
      await page.screenshot({
        path: join(artifacts, `${port}-${viewport.width}-${view}.png`),
        fullPage: true,
        animations: 'disabled',
      })
      const toggle = page.getByRole('switch', { name: '允许搜索引擎收录' })
      const previous = await toggle.getAttribute('aria-checked')
      await toggle.click()
      const selected = await toggle.getAttribute('aria-checked')
      assert.notEqual(selected, previous)
      await page.route('**/api/resume/*/indexing', route =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 500, message: '隔离测试：保存失败', data: null }),
        }),
      )
      await page.getByRole('button', { name: '保存设置', exact: true }).click()
      await page.getByRole('button', { name: '重试保存', exact: true }).waitFor()
      assert.equal(await toggle.getAttribute('aria-checked'), selected, '保存失败保留用户选择')
      await page.screenshot({
        path: join(artifacts, `${port}-${viewport.width}-${view}-retry.png`),
        fullPage: true,
        animations: 'disabled',
      })
      await page.unroute('**/api/resume/*/indexing')
      await page.getByRole('button', { name: '重试保存', exact: true }).click()
      await page.getByRole('status').filter({ hasText: '已保存' }).waitFor()
      await page.reload()
      await page.waitForLoadState('networkidle')
      if (view === 'list') await page.getByRole('button', { name: '列表视图', exact: true }).click()
      await page.getByRole('button', { name: '搜索引擎收录设置', exact: true }).first().click()
      assert.equal(await page.getByRole('switch', { name: '允许搜索引擎收录' }).getAttribute('aria-checked'), selected)
      await context.close()
    }
  }
  await prisma.resume.create({
    data: {
      workspaceUserId: 'indexing-reader',
      name: '只读账号简历',
      locale: 'zh-CN',
      draft: { create: { document, schemaVersion: 1, updatedBy: 'indexing-reader' } },
    },
  })
  for (const [port, route] of [
    [4168, '/my-resumes'],
    [4268, '/resume'],
  ]) {
    const context = await browser.newContext()
    await context.addCookies([{ name: 'my-resume.token', value: readerToken, domain: '127.0.0.1', path: '/' }])
    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}${route}`)
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: '搜索引擎收录设置', exact: true }).click()
    assert.equal(await page.getByRole('switch', { name: '允许搜索引擎收录' }).isDisabled(), true)
    assert.equal(await page.getByRole('button', { name: '保存设置', exact: true }).count(), 0)
    await context.close()
  }
  await writeFile(
    join(artifacts, 'result.txt'),
    '桌面/移动 web/admin：打开、失败保留、显式重试、保存刷新通过。Owner 意图验收待完成。\n',
  )
  console.log(`PASS: 收录 HTTP/事务回滚/真实 SSR/桌面移动交互；截图 ${artifacts}`)
  await prisma.user.update({ where: { id: 'indexing-author' }, data: { deletedAt: new Date() } })
  assert.equal((await request(path, token, 'PATCH', { indexable: true })).status, 401)
  await checkPage('/', 'noindex, nofollow', 404)
  await checkPage(`/resume/${id}`, 'noindex, nofollow', 404)
} finally {
  if (browser) await browser.close()
  for (const child of processes) child.kill('SIGTERM')
  await Promise.all(
    processes.map(child =>
      child.exitCode !== null ? Promise.resolve() : new Promise(resolve => child.once('exit', resolve)),
    ),
  )
  await prisma.$disconnect()
}
