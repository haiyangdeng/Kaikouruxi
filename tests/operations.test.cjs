const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

test('每日备份完成完整性校验、异机上传且同日不重复执行', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kaikou-operations-test-'))
  const [{ openDatabase }, { createOperationsService }] = await Promise.all([
    import('../server/db/database.mjs'),
    import('../server/ops/operations.mjs')
  ])
  const database = openDatabase({ filePath: path.join(directory, 'source.sqlite') })
  const requests = []
  const operations = createOperationsService({
    database,
    environment: 'test',
    backupDirectory: path.join(directory, 'backups'),
    backupUploadUrl: 'https://backup.example.test/kaikou/',
    backupUploadToken: 'backup-token',
    alertWebhookUrl: 'https://alerts.example.test/hook',
    alertWebhookToken: 'alert-token',
    fetch: async (url, options) => {
      requests.push({ url: String(url), options })
      return new Response('', { status: 200 })
    }
  })
  try {
    database.writeDocument('backup-proof', { value: 42 })
    const first = await operations.backup('2026-08-30')
    assert.equal(first.uploaded, true)
    assert.ok(first.bytes > 0)
    assert.match(first.sha256, /^[a-f0-9]{64}$/)
    assert.equal(fs.existsSync(first.destination), true)
    assert.equal(requests.length, 1)
    assert.equal(requests[0].options.headers.authorization, 'Bearer backup-token')
    assert.equal(requests[0].options.headers['x-content-sha256'], first.sha256)
    const duplicate = await operations.backup('2026-08-30')
    assert.deepEqual(duplicate, { skipped: true, reason: 'already-succeeded' })
    assert.equal(requests.length, 1)

    const delivered = await operations.alert('test-alert', '自动化测试告警', { value: 1 })
    assert.equal(delivered.delivered, true)
    assert.equal(requests[1].options.headers.authorization, 'Bearer alert-token')
  } finally {
    database.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('运维清理移除过期会话与旧幂等记录，生产缺失告警和备份时降级', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kaikou-cleanup-test-'))
  const [{ openDatabase }, { createUserAuthService }, { createOperationsService }] = await Promise.all([
    import('../server/db/database.mjs'),
    import('../server/auth/user-auth.mjs'),
    import('../server/ops/operations.mjs')
  ])
  const database = openDatabase({ filePath: path.join(directory, 'cleanup.sqlite') })
  try {
    const auth = createUserAuthService({
      database,
      environment: 'test',
      loginProvider: { exchange: async () => ({ externalId: 'cleanup-user' }) },
      lookupKey: 'cleanup-lookup-key-that-is-long-enough-for-automated-tests',
      encryptionKey: Buffer.alloc(32, 6).toString('base64')
    })
    const login = await auth.login({})
    const old = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000).toISOString()
    database.connection.prepare('UPDATE user_sessions SET expires_at = ?').run(old)
    database.connection.prepare(`
      INSERT INTO sync_operations (user_id, operation_id, processed_at) VALUES (?, ?, ?)
    `).run(login.user.id, 'old-cleanup-operation', old)
    const operations = createOperationsService({ database, environment: 'production' })
    assert.deepEqual(operations.health().issues.sort(), ['alert-webhook-missing', 'backup-directory-missing'])
    const cleanup = await operations.cleanup('2026-08-30')
    assert.equal(cleanup.sessions, 1)
    assert.equal(cleanup.operations, 1)
    assert.equal(database.connection.prepare('SELECT COUNT(*) AS count FROM user_sessions').get().count, 0)
    assert.equal(database.connection.prepare('SELECT COUNT(*) AS count FROM sync_operations').get().count, 0)
  } finally {
    database.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('生产默认关闭未配置支付并禁止模拟支付，限流返回重试秒数', async () => {
  const [{ createPaymentProvider }, { createRateLimiter, enforceRateLimit }] = await Promise.all([
    import('../server/payments/payment-service.mjs'),
    import('../server/lib/rate-limit.mjs')
  ])
  const disabled = createPaymentProvider({ environment: 'production' })
  assert.equal(disabled.kind, 'disabled')
  assert.throws(() => disabled.createPayment(), /尚未配置/)
  assert.throws(() => createPaymentProvider({ environment: 'production', providerName: 'mock' }), /禁止使用模拟支付/)
  const limiter = createRateLimiter({ maximum: 2, windowMs: 10000 })
  enforceRateLimit(limiter, 'user-one')
  enforceRateLimit(limiter, 'user-one')
  assert.throws(() => enforceRateLimit(limiter, 'user-one'), (error) => {
    assert.equal(error.statusCode, 429)
    assert.ok(error.details.retryAfter > 0)
    return true
  })
})

test('生产服务拒绝模拟或缺失的口语评分配置', async () => {
  const { createAppServer } = await import('../server/index.mjs')
  assert.throws(() => createAppServer({ environment: 'production' }), /KAIKOU_EVALUATION_PROVIDER=self-hosted/)
})

test('支付关闭时后台任务仍执行运维但跳过支付补偿与对账', async () => {
  const [{ openDatabase }, { createJobRunner }] = await Promise.all([
    import('../server/db/database.mjs'),
    import('../server/jobs/job-runner.mjs')
  ])
  const database = openDatabase({ filePath: ':memory:' })
  let cleanupRuns = 0
  const jobs = createJobRunner({
    database,
    payments: {
      publicConfiguration: () => ({ enabled: false }),
      compensatePendingOrders: () => { throw new Error('不应执行订单补偿') },
      compensateRefunds: () => { throw new Error('不应执行退款补偿') },
      reconcile: () => { throw new Error('不应执行对账') }
    },
    operations: {
      cleanup: async () => { cleanupRuns += 1; return { ok: true } },
      alert: async () => ({ delivered: true })
    }
  })
  try {
    const result = await jobs.runOnce({ reconcile: true })
    assert.equal(result.orders.reason, 'payment-disabled')
    assert.equal(result.refunds.reason, 'payment-disabled')
    assert.equal(result.reconciliation, undefined)
    assert.equal(cleanupRuns, 1)
  } finally {
    database.close()
  }
})

test('生产配置门禁拒绝明文后台密码和模拟支付', async () => {
  const { validateProductionConfiguration } = await import('../scripts/validate-production-config.mjs')
  const passwordHash = `${'a'.repeat(32)}:${'b'.repeat(128)}`
  const base = {
    KAIKOU_DATABASE_PATH: '/data/kaikou.sqlite',
    KAIKOU_AUDIO_DIRECTORY: '/data/audio',
    KAIKOU_WECHAT_APP_ID: 'wx-production',
    KAIKOU_WECHAT_APP_SECRET: 'secret',
    KAIKOU_USER_IDENTITY_LOOKUP_KEY: 'lookup-key-that-is-at-least-thirty-two-bytes',
    KAIKOU_USER_IDENTITY_ENCRYPTION_KEY: Buffer.alloc(32, 8).toString('base64'),
    KAIKOU_ASSET_SIGNING_KEY: 'asset-signing-key-that-is-at-least-thirty-two-bytes',
    KAIKOU_ADMIN_ACCOUNTS_JSON: JSON.stringify([
      { username: 'editor', passwordHash, roles: ['editor'] },
      { username: 'reviewer', passwordHash, roles: ['reviewer'] }
    ]),
    KAIKOU_BACKUP_DIRECTORY: '/data/backups',
    KAIKOU_ALERT_WEBHOOK_URL: 'https://alerts.example.test/hook',
    KAIKOU_PAYMENT_PROVIDER: 'disabled',
    KAIKOU_EVALUATION_PROVIDER: 'self-hosted'
  }
  const valid = validateProductionConfiguration(base)
  assert.deepEqual(valid.errors, [])
  assert.ok(valid.warnings.some((warning) => warning.includes('支付处于 disabled')))
  const invalid = validateProductionConfiguration({
    ...base,
    KAIKOU_PAYMENT_PROVIDER: 'mock',
    KAIKOU_ADMIN_ACCOUNTS_JSON: JSON.stringify([
      { username: 'owner', password: 'plaintext', roles: ['superadmin'] },
      { username: 'reviewer', passwordHash, roles: ['reviewer'] }
    ])
  })
  assert.ok(invalid.errors.some((error) => error.includes('明文 password')))
  assert.ok(invalid.errors.some((error) => error.includes('禁止使用 mock')))
})

test('生产小程序配置门禁拒绝默认主体并接受安全配置', async () => {
  const { validateMiniprogramConfiguration } = await import('../scripts/validate-miniprogram-production.mjs')
  const base = {
    apiBaseUrl: 'https://api.kaikouruxi.top',
    authMode: 'wechat',
    evaluationMode: 'remote',
    contentSource: 'remote-first',
    allowBundledFallback: false,
    isDevelopment: false,
    agreementEffectiveDate: '2026-08-30'
  }
  assert.deepEqual(validateMiniprogramConfiguration({ ...base, operatorName: '某某科技有限公司' }).errors, [])
  const invalid = validateMiniprogramConfiguration({
    ...base,
    authMode: 'mock',
    allowBundledFallback: true,
    operatorName: '本小程序认证主体（以小程序资料页公示为准）'
  })
  assert.ok(invalid.errors.some((error) => error.includes('authMode=wechat')))
  assert.ok(invalid.errors.some((error) => error.includes('关闭 allowBundledFallback')))
  assert.ok(invalid.errors.some((error) => error.includes('认证主体全称')))
})
