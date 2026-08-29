const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function rsaKeys() {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  })
}

function rsaSignature(privateKey, message) {
  return crypto.sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64')
}

function encryptedResource(value, key, nonce = '0123456789ab', associatedData = 'payment') {
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(nonce))
  cipher.setAAD(Buffer.from(associatedData))
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()])
  return {
    original_type: 'transaction',
    algorithm: 'AEAD_AES_256_GCM',
    ciphertext: encrypted.toString('base64'),
    associated_data: associatedData,
    nonce
  }
}

async function paymentFixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kaikou-payment-test-'))
  const [databaseModule, authModule, commerceModule, paymentModule, mockModule] = await Promise.all([
    import('../server/db/database.mjs'),
    import('../server/auth/user-auth.mjs'),
    import('../server/commerce/commerce.mjs'),
    import('../server/payments/payment-service.mjs'),
    import('../server/payments/mock-payment.mjs')
  ])
  const database = databaseModule.openDatabase({ filePath: path.join(directory, 'payment.sqlite') })
  const auth = authModule.createUserAuthService({
    database,
    environment: 'test',
    loginProvider: { exchange: async () => ({ externalId: 'payment-openid' }) },
    lookupKey: 'payment-lookup-key-that-is-long-enough-for-automated-tests',
    encryptionKey: Buffer.alloc(32, 9).toString('base64')
  })
  const login = await auth.login({})
  const commerce = commerceModule.createCommerceService({ database, audit() {} })
  commerce.saveProduct({
    id: 'premium_30d', name: '30 天会员', description: '固定期限', priceCents: 1900,
    durationDays: 30, entitlementCode: 'premium', status: 'active'
  }, 'owner')
  const provider = mockModule.createMockPaymentAdapter()
  const payments = paymentModule.createPaymentService({ database, commerce, userAuth: auth, provider, audit() {} })
  return {
    database, directory, auth, commerce, provider, payments, userId: login.user.id,
    close() {
      database.close()
      fs.rmSync(directory, { recursive: true, force: true })
    }
  }
}

test('微信支付请求签名、应答验签和小程序调起签名闭环', async () => {
  const merchant = rsaKeys()
  const platform = rsaKeys()
  const apiV3Key = '0123456789abcdef0123456789abcdef'
  let verifiedRequest = false
  const { createWechatPayAdapter } = await import('../server/payments/wechat-pay.mjs')
  const adapter = createWechatPayAdapter({
    appId: 'wx-test-app',
    merchantId: '1900000001',
    merchantSerial: 'MERCHANT_SERIAL',
    privateKey: merchant.privateKey,
    platformPublicKeyId: 'PUB_KEY_ID_3000000001',
    platformPublicKey: platform.publicKey,
    apiV3Key,
    paymentNotifyUrl: 'https://example.test/api/payments/wechat/notify',
    refundNotifyUrl: 'https://example.test/api/payments/wechat/refund-notify',
    fetch: async (url, options) => {
      const authorization = options.headers.Authorization
      const values = Object.fromEntries([...authorization.matchAll(/(mchid|nonce_str|signature|timestamp|serial_no)="([^"]+)"/g)]
        .map((match) => [match[1], match[2]]))
      const requestTarget = `${url.pathname}${url.search}`
      verifiedRequest = crypto.verify(
        'RSA-SHA256',
        Buffer.from(`${options.method}\n${requestTarget}\n${values.timestamp}\n${values.nonce_str}\n${options.body}\n`),
        merchant.publicKey,
        Buffer.from(values.signature, 'base64')
      )
      assert.equal(values.mchid, '1900000001')
      assert.equal(values.serial_no, 'MERCHANT_SERIAL')
      const body = JSON.stringify({ prepay_id: 'wx-prepay-001' })
      const timestamp = String(Math.floor(Date.now() / 1000))
      const nonce = 'platform-response-nonce'
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Wechatpay-Serial': 'PUB_KEY_ID_3000000001',
          'Wechatpay-Timestamp': timestamp,
          'Wechatpay-Nonce': nonce,
          'Wechatpay-Signature': rsaSignature(platform.privateKey, `${timestamp}\n${nonce}\n${body}\n`)
        }
      })
    }
  })
  const created = await adapter.createPayment({
    order: { id: 'order-1', outTradeNo: 'KR202608300000000000000001', productName: '30 天会员', priceCents: 1900 },
    openId: 'openid-1',
    clientIp: '127.0.0.1'
  })
  assert.equal(verifiedRequest, true)
  assert.equal(created.prepayId, 'wx-prepay-001')
  const invocation = adapter.buildPaymentParameters(created.prepayId)
  assert.equal(crypto.verify(
    'RSA-SHA256',
    Buffer.from(`wx-test-app\n${invocation.timeStamp}\n${invocation.nonceStr}\n${invocation.package}\n`),
    merchant.publicKey,
    Buffer.from(invocation.paySign, 'base64')
  ), true)
})

