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
      { username: 'owner', password: 'owner-pass', roles: ['superadmin'] },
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
  assert.equal(health.response.headers.get('x-content-type-options'), 'nosniff')
  assert.match(health.response.headers.get('content-security-policy'), /frame-ancestors 'none'/)

  const catalog = await request('/api/catalog')
  assert.equal(catalog.response.status, 200)
  assert.equal(catalog.data.scenes.length, 4)
  assert.equal(catalog.data.scenes.flatMap((scene) => scene.lessons).length, 8)

  const audioPath = catalog.data.scenes[0].lessons[0].sentences[0].audioNormal
  const audio = await fetch(`${baseUrl}${audioPath}`)
  assert.equal(audio.status, 200)
  assert.equal(audio.headers.get('content-type'), 'audio/mp4')
  assert.ok((await audio.arrayBuffer()).byteLength > 0)

  const unpublishedAudio = await fetch(`${baseUrl}/assets/audio/not-published.m4a`)
  assert.equal(unpublishedAudio.status, 403)

  const admin = await fetch(`${baseUrl}/admin/`)
  assert.equal(admin.status, 200)
  assert.doesNotMatch(await admin.text(), /local-admin-only/)
})

test('未登录不能读取管理内容', async () => {
  const result = await request('/api/admin/catalog')
  assert.equal(result.response.status, 401)
})

test('开发默认后台账号不能监听公网地址', async () => {
  const { startServer } = await import('../server/index.mjs')
  assert.throws(() => startServer({ host: '0.0.0.0', environment: 'development' }), /只能绑定回环地址/)
})

test('开发用户可静默登录、恢复会话并退出', async () => {
  const first = await request('/api/auth/wechat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ developerUserId: 'server_test_user' })
  })
  assert.equal(first.response.status, 200)
  assert.ok(first.data.token)
  assert.equal(first.data.user.level, 'A2')

  const second = await request('/api/auth/wechat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ developerUserId: 'server_test_user' })
  })
  assert.equal(second.response.status, 200)
  assert.equal(second.data.user.id, first.data.user.id)
  assert.notEqual(second.data.token, first.data.token)

  const me = await request('/api/me', {}, first.data.token)
  assert.equal(me.response.status, 200)
  assert.equal(me.data.user.id, first.data.user.id)

  const consent = await request('/api/me/consents', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'recording_privacy',
      documentVersion: '2026-08-29',
      state: 'accepted'
    })
  }, first.data.token)
  assert.equal(consent.response.status, 201)
  const consents = await request('/api/me/consents', {}, first.data.token)
  assert.equal(consents.data.items.length, 1)
  assert.equal(consents.data.items[0].type, 'recording_privacy')

  const synchronized = await request('/api/me/sync', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      operationId: 'server_sync_operation_001',
      profile: {
        level: 'B1',
        levelChosen: true,
        autoPlay: false,
        playbackRate: 0.8,
        updatedAt: new Date(Date.now() + 1000).toISOString()
      },
      progress: [],
      attempts: [],
      favorites: [],
      daily: []
    })
  }, first.data.token)
  assert.equal(synchronized.response.status, 200)
  assert.equal(synchronized.data.snapshot.profile.level, 'B1')
  const duplicateSync = await request('/api/me/sync', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ operationId: 'server_sync_operation_001' })
  }, first.data.token)
  assert.equal(duplicateSync.data.deduplicated, true)

  const logout = await request('/api/auth/logout', { method: 'POST' }, first.data.token)
  assert.equal(logout.response.status, 200)
  const expired = await request('/api/me', {}, first.data.token)
  assert.equal(expired.response.status, 401)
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

test('商品下单、模拟支付、权益、退款和对账 API 闭环', async () => {
  const userLogin = await request('/api/auth/wechat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ developerUserId: 'commerce_api_user' })
  })
  const owner = await login('owner', 'owner-pass')
  const reviewer = await login('reviewer', 'review-pass')
  const product = await request('/api/admin/products', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: 'premium_30d', name: '30 天会员', description: '固定期限，不自动续费',
      priceCents: 1900, durationDays: 30, entitlementCode: 'premium', status: 'active'
    })
  }, owner.token)
  assert.equal(product.response.status, 201)

  const order = await request('/api/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ productId: 'premium_30d', idempotencyKey: 'server_commerce_order_001' })
  }, userLogin.data.token)
  assert.equal(order.response.status, 201)
  assert.equal(order.data.payment.mock, true)
  assert.equal(order.data.order.status, 'pending')

  const paid = await request(`/api/orders/${order.data.order.id}/mock-payment`, { method: 'POST' }, userLogin.data.token)
  assert.equal(paid.data.status, 'paid')
  const entitlements = await request('/api/me/entitlements', {}, userLogin.data.token)
  assert.equal(entitlements.data.items.filter((item) => item.status === 'active').length, 1)
  const detail = await request(`/api/admin/orders/${order.data.order.id}`, {}, reviewer.token)
  assert.equal(detail.data.paymentTransactions.length, 1)
  assert.equal(detail.data.entitlement.status, 'active')

  const forbiddenRefund = await request(`/api/admin/orders/${order.data.order.id}/refund`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: '审核员不能退款' })
  }, reviewer.token)
  assert.equal(forbiddenRefund.response.status, 403)
  const refund = await request(`/api/admin/orders/${order.data.order.id}/refund`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: '服务端接口自动化测试退款' })
  }, owner.token)
  assert.equal(refund.response.status, 202)
  assert.equal(refund.data.status, 'succeeded')
  assert.equal((await request(`/api/orders/${order.data.order.id}`, {}, userLogin.data.token)).data.status, 'refunded')

  const reconciliationDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date())
  const reconciliation = await request(`/api/admin/reconciliations/${reconciliationDate}`, { method: 'POST' }, owner.token)
  assert.equal(reconciliation.response.status, 200)
  assert.equal(reconciliation.data.status, 'matched')
  assert.equal(reconciliation.data.differenceCount, 0)
})

