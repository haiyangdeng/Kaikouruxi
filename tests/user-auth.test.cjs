const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

test('用户身份加密、会话摘要和禁用规则不泄露微信身份', async () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'kaikou-user-auth-test-'))
  const [{ openDatabase }, { createUserAuthService }] = await Promise.all([
    import('../server/db/database.mjs'),
    import('../server/auth/user-auth.mjs')
  ])
  const database = openDatabase({ filePath: path.join(temporaryDirectory, 'auth.sqlite') })
  const externalId = 'openid-private-fixture'
  const loginProvider = { exchange: async () => ({ externalId }) }
  const service = createUserAuthService({
    database,
    environment: 'test',
    loginProvider,
    lookupKey: 'lookup-key-for-tests-that-is-longer-than-thirty-two-bytes',
    encryptionKey: Buffer.alloc(32, 7).toString('base64'),
    sessionTtlDays: 7
  })

  try {
    const first = await service.login({})
    const second = await service.login({})
    assert.equal(second.user.id, first.user.id)
    assert.notEqual(second.token, first.token)
    assert.equal(service.readSession(`Bearer ${first.token}`).userId, first.user.id)
    assert.equal(service.decryptExternalId(first.user.id), externalId)

    const userRow = database.connection.prepare('SELECT * FROM users WHERE id = ?').get(first.user.id)
    assert.notEqual(userRow.wechat_id_hash, externalId)
    assert.doesNotMatch(userRow.wechat_id_ciphertext, new RegExp(externalId))
    const sessionRows = database.connection.prepare('SELECT token_hash FROM user_sessions WHERE user_id = ?').all(first.user.id)
    assert.equal(sessionRows.length, 2)
    assert.ok(sessionRows.every((row) => row.token_hash !== first.token && row.token_hash !== second.token))

    database.connection.prepare("UPDATE users SET status = 'disabled' WHERE id = ?").run(first.user.id)
    assert.equal(service.readSession(`Bearer ${second.token}`), null)
    await assert.rejects(service.login({}), (error) => error.statusCode === 403 && error.type === 'user-disabled')
  } finally {
    database.close()
    fs.rmSync(temporaryDirectory, { recursive: true, force: true })
  }
})

test('生产环境拒绝模拟微信登录和缺失身份密钥', async () => {
  const [{ openDatabase }, { createUserAuthService }, { createWechatLoginProvider }] = await Promise.all([
    import('../server/db/database.mjs'),
    import('../server/auth/user-auth.mjs'),
    import('../server/auth/wechat-login.mjs')
  ])
  assert.throws(
    () => createWechatLoginProvider({ environment: 'production', provider: 'mock' }),
    /生产环境禁止/
  )

  const database = openDatabase({ filePath: ':memory:' })
  try {
    assert.throws(() => createUserAuthService({
      database,
      environment: 'production',
      loginProvider: { exchange: async () => ({ externalId: 'openid' }) }
    }), /必须配置用户身份/)
  } finally {
    database.close()
  }
})

test('正式微信登录适配器只返回 OpenID 并丢弃 session_key', async () => {
  const { WechatCodeLoginProvider } = await import('../server/auth/wechat-login.mjs')
  let requestedUrl = ''
  const provider = new WechatCodeLoginProvider({
    appId: 'wx-test-app-id',
    appSecret: 'not-a-real-secret',
    fetch: async (url) => {
      requestedUrl = String(url)
      return {
        ok: true,
        json: async () => ({ openid: 'openid-result', session_key: 'must-be-discarded' })
      }
    }
  })
  const result = await provider.exchange({ code: 'one-time-code' })
  assert.deepEqual(result, { externalId: 'openid-result' })
  assert.match(requestedUrl, /jscode2session/)
  assert.match(requestedUrl, /js_code=one-time-code/)
})