test('微信支付通知先验签再用 APIv3 密钥解密，并拒绝签名探测流量', async () => {
  const merchant = rsaKeys()
  const platform = rsaKeys()
  const apiV3Key = '0123456789abcdef0123456789abcdef'
  const { createWechatPayAdapter } = await import('../server/payments/wechat-pay.mjs')
  const adapter = createWechatPayAdapter({
    appId: 'wx-test-app', merchantId: '1900000001', merchantSerial: 'SERIAL',
    privateKey: merchant.privateKey, platformPublicKeyId: 'PUB_KEY_ID_3000000001',
    platformPublicKey: platform.publicKey, apiV3Key,
    paymentNotifyUrl: 'https://example.test/payment', refundNotifyUrl: 'https://example.test/refund',
    fetch: async () => { throw new Error('not called') }
  })
  const resourceValue = {
    appid: 'wx-test-app', mchid: '1900000001', out_trade_no: 'KR123',
    transaction_id: 'WX123', trade_state: 'SUCCESS', amount: { total: 1900 }
  }
  const envelope = {
    id: 'notification-1', event_type: 'TRANSACTION.SUCCESS',
    resource: encryptedResource(resourceValue, apiV3Key)
  }
  const rawBody = Buffer.from(JSON.stringify(envelope))
  const timestamp = String(Math.floor(Date.now() / 1000))
  const nonce = 'callback-signature-nonce'
  const headers = {
    'wechatpay-serial': 'PUB_KEY_ID_3000000001',
    'wechatpay-timestamp': timestamp,
    'wechatpay-nonce': nonce,
    'wechatpay-signature': rsaSignature(platform.privateKey, `${timestamp}\n${nonce}\n${rawBody}\n`)
  }
  assert.deepEqual(adapter.verifyNotification(rawBody, headers).resource, resourceValue)
  assert.throws(() => adapter.verifyNotification(rawBody, {
    ...headers,
    'wechatpay-signature': `WECHATPAY/SIGNTEST/${headers['wechatpay-signature']}`
  }), /验签失败/)
})

