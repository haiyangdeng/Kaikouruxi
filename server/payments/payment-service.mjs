import crypto from 'node:crypto'
import fs from 'node:fs'
import { createMockPaymentAdapter } from './mock-payment.mjs'
import { createWechatPayAdapter } from './wechat-pay.mjs'
import { createDisabledPaymentAdapter } from './disabled-payment.mjs'

function paymentError(message, statusCode = 400, type = 'payment') {
  return Object.assign(new Error(message), { statusCode, type })
}

function readSecretFile(filePath, name) {
  const normalized = String(filePath || '').trim()
  if (!normalized) throw new Error(`微信支付缺少配置：${name}`)
  return fs.readFileSync(normalized, 'utf8')
}

function tradeDateRange(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw paymentError('对账日期格式无效')
  const start = new Date(`${date}T00:00:00+08:00`)
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000)
  if (Number.isNaN(start.getTime())) throw paymentError('对账日期无效')
  return { start: start.toISOString(), end: end.toISOString() }
}

function refundNumber() {
  const date = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
  return `RF${date}${crypto.randomBytes(7).toString('hex')}`
}

function publicRefund(row) {
  return {
    id: row.id,
    outRefundNo: row.out_refund_no,
    orderId: row.order_id,
    amountCents: row.amount_cents,
    status: row.status,
    reason: row.reason,
    providerRefundId: row.provider_refund_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    succeededAt: row.succeeded_at
  }
}

function normalizePaymentResult(result) {
  return {
    outTradeNo: result.out_trade_no,
    transactionId: result.transaction_id,
    state: result.trade_state,
    paidAt: result.success_time || result.time_end,
    amountCents: result.amount && Number(result.amount.total),
    merchantId: result.mchid,
    appId: result.appid
  }
}

function normalizeRefundResult(result) {
  return {
    outRefundNo: result.out_refund_no,
    providerRefundId: result.refund_id,
    state: result.refund_status || result.status,
    succeededAt: result.success_time,
    amountCents: result.amount && Number(result.amount.refund)
  }
}

export class PaymentService {
  constructor(options) {
    this.database = options.database
    this.commerce = options.commerce
    this.userAuth = options.userAuth
    this.provider = options.provider
    this.audit = options.audit || (() => {})
  }

  publicConfiguration() {
    return {
      provider: this.provider.kind,
      enabled: this.provider.kind !== 'disabled',
      mock: this.provider.kind === 'mock'
    }
  }

  assertAvailable() {
    if (this.provider.kind === 'disabled') {
      throw paymentError('支付服务尚未配置，请稍后再试', 503, 'payment-unavailable')
    }
  }

  async preparePayment(userId, orderId, clientIp) {
    this.assertAvailable()
    let order = this.commerce.getOrder(userId, orderId)
    if (order.status === 'paid' || order.status === 'refunded') return { order, payment: null }
    if (!['pending', 'payment_error'].includes(order.status)) {
      throw paymentError('当前订单状态不能发起支付', 409, 'invalid-order-transition')
    }
    let prepayId = this.database.connection.prepare('SELECT provider_prepay_id FROM orders WHERE id = ?').get(order.id).provider_prepay_id
    if (!prepayId) {
      try {
        const result = await this.provider.createPayment({
          order,
          openId: this.userAuth.decryptExternalId(userId),
          clientIp
        })
        prepayId = result.prepayId
        this.database.connection.prepare(`
          UPDATE orders SET provider_prepay_id = ?, status = 'pending', updated_at = ? WHERE id = ?
        `).run(prepayId, new Date().toISOString(), order.id)
      } catch (error) {
        this.database.connection.prepare(`
          UPDATE orders SET status = 'payment_error', updated_at = ? WHERE id = ? AND status IN ('pending', 'payment_error')
        `).run(new Date().toISOString(), order.id)
        throw error
      }
    }
    order = this.commerce.getOrder(userId, order.id)
    return {
      order,
      provider: this.provider.kind,
      payment: this.provider.buildPaymentParameters(prepayId)
    }
  }