test('后台用户管理支持查询、禁用恢复和删除申请闭环', async () => {
  const userLogin = async () => request('/api/auth/wechat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ developerUserId: 'managed_test_user' })
  })
  const initial = await userLogin()
  const userId = initial.data.user.id
  const sync = await request('/api/me/sync', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      operationId: 'managed_user_sync_001',
      progress: [{
        lessonId: 'coffee-natural-order',
        stage: 'imitate',
        position: 1,
        attemptedSentenceIds: ['coffee-order-01'],
        skippedSentenceIds: [],
        completed: false,
        updatedAt: new Date().toISOString()
      }],
      attempts: [{
        id: 'managed_attempt_001',
        lessonId: 'coffee-natural-order',
        sentenceId: 'coffee-order-01',
        stage: 'imitate',
        overall: 80,
        provider: 'development-mock',
        valid: true,
        createdAt: new Date().toISOString()
      }],
      favorites: [],
      daily: []
    })
  }, initial.data.token)
  assert.equal(sync.response.status, 200)

  const reviewer = await login('reviewer', 'review-pass')
  const owner = await login('owner', 'owner-pass')
  const users = await request(`/api/admin/users?query=${encodeURIComponent(userId.slice(0, 8))}`, {}, reviewer.token)
  assert.equal(users.response.status, 200)
  assert.ok(users.data.items.some((item) => item.id === userId))
  assert.doesNotMatch(JSON.stringify(users.data), /openid|ciphertext|token_hash|audio/i)

  const detail = await request(`/api/admin/users/${userId}`, {}, reviewer.token)
  assert.equal(detail.response.status, 200)
  assert.equal(detail.data.recentAttempts.length, 1)
  assert.doesNotMatch(JSON.stringify(detail.data), /openid|ciphertext|token_hash|audio/i)

  const forbidden = await request(`/api/admin/users/${userId}/disable`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: '测试禁用用户' })
  }, reviewer.token)
  assert.equal(forbidden.response.status, 403)

  const disabled = await request(`/api/admin/users/${userId}/disable`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: '自动化测试禁用用户' })
  }, owner.token)
  assert.equal(disabled.data.status, 'disabled')
  assert.equal((await request('/api/me', {}, initial.data.token)).response.status, 401)

  const restored = await request(`/api/admin/users/${userId}/restore`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: '自动化测试恢复用户' })
  }, owner.token)
  assert.equal(restored.data.status, 'active')
  const relogin = await userLogin()
  assert.equal(relogin.data.user.id, userId)

  const deletion = await request('/api/me/deletion-requests', { method: 'POST' }, relogin.data.token)
  assert.equal(deletion.response.status, 202)
  const duplicateDeletion = await request('/api/me/deletion-requests', { method: 'POST' }, relogin.data.token)
  assert.equal(duplicateDeletion.data.id, deletion.data.id)
  assert.equal((await request('/api/admin/deletion-requests', {}, reviewer.token)).response.status, 403)

  const deletionList = await request('/api/admin/deletion-requests', {}, owner.token)
  assert.ok(deletionList.data.items.some((item) => item.id === deletion.data.id))
  const completed = await request(`/api/admin/deletion-requests/${deletion.data.id}/complete`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ note: '用户申请删除，自动化测试完成' })
  }, owner.token)
  assert.equal(completed.data.status, 'completed')
  assert.equal((await request('/api/me', {}, relogin.data.token)).response.status, 401)

  const deletedRow = application.database.connection.prepare('SELECT * FROM users WHERE id = ?').get(userId)
  assert.equal(deletedRow.status, 'deleted')
  assert.equal(deletedRow.wechat_id_hash, null)
  assert.equal(deletedRow.wechat_id_ciphertext, null)
  assert.equal(application.database.connection.prepare('SELECT COUNT(*) AS count FROM attempts WHERE user_id = ?').get(userId).count, 0)

  const newIdentity = await userLogin()
  assert.notEqual(newIdentity.data.user.id, userId)
  const logs = await request('/api/admin/audit-logs', {}, owner.token)
  assert.ok(logs.data.items.some((item) => item.action === 'complete-user-deletion'))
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
