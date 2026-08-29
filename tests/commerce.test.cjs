const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

async function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kaikou-commerce-test-'))
  const [{ openDatabase }, { createUserAuthService }, { createCommerceService }, { readCatalog, enrichCatalog }] = await Promise.all([
    import('../server/db/database.mjs'),
    import('../server/auth/user-auth.mjs'),
    import('../server/commerce/commerce.mjs'),
    import('../scripts/content-utils.mjs')
  ])
  const database = openDatabase({ filePath: path.join(directory, 'commerce.sqlite') })
  let externalId = 'commerce-user-one'
  const auth = createUserAuthService({
    database,
    environment: 'test',
    loginProvider: { exchange: async () => ({ externalId }) },
    lookupKey: 'commerce-lookup-key-that-is-long-enough-for-automated-tests',
    encryptionKey: Buffer.alloc(32, 4).toString('base64')
  })
  const first = await auth.login({})
  externalId = 'commerce-user-two'
  const second = await auth.login({})
  const service = createCommerceService({ database, audit() {} })
  return {
    database,
    directory,
    service,
    firstUserId: first.user.id,
    secondUserId: second.user.id,
    catalog: enrichCatalog(readCatalog()),
    close() {
      database.close()
      fs.rmSync(directory, { recursive: true, force: true })
    }
  }
}

test('商品修改不会改变已有订单快照且下单幂等', async () => {
  const context = await fixture()
  try {
    context.service.saveProduct({
      id: 'premium_30d',
      name: '30 天会员',
      description: '固定期限，不自动续费',
      priceCents: 1900,
      durationDays: 30,
      entitlementCode: 'premium',
      status: 'active'
    }, 'owner')
    const order = context.service.createOrder(context.firstUserId, {
      productId: 'premium_30d',
      idempotencyKey: 'purchase_attempt_001'
    })
    const duplicate = context.service.createOrder(context.firstUserId, {
      productId: 'premium_30d',
      idempotencyKey: 'purchase_attempt_001'
    })
    assert.equal(duplicate.id, order.id)

    context.service.saveProduct({
      id: 'premium_30d',
      name: '30 天会员新价格',
      description: '价格调整',
      priceCents: 2900,
      durationDays: 30,
      entitlementCode: 'premium',
      status: 'active'
    }, 'owner')
    const snapshot = context.service.getOrder(context.firstUserId, order.id)
    assert.equal(snapshot.priceCents, 1900)
    assert.equal(snapshot.productName, '30 天会员')
    assert.throws(() => context.service.getOrder(context.secondUserId, order.id), /订单不存在/)
  } finally {
    context.close()
  }
})

test('支付确认幂等发放权益且后续购买顺延有效期', async () => {
  const context = await fixture()
  try {
    context.service.saveProduct({
      id: 'premium_30d', name: '30 天会员', description: '', priceCents: 1900,
      durationDays: 30, entitlementCode: 'premium', status: 'active'
    }, 'owner')
    const firstOrder = context.service.createOrder(context.firstUserId, {
      productId: 'premium_30d', idempotencyKey: 'entitlement_purchase_001'
    })
    context.service.markOrderPaid({
      outTradeNo: firstOrder.outTradeNo,
      amountCents: 1900,
      providerTransactionId: 'wechat_transaction_001',
      notificationId: 'notification_001',
      provider: 'mock'
    })
    context.service.markOrderPaid({
      outTradeNo: firstOrder.outTradeNo,
      amountCents: 1900,
      providerTransactionId: 'wechat_transaction_001',
      notificationId: 'notification_001',
      provider: 'mock'
    })
    assert.equal(context.database.connection.prepare('SELECT COUNT(*) AS count FROM payment_transactions').get().count, 1)
    assert.equal(context.database.connection.prepare('SELECT COUNT(*) AS count FROM entitlements').get().count, 1)
    const firstEntitlement = context.service.listEntitlements(context.firstUserId)[0]
    assert.equal(firstEntitlement.status, 'active')

    const secondOrder = context.service.createOrder(context.firstUserId, {
      productId: 'premium_30d', idempotencyKey: 'entitlement_purchase_002'
    })
    context.service.markOrderPaid({
      outTradeNo: secondOrder.outTradeNo,
      amountCents: 1900,
      providerTransactionId: 'wechat_transaction_002',
      provider: 'mock'
    })
    const entitlements = context.service.listEntitlements(context.firstUserId)
      .sort((left, right) => left.startsAt.localeCompare(right.startsAt))
    assert.equal(entitlements.length, 2)
    assert.equal(entitlements[1].startsAt, entitlements[0].endsAt)
    assert.equal(context.service.hasEntitlement(context.firstUserId, 'premium'), true)
  } finally {
    context.close()
  }
})

test('会员课程对匿名用户隐藏句子，对有效会员开放', async () => {
  const context = await fixture()
  try {
    const lesson = context.catalog.scenes[0].lessons[0]
    lesson.accessTier = 'premium'
    lesson.requiredEntitlement = 'premium'
    const anonymous = context.service.catalogForUser(context.catalog, null)
    const anonymousLesson = anonymous.scenes[0].lessons[0]
    assert.equal(anonymousLesson.locked, true)
    assert.equal(anonymousLesson.sentences.length, 0)
    assert.equal(anonymousLesson.sentenceCount, 6)

    context.service.saveProduct({
      id: 'premium_7d', name: '7 天会员', description: '', priceCents: 600,
      durationDays: 7, entitlementCode: 'premium', status: 'active'
    }, 'owner')
    const order = context.service.createOrder(context.firstUserId, {
      productId: 'premium_7d', idempotencyKey: 'catalog_access_001'
    })
    context.service.markOrderPaid({
      outTradeNo: order.outTradeNo,
      amountCents: 600,
      providerTransactionId: 'wechat_catalog_access_001',
      provider: 'mock'
    })
    const member = context.service.catalogForUser(context.catalog, context.firstUserId)
    assert.equal(member.scenes[0].lessons[0].locked, false)
    assert.equal(member.scenes[0].lessons[0].sentences.length, 6)
  } finally {
    context.close()
  }
})

test('商品和支付金额执行服务端校验', async () => {
  const context = await fixture()
  try {
    assert.throws(() => context.service.saveProduct({
      id: 'bad', name: '错误商品', priceCents: 0, durationDays: 0, status: 'active'
    }, 'owner'), /价格无效/)
    context.service.saveProduct({
      id: 'premium_30d', name: '30 天会员', description: '', priceCents: 1900,
      durationDays: 30, entitlementCode: 'premium', status: 'active'
    }, 'owner')
    const order = context.service.createOrder(context.firstUserId, {
      productId: 'premium_30d', idempotencyKey: 'amount_mismatch_001'
    })
    assert.throws(() => context.service.markOrderPaid({
      outTradeNo: order.outTradeNo,
      amountCents: 1,
      providerTransactionId: 'wrong_amount_transaction'
    }), /金额与订单不一致/)
    assert.equal(context.service.getOrder(context.firstUserId, order.id).status, 'pending')
  } finally {
    context.close()
  }
})