  applyPaymentResult(result, metadata = {}) {
    const normalized = normalizePaymentResult(result)
    if (normalized.state !== 'SUCCESS') return null
    if (!normalized.outTradeNo || !normalized.transactionId || !Number.isSafeInteger(normalized.amountCents)) {
      throw paymentError('支付结果字段不完整', 400, 'invalid-payment-result')
    }
    return this.commerce.markOrderPaid({
      outTradeNo: normalized.outTradeNo,
      amountCents: normalized.amountCents,
      providerTransactionId: normalized.transactionId,
      paidAt: normalized.paidAt || new Date().toISOString(),
      notificationId: metadata.notificationId,
      provider: this.provider.kind
    })
  }

  async refreshOrder(userId, orderId) {
    const order = this.commerce.getOrder(userId, orderId)
    if (order.status === 'paid' || order.status === 'refunded') return order
    const result = await this.provider.queryOrder(order.outTradeNo)
    this.applyPaymentResult(result)
    return this.commerce.getOrder(userId, order.id)
  }

  applyUnpaidOrderState(orderId, state) {
    const now = new Date().toISOString()
    if (['CLOSED', 'REVOKED'].includes(state)) {
      this.database.connection.prepare(`
        UPDATE orders SET status = 'closed', closed_at = ?, updated_at = ?
        WHERE id = ? AND status IN ('pending', 'payment_error')
      `).run(now, now, orderId)
    } else if (state === 'PAYERROR') {
      this.database.connection.prepare(`
        UPDATE orders SET status = 'payment_error', updated_at = ?
        WHERE id = ? AND status = 'pending'
      `).run(now, orderId)
    }
  }

  async compensatePendingOrders(options = {}) {
    const now = Date.now()
    const queryBefore = new Date(now - (options.minimumAgeMs || 2 * 60 * 1000)).toISOString()
    const closeBefore = new Date(now - (options.closeAfterMs || 30 * 60 * 1000)).toISOString()
    const rows = this.database.connection.prepare(`
      SELECT * FROM orders
      WHERE status IN ('pending', 'payment_error') AND provider_prepay_id IS NOT NULL AND created_at <= ?
      ORDER BY created_at LIMIT ?
    `).all(queryBefore, Math.min(Math.max(Number(options.limit) || 50, 1), 200))
    const summary = { checked: rows.length, paid: 0, closed: 0, unchanged: 0, failed: 0 }
    for (const row of rows) {
      try {
        const result = await this.provider.queryOrder(row.out_trade_no)
        const paid = this.applyPaymentResult(result)
        if (paid) {
          summary.paid += 1
        } else if (row.created_at <= closeBefore && ['NOTPAY', 'USERPAYING'].includes(result.trade_state)) {
          await this.provider.closeOrder(row.out_trade_no)
          this.applyUnpaidOrderState(row.id, 'CLOSED')
          summary.closed += 1
        } else if (['CLOSED', 'REVOKED', 'PAYERROR'].includes(result.trade_state)) {
          this.applyUnpaidOrderState(row.id, result.trade_state)
          if (['CLOSED', 'REVOKED'].includes(result.trade_state)) summary.closed += 1
          else summary.unchanged += 1
        } else {
          summary.unchanged += 1
        }
      } catch (error) {
        summary.failed += 1
      }
    }
    return summary
  }

  confirmMockPayment(userId, orderId) {
    if (this.provider.kind !== 'mock' || typeof this.provider.confirmPayment !== 'function') {
      throw paymentError('模拟支付接口不可用', 404, 'mock-payment-disabled')
    }
    const order = this.commerce.getOrder(userId, orderId)
    if (order.status === 'paid') return order
    this.applyPaymentResult(this.provider.confirmPayment(order))
    return this.commerce.getOrder(userId, order.id)
  }

