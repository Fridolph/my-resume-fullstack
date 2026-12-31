// 由同目录的 stack.sh 通过 compose exec 送入隔离 server 容器。测试文件和样本不打包进生产镜像。
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const api = 'http://127.0.0.1:4049/api'
const web = 'http://web:4041'
const admin = 'http://admin:4047'
const author = '三端部署验证'
const origin = 'https://admin.test.local'

async function main() {
  assert.equal(process.env.CORS_ORIGINS, 'https://resume.test.local,' + origin)
  assert.ok(process.getuid() !== 0)
  const password = readFileSync(0, 'utf8').trim()
  let token
  async function request(path, expected, method = 'GET', body) {
    const headers = { origin }
    if (token) headers.authorization = 'Bearer ' + token
    if (body && !(body instanceof FormData)) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(body)
    }
    const result = await fetch(api + path, method === 'GET' ? { headers } : { method, body, headers })
    assert.equal(result.status, expected, method + ' ' + path + ' HTTP ' + result.status)
    assert.equal(result.headers.get('access-control-allow-origin'), origin)
    const payload = await result.json()
    return expected < 400 ? payload.data : payload.errorCode
  }

  for (const url of [web + '/my-resumes', admin + '/login']) {
    const page = await fetch(url)
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.ok(html.includes('https://api.test.local/api'))
    assert.ok(!html.includes('server:4049') && !html.includes('localhost:4049'))
    if (url.startsWith(admin)) assert.ok(html.includes('https://resume.test.local'))
    const asset = html.match(/(?:href|src)="(\/_nuxt\/[^"]+\.(?:css|js))"/)
    assert.ok(asset && (await fetch(new URL(asset[1], url))).ok)
  }
  const preflight = await fetch(api + '/auth/login', {
    method: 'OPTIONS',
    headers: { origin: 'https://unlisted.test.local', 'access-control-request-method': 'POST' },
  })
  assert.equal(preflight.headers.get('access-control-allow-origin'), null)
  await request('/auth/info', 401)
  const auth = await request('/auth/login', 200, 'POST', { account: 'super', password })
  assert.deepEqual(auth.roleKeys, ['super_admin'])
  token = auth.token
  await request('/audit-logs', 200)
  if (process.env.VERIFY_PERSISTENCE) {
    const published = await request('/resume/public', 200)
    assert.ok(published.document.content.sections.some(section => section.data.name === author))
    await verifyUpload(process.env.VERIFY_PERSISTENCE)
    console.log('PASS 版本切换后登录、默认简历和上传文件仍可用')
    return
  }

  assert.equal((await fetch(web)).status, 404)
  const draft = await request('/resume', 201, 'POST', {
    locale: 'zh',
    name: '隔离测试',
    document: { content: { sections: [{ type: 'profile', data: { name: author, availability: '开放交流' } }] } },
  })
  const path = '/resume/' + draft.resume.id
  assert.equal(await request(path + '/default', 400, 'PATCH'), 'Resume.Publish:required')
  await request(path + '/publish', 200, 'PATCH', { published: true })
  await request(path + '/default', 200, 'PATCH')
  const share = await request(path + '/shares', 201, 'POST', { expiresIn: '3d', allowPdf: true })
  for (const route of ['/', path, '/share/' + share.token]) {
    const page = await fetch(web + route)
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.ok(html.includes(author) && !html.includes('server:4049'))
  }
  const pdf = await fetch(api + '/share/' + share.token + '/pdf', { method: 'POST' })
  assert.equal(pdf.status, 200)
  assert.equal(pdf.headers.get('content-type'), 'application/pdf')
  const bytes = Buffer.from(await pdf.arrayBuffer())
  assert.ok(bytes.length > 1000 && bytes.subarray(0, 5).toString() === '%PDF-')
  const files = new FormData()
  files.append('files', new Blob([pixel], { type: 'image/png' }), 'test.png')
  const [file] = await request('/upload/files', 201, 'POST', files)
  await verifyUpload(file.url)
  // 只将隔离样本的相对路径交给第二轮验证。绝不输出登录信息或分享链接。
  console.log(file.url)
}

const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHVkAAAAASUVORK5CYII=',
  'base64',
)
async function verifyUpload(path) {
  assert.ok(path.startsWith('/static/upload/'))
  const image = await fetch('http://127.0.0.1:4049' + path)
  assert.equal(image.status, 200)
  assert.ok(Buffer.from(await image.arrayBuffer()).equals(pixel))
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