test('模拟支付完成下单、权益顺延、全额退款回收和每日对账', async () => {
  const context = await paymentFixture()
  try {
    const first = context.commerce.createOrder(context.userId, {
      productId: 'premium_30d', idempotencyKey: 'payment_flow_first_001'
    })
    const prepared = await context.payments.preparePayment(context.userId, first.id, '127.0.0.1')
    assert.equal(prepared.payment.mock, true)
    assert.equal(prepared.order.status, 'pending')
    const paidFirst = context.payments.confirmMockPayment(context.userId, first.id)
    assert.equal(paidFirst.status, 'paid')

    const second = context.commerce.createOrder(context.userId, {
      productId: 'premium_30d', idempotencyKey: 'payment_flow_second_002'
    })
    await context.payments.preparePayment(context.userId, second.id, '127.0.0.1')
    context.payments.confirmMockPayment(context.userId, second.id)
    const beforeRefund = context.commerce.listEntitlements(context.userId)
      .sort((left, right) => left.startsAt.localeCompare(right.startsAt))
    assert.equal(beforeRefund[1].startsAt, beforeRefund[0].endsAt)

    const refund = await context.payments.initiateRefund(first.id, '自动化测试全额退款', 'owner')
    assert.equal(refund.status, 'succeeded')
    assert.equal(context.commerce.getOrder(context.userId, first.id).status, 'refunded')
    const afterRefund = context.commerce.listEntitlements(context.userId)
    assert.equal(afterRefund.filter((item) => item.status === 'revoked').length, 1)
    const active = afterRefund.find((item) => item.status === 'active')
    assert.ok(new Date(active.startsAt).getTime() <= Date.now() + 1000)
    const duplicate = await context.payments.initiateRefund(first.id, '重复退款请求', 'owner')
    assert.equal(duplicate.id, refund.id)

    const reconciliationDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date())
    const reconciliation = await context.payments.reconcile(reconciliationDate)
    assert.equal(reconciliation.status, 'matched')
    assert.equal(reconciliation.differenceCount, 0)
    assert.equal(reconciliation.providerTotalCents, 3800)
  } finally {
    context.close()
  }
})

test('微信交易账单解析金额为分且生产环境拒绝模拟支付', async () => {
  const { parseWechatTradeBill } = await import('../server/payments/wechat-pay.mjs')
  const { createPaymentProvider } = await import('../server/payments/payment-service.mjs')
  const bill = [
    '微信支付账单明细',
    '`交易时间,`微信支付订单号,`商户订单号,`交易状态,`订单金额',
    '`2026-08-30 10:00:00,`WX001,`KR001,`SUCCESS,`19.00',
    '总交易单数,1'
  ].join('\n')
  assert.deepEqual(parseWechatTradeBill(bill), [{
    outTradeNo: 'KR001', transactionId: 'WX001', state: 'SUCCESS', amountCents: 1900
  }])
  assert.throws(() => createPaymentProvider({ environment: 'production', providerName: 'mock' }), /禁止使用模拟支付/)
})

test('主动查单补发权益、关闭超时订单且数据库租约阻止并发任务', async () => {
  const context = await paymentFixture()
  try {
    const recovered = context.commerce.createOrder(context.userId, {
      productId: 'premium_30d', idempotencyKey: 'compensation_recovered_001'
    })
    await context.payments.preparePayment(context.userId, recovered.id, '127.0.0.1')
    context.provider.confirmPayment(recovered)
    const oldTime = new Date(Date.now() - 35 * 60 * 1000).toISOString()
    context.database.connection.prepare('UPDATE orders SET created_at = ? WHERE id = ?').run(oldTime, recovered.id)

    const expired = context.commerce.createOrder(context.userId, {
      productId: 'premium_30d', idempotencyKey: 'compensation_expired_002'
    })
    await context.payments.preparePayment(context.userId, expired.id, '127.0.0.1')
    context.database.connection.prepare('UPDATE orders SET created_at = ? WHERE id = ?').run(oldTime, expired.id)
    const summary = await context.payments.compensatePendingOrders()
    assert.equal(summary.paid, 1)
    assert.equal(summary.closed, 1)
    assert.equal(context.commerce.getOrder(context.userId, recovered.id).status, 'paid')
    assert.equal(context.commerce.getOrder(context.userId, expired.id).status, 'closed')
    assert.equal(context.commerce.hasEntitlement(context.userId, 'premium'), true)

    const { createJobRunner } = await import('../server/jobs/job-runner.mjs')
    const firstRunner = createJobRunner({ database: context.database, payments: context.payments })
    const secondRunner = createJobRunner({ database: context.database, payments: context.payments })
    let release
    const held = firstRunner.withLease('lease-test', 10000, () => new Promise((resolve) => { release = resolve }))
    const skipped = await secondRunner.withLease('lease-test', 10000, async () => ({ executed: true }))
    assert.deepEqual(skipped, { skipped: true, reason: 'lease-held' })
    release({ executed: true })
    assert.deepEqual(await held, { executed: true })
  } finally {
    context.close()
  }
})
