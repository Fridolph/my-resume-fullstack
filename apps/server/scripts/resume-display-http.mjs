import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { resumePdfBlocks } from '@rs/ui/pdf'

const samples = {
  showPhone: '13900006401',
  showEmail: 'matrix64@example.com',
  showLocation: '展示测试城市',
  showYears: '展示测试年限',
  showTechStack: '展示测试技术',
  showAchievements: '展示测试成果',
}

function displayFixture() {
  return {
    content: {
      sections: [
        {
          type: 'profile',
          data: {
            name: '展示配置测试',
            infoItems: ['phone', 'email', 'location', 'years'].map(kind => ({
              id: kind,
              kind,
              label: kind,
              value: samples[`show${kind[0].toUpperCase()}${kind.slice(1)}`],
              icon: 'i-lucide-info',
            })),
          },
        },
        {
          id: 'experience',
          title: '工作经历',
          type: 'experience',
          data: {
            items: [
              {
                id: 'job',
                company: '测试公司',
                role: '测试角色',
                date: { mode: 'custom', text: '2026' },
                tech: [{ id: 'tech', text: samples.showTechStack }],
                achievements: [{ id: 'achievement', text: samples.showAchievements }],
              },
            ],
          },
        },
        {
          id: 'custom64',
          type: 'custom',
          title: '独立模块',
          data: { view: 'textList', items: [{ id: 'text', text: '独立正文保留' }] },
        },
      ],
    },
  }
}

/** 让两个 HTTP 事务都读到同一份旧 JSON 后再更新，以确定性验证跨连接 CAS。 */
async function contendOnDisplay(prisma, id, write) {
  let writes = []
  try {
    await prisma.$transaction(
      async transaction => {
        await transaction.$queryRaw`SELECT id FROM resume_drafts WHERE resume_id = ${id} FOR UPDATE`
        writes = [write('showPhone'), write('showEmail')].map(request => request.catch(error => ({ error })))
        const deadline = Date.now() + 4_000
        while (Date.now() < deadline) {
          const [activity] = await prisma.$queryRaw`
            SELECT count(*)::int AS count FROM pg_stat_activity
            WHERE datname = current_database()
              AND wait_event_type = 'Lock'
              AND query LIKE 'UPDATE %"resume_drafts"%'
          `
          if (activity.count === 2) return
          await delay(20)
        }
        assert.fail('两个展示更新未同时等待草稿行锁')
      },
      { timeout: 6_000 },
    )
  } finally {
    await Promise.all(writes)
  }
  return Promise.all(writes)
}

/** 验证实际保存、公开/分享读与 PDF 内容过滤，不依赖浏览器偏好。 */
export async function verifyDisplayOptions({ prisma, request, token, otherToken, readerToken, otherResumeId }) {
  const created = await request(
    '/resume',
    'POST',
    { name: '展示选项回归', locale: 'zh', document: displayFixture() },
    token,
  )
  assert.equal(created.status, 201, created.body.message)
  const { resume, document, revision } = created.body.data
  const path = `/resume/${resume.id}`
  const draft = async () => {
    const result = await request(`${path}/draft`, 'GET', null, token)
    assert.equal(result.status, 200)
    return result.body.data
  }
  const patch = (options, actor = token) =>
    request(`${path}/display`, 'PATCH', { display: { ...document.display, options } }, actor)
  const setHidden = key => patch({ ...document.display.options, [key]: false })
  assert.equal((await patch(document.display.options, readerToken)).status, 403)
  assert.equal((await patch(document.display.options, otherToken)).status, 404)

  assert.equal((await request(`${path}/publish`, 'PATCH', { published: true }, token)).status, 200)
  const share = await request(`${path}/shares`, 'POST', { expiresIn: '3d', allowPdf: true }, token)
  assert.equal(share.status, 201)
  assert.ok(share.body.data.token)

  for (const [key, sample] of Object.entries(samples)) {
    const saved = await setHidden(key)
    assert.equal(saved.status, 200, key)
    assert.equal(saved.body.data.display.options[key], false, key)
    const current = await draft()
    assert.equal(current.revision, revision)
    assert.deepEqual(current.document.content, document.content)
    assert.deepEqual(current.document.display.pdf, document.display.pdf)

    const published = await request(`/resume/public/${resume.id}`, 'GET')
    const shared = await request(`/share/${share.body.data.token}`, 'GET')
    assert.equal(published.status, 200)
    assert.equal(shared.status, 200)
    assert.deepEqual(published.body.data.document, current.document)
    assert.deepEqual(shared.body.data.draft.document, current.document)

    const html = resumePdfBlocks(current.document)
      .map(block => block.html)
      .join('')
    assert.ok(!html.includes(sample), key)
    for (const [other, text] of Object.entries(samples)) {
      if (other !== key) assert.ok(html.includes(text), other)
    }
    assert.ok(html.includes('独立正文保留'))

    assert.equal((await patch(document.display.options)).status, 200)
    assert.deepEqual((await draft()).document.display.options, document.display.options)
  }

  const results = await contendOnDisplay(prisma, resume.id, setHidden)
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409])
  const winner = results.find(result => result.status === 200)
  assert.deepEqual((await draft()).document.display, winner.body.data.display)
  const untouched = await request(`/resume/${otherResumeId}/draft`, 'GET', null, token)
  assert.equal(untouched.status, 200)
  assert.deepEqual(untouched.body.data.document.display.options, document.display.options)
  assert.equal((await request(path, 'DELETE', null, token)).status, 200)
  console.log('PASS: 六项展示逐项保存/恢复、公开与分享回读、PDF 字段过滤、自定义模块保留、跨连接 CAS 200+409。')
}