  handlePaymentNotification(rawBody, headers) {
    const { envelope, resource } = this.provider.verifyNotification(rawBody, headers)
    if (!envelope.id || !envelope.event_type) throw paymentError('支付通知字段不完整', 400, 'invalid-payment-notification')
    const existing = this.database.connection.prepare('SELECT result FROM payment_notifications WHERE notification_id = ?').get(envelope.id)
    if (existing) return { deduplicated: true, result: existing.result }
    let result = 'ignored'
    if (envelope.event_type === 'TRANSACTION.SUCCESS') {
      const normalized = normalizePaymentResult(resource)
      if (this.provider.kind === 'wechat') {
        if (normalized.appId !== this.provider.appId || normalized.merchantId !== this.provider.merchantId) {
          throw paymentError('支付通知商户身份不匹配', 400, 'invalid-payment-notification')
        }
      }
      this.applyPaymentResult(resource, { notificationId: envelope.id })
      result = 'processed'
    }
    this.database.connection.prepare(`
      INSERT INTO payment_notifications (notification_id, event_type, result, processed_at)
      VALUES (?, ?, ?, ?)
    `).run(envelope.id, envelope.event_type, result, new Date().toISOString())
    return { deduplicated: false, result }
  }

  initiateRefund(orderId, reason, actor) {
    const normalizedReason = String(reason || '').trim()
    if (!normalizedReason || normalizedReason.length > 80) throw paymentError('退款原因不能为空且不能超过 80 字')
    let refund
    let order
    this.database.transaction(() => {
      const orderRow = this.database.connection.prepare('SELECT * FROM orders WHERE id = ?').get(orderId)
      if (!orderRow) throw paymentError('订单不存在', 404, 'order-not-found')
      order = this.commerce.getAdminOrder(orderId)
      const existing = this.database.connection.prepare(`
        SELECT * FROM refunds WHERE order_id = ? AND status IN ('pending', 'processing', 'succeeded') ORDER BY created_at DESC LIMIT 1
      `).get(orderId)
      if (existing) {
        refund = publicRefund(existing)
        return
      }
      if (orderRow.status !== 'paid') throw paymentError('只有已支付订单可以退款', 409, 'invalid-order-transition')
      const now = new Date().toISOString()
      const row = {
        id: crypto.randomUUID(),
        outRefundNo: refundNumber()
      }
      this.database.connection.prepare(`
        INSERT INTO refunds (
          id, out_refund_no, order_id, amount_cents, status, reason, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)
      `).run(row.id, row.outRefundNo, orderId, orderRow.price_cents, normalizedReason, now, now)
      this.database.connection.prepare("UPDATE orders SET status = 'refunding', updated_at = ? WHERE id = ?").run(now, orderId)
      refund = publicRefund(this.database.connection.prepare('SELECT * FROM refunds WHERE id = ?').get(row.id))
    })()
    if (refund.status !== 'pending') return Promise.resolve(refund)
    return this.provider.createRefund({ refund, order }).then((result) => {
      const updated = this.applyRefundResult(result)
      this.audit(actor, 'refund-order', 'order', orderId, `${refund.outRefundNo}:${updated.status}`)
      return updated
    }).catch((error) => {
      this.database.connection.prepare(`
        UPDATE refunds SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'pending'
      `).run(new Date().toISOString(), refund.id)
      throw error
    })
  }

  applyRefundResult(result) {
    const normalized = normalizeRefundResult(result)
    const refundRow = this.database.connection.prepare('SELECT * FROM refunds WHERE out_refund_no = ?').get(normalized.outRefundNo)
    if (!refundRow) throw paymentError('退款单不存在', 404, 'refund-not-found')
    if (normalized.amountCents !== undefined && normalized.amountCents !== refundRow.amount_cents) {
      throw paymentError('退款金额与退款单不一致', 409, 'refund-amount-mismatch')
    }
    if (normalized.state === 'SUCCESS') {
      this.commerce.markOrderRefunded({
        outRefundNo: normalized.outRefundNo,
        providerRefundId: normalized.providerRefundId,
        amountCents: refundRow.amount_cents,
        succeededAt: normalized.succeededAt || new Date().toISOString()
      })
    } else {
      const status = ['CLOSED', 'ABNORMAL'].includes(normalized.state) ? 'failed' : 'processing'
      this.database.connection.prepare(`
        UPDATE refunds SET provider_refund_id = COALESCE(?, provider_refund_id), status = ?, updated_at = ? WHERE id = ?
      `).run(normalized.providerRefundId || null, status, new Date().toISOString(), refundRow.id)
      if (status === 'failed') {
        this.database.connection.prepare(`
          UPDATE orders SET status = 'paid', updated_at = ? WHERE id = ? AND status = 'refunding'
        `).run(new Date().toISOString(), refundRow.order_id)
      }
    }
    return publicRefund(this.database.connection.prepare('SELECT * FROM refunds WHERE id = ?').get(refundRow.id))
  }

