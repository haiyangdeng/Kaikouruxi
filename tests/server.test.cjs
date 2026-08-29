const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

let application
let baseUrl
let temporaryDirectory

async function login(username, password) {
  const response = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  })
  assert.equal(response.status, 200)
  return response.json()
}

async function request(pathname, options = {}, token) {
  const headers = Object.assign({}, options.headers)
  if (token) headers.authorization = `Bearer ${token}`
  const response = await fetch(`${baseUrl}${pathname}`, Object.assign({}, options, { headers }))
  const data = await response.json()
  return { response, data }
}

test.before(async () => {
  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'kaikou-server-test-'))
  const [{ createAppServer }, { readCatalog }] = await Promise.all([
    import('../server/index.mjs'),
    import('../scripts/content-utils.mjs')
  ])
  application = createAppServer({
    storePath: path.join(temporaryDirectory, 'store.json'),
    seedCatalog: readCatalog(),
    accounts: [
      { username: 'editor', password: 'editor-pass', roles: ['editor'] },
      { username: 'reviewer', password: 'review-pass', roles: ['reviewer'] }
    ]
  })
  await new Promise((resolve) => application.server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${application.server.address().port}`
})

test.after(async () => {
  await new Promise((resolve) => application.server.close(resolve))
  fs.rmSync(temporaryDirectory, { recursive: true, force: true })
})

test('健康检查和公开内容可读取', async () => {
  const health = await request('/api/health')
  assert.equal(health.response.status, 200)
  assert.equal(health.data.status, 'ok')

  const catalog = await request('/api/catalog')
  assert.equal(catalog.response.status, 200)
  assert.equal(catalog.data.scenes.length, 4)
  assert.equal(catalog.data.scenes.flatMap((scene) => scene.lessons).length, 8)

  const audioPath = catalog.data.scenes[0].lessons[0].sentences[0].audioNormal
  const audio = await fetch(`${baseUrl}${audioPath}`)
  assert.equal(audio.status, 200)
  assert.equal(audio.headers.get('content-type'), 'audio/mp4')
  assert.ok((await audio.arrayBuffer()).byteLength > 0)

  const admin = await fetch(`${baseUrl}/admin/`)
  assert.equal(admin.status, 200)
  assert.doesNotMatch(await admin.text(), /local-admin-only/)
})

test('未登录不能读取管理内容', async () => {
  const result = await request('/api/admin/catalog')
  assert.equal(result.response.status, 401)
})

test('开发模拟评测只允许已发布的课程句子', async () => {
  const form = new FormData()
  form.append('audio', new Blob(['development-audio'], { type: 'audio/mpeg' }), 'sample.mp3')
  form.append('lessonId', 'coffee-natural-order')
  form.append('sentenceId', 'coffee-order-01')
  form.append('referenceText', 'client text must not be trusted')
  form.append('durationMs', '2800')
  const valid = await request('/api/evaluations', { method: 'POST', body: form })
  assert.equal(valid.response.status, 200)
  assert.equal(valid.data.isMock, true)

  const invalidForm = new FormData()
  invalidForm.append('audio', new Blob(['development-audio'], { type: 'audio/mpeg' }), 'sample.mp3')
  invalidForm.append('lessonId', 'missing')
  invalidForm.append('sentenceId', 'missing')
  const invalid = await request('/api/evaluations', { method: 'POST', body: invalidForm })
  assert.equal(invalid.response.status, 404)
})

test('编辑提交、审核发布和角色分权闭环', async () => {
  const editor = await login('editor', 'editor-pass')
  const reviewer = await login('reviewer', 'review-pass')
  const adminCatalog = await request('/api/admin/catalog', {}, editor.token)
  const lesson = adminCatalog.data.draft.scenes[0].lessons[0]
  lesson.title = '自动化测试课程标题'

  const saved = await request(`/api/admin/lessons/${lesson.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(lesson)
  }, editor.token)
  assert.equal(saved.response.status, 200)
  assert.equal(saved.data.workflowStatus, 'draft')

  const submitted = await request(`/api/admin/lessons/${lesson.id}/submit`, { method: 'POST' }, editor.token)
  assert.equal(submitted.response.status, 200)
  assert.equal(submitted.data.workflowStatus, 'awaiting_review')

  const editorPublish = await request(`/api/admin/lessons/${lesson.id}/publish`, { method: 'POST' }, editor.token)
  assert.equal(editorPublish.response.status, 403)

  const published = await request(`/api/admin/lessons/${lesson.id}/publish`, { method: 'POST' }, reviewer.token)
  assert.equal(published.response.status, 200)
  assert.equal(published.data.title, '自动化测试课程标题')
  assert.equal(published.data.status, 'published')

  const publicCatalog = await request('/api/catalog')
  const publicLesson = publicCatalog.data.scenes.flatMap((scene) => scene.lessons).find((item) => item.id === lesson.id)
  assert.equal(publicLesson.title, '自动化测试课程标题')

  const unpublished = await request(`/api/admin/lessons/${lesson.id}/unpublish`, { method: 'POST' }, reviewer.token)
  assert.equal(unpublished.response.status, 200)
  assert.equal(unpublished.data.status, 'offline')

  const logs = await request('/api/admin/audit-logs', {}, reviewer.token)
  assert.equal(logs.response.status, 200)
  assert.ok(logs.data.items.some((item) => item.action === 'publish'))
  assert.ok(logs.data.items.some((item) => item.action === 'unpublish'))
})