  async refreshRefund(refundId) {
    const refund = this.database.connection.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId)
    if (!refund) throw paymentError('退款单不存在', 404, 'refund-not-found')
    if (refund.status === 'succeeded') return publicRefund(refund)
    const result = await this.provider.queryRefund(refund.out_refund_no)
    return this.applyRefundResult(result)
  }

  async compensateRefunds(options = {}) {
    const rows = this.database.connection.prepare(`
      SELECT * FROM refunds WHERE status IN ('pending', 'processing') ORDER BY created_at LIMIT ?
    `).all(Math.min(Math.max(Number(options.limit) || 50, 1), 200))
    const summary = { checked: rows.length, succeeded: 0, processing: 0, failed: 0 }
    for (const row of rows) {
      try {
        const result = await this.provider.queryRefund(row.out_refund_no)
        const updated = this.applyRefundResult(result)
        if (updated.status === 'succeeded') summary.succeeded += 1
        else summary.processing += 1
      } catch (error) {
        summary.failed += 1
      }
    }
    return summary
  }

  handleRefundNotification(rawBody, headers) {
    const { envelope, resource } = this.provider.verifyNotification(rawBody, headers)
    if (!envelope.id || !envelope.event_type) throw paymentError('退款通知字段不完整', 400, 'invalid-refund-notification')
    const existing = this.database.connection.prepare('SELECT result FROM payment_notifications WHERE notification_id = ?').get(envelope.id)
    if (existing) return { deduplicated: true, result: existing.result }
    let result = 'ignored'
    if (envelope.event_type.startsWith('REFUND.')) {
      this.applyRefundResult(resource)
      result = 'processed'
    }
    this.database.connection.prepare(`
      INSERT INTO payment_notifications (notification_id, event_type, result, processed_at)
      VALUES (?, ?, ?, ?)
    `).run(envelope.id, envelope.event_type, result, new Date().toISOString())
    return { deduplicated: false, result }
  }

  async reconcile(reconciliationDate) {
    const range = tradeDateRange(reconciliationDate)
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    this.database.connection.prepare(`
      INSERT INTO reconciliation_runs (
        id, reconciliation_date, status, created_at
      ) VALUES (?, ?, 'running', ?)
      ON CONFLICT(reconciliation_date) DO UPDATE SET
        id = excluded.id, status = 'running', details_json = '{}', created_at = excluded.created_at, completed_at = NULL
    `).run(id, reconciliationDate, now)
    try {
      const providerRows = (await this.provider.getTradeBill(reconciliationDate)).filter((row) => row.state === 'SUCCESS')
      const localRows = this.database.connection.prepare(`
        SELECT orders.out_trade_no AS outTradeNo,
          payment_transactions.provider_transaction_id AS transactionId,
          payment_transactions.amount_cents AS amountCents
        FROM payment_transactions
        JOIN orders ON orders.id = payment_transactions.order_id
        WHERE payment_transactions.paid_at >= ? AND payment_transactions.paid_at < ?
      `).all(range.start, range.end)
      const providerByOrder = new Map(providerRows.map((row) => [row.outTradeNo, row]))
      const localByOrder = new Map(localRows.map((row) => [row.outTradeNo, row]))
      const differences = []
      for (const row of providerRows) {
        const local = localByOrder.get(row.outTradeNo)
        if (!local) differences.push({ type: 'provider-only', outTradeNo: row.outTradeNo, amountCents: row.amountCents })
        else if (local.amountCents !== row.amountCents || local.transactionId !== row.transactionId) {
          differences.push({ type: 'mismatch', outTradeNo: row.outTradeNo, provider: row, local })
        }
      }
      for (const row of localRows) {
        if (!providerByOrder.has(row.outTradeNo)) differences.push({ type: 'local-only', outTradeNo: row.outTradeNo, amountCents: row.amountCents })
      }
      const providerTotal = providerRows.reduce((sum, row) => sum + row.amountCents, 0)
      const localTotal = localRows.reduce((sum, row) => sum + row.amountCents, 0)
      const status = differences.length ? 'difference' : 'matched'
      const completedAt = new Date().toISOString()
      const details = { providerCount: providerRows.length, localCount: localRows.length, differences }
      this.database.connection.prepare(`
        UPDATE reconciliation_runs SET provider_total_cents = ?, local_total_cents = ?,
          difference_count = ?, status = ?, details_json = ?, completed_at = ?
        WHERE reconciliation_date = ?
      `).run(providerTotal, localTotal, differences.length, status, JSON.stringify(details), completedAt, reconciliationDate)
      return this.getReconciliation(reconciliationDate)
    } catch (error) {
      this.database.connection.prepare(`
        UPDATE reconciliation_runs SET status = 'failed', details_json = ?, completed_at = ? WHERE reconciliation_date = ?
      `).run(JSON.stringify({ message: error.message }), new Date().toISOString(), reconciliationDate)
      throw error
    }
  }

  getReconciliation(reconciliationDate) {
    const row = this.database.connection.prepare(`
      SELECT * FROM reconciliation_runs WHERE reconciliation_date = ?
    `).get(reconciliationDate)
    if (!row) throw paymentError('对账记录不存在', 404, 'reconciliation-not-found')
    return {
      id: row.id,
      reconciliationDate: row.reconciliation_date,
      providerTotalCents: row.provider_total_cents,
      localTotalCents: row.local_total_cents,
      differenceCount: row.difference_count,
      status: row.status,
      details: JSON.parse(row.details_json),
      createdAt: row.created_at,
      completedAt: row.completed_at
    }
  }

  listReconciliations() {
    return this.database.connection.prepare(`
      SELECT reconciliation_date FROM reconciliation_runs ORDER BY reconciliation_date DESC LIMIT 100
    `).all().map((row) => this.getReconciliation(row.reconciliation_date))
  }
}

export function createPaymentProvider(options = {}) {
  const environment = options.environment || process.env.NODE_ENV || 'development'
  const providerName = options.providerName || process.env.KAIKOU_PAYMENT_PROVIDER || (environment === 'production' ? 'disabled' : 'mock')
  if (providerName === 'disabled') return createDisabledPaymentAdapter()
  if (providerName === 'mock') {
    if (environment === 'production') throw new Error('生产环境禁止使用模拟支付')
    return createMockPaymentAdapter()
  }
  if (!['wechat', 'wechat-v3'].includes(providerName)) throw new Error(`不支持的支付服务：${providerName}`)
  return createWechatPayAdapter({
    appId: options.appId || process.env.KAIKOU_WECHAT_APP_ID,
    merchantId: options.merchantId || process.env.KAIKOU_WECHAT_PAY_MCH_ID,
    merchantSerial: options.merchantSerial || process.env.KAIKOU_WECHAT_PAY_CERT_SERIAL,
    privateKey: options.privateKey || readSecretFile(
      options.privateKeyPath || process.env.KAIKOU_WECHAT_PAY_PRIVATE_KEY_PATH,
      'KAIKOU_WECHAT_PAY_PRIVATE_KEY_PATH'
    ),
    platformPublicKeyId: options.platformPublicKeyId || process.env.KAIKOU_WECHAT_PAY_PUBLIC_KEY_ID,
    platformPublicKey: options.platformPublicKey || readSecretFile(
      options.platformPublicKeyPath || process.env.KAIKOU_WECHAT_PAY_PUBLIC_KEY_PATH,
      'KAIKOU_WECHAT_PAY_PUBLIC_KEY_PATH'
    ),
    apiV3Key: options.apiV3Key || process.env.KAIKOU_WECHAT_PAY_API_V3_KEY,
    paymentNotifyUrl: options.paymentNotifyUrl || process.env.KAIKOU_WECHAT_PAY_NOTIFY_URL,
    refundNotifyUrl: options.refundNotifyUrl || process.env.KAIKOU_WECHAT_PAY_REFUND_NOTIFY_URL,
    fetch: options.fetch,
    baseUrl: options.baseUrl
  })
}

export function createPaymentService(options) {
  return new PaymentService(options)
}
