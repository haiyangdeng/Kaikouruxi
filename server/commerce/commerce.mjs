import crypto from 'node:crypto'

function businessError(message, statusCode = 400, type = 'commerce') {
  return Object.assign(new Error(message), { statusCode, type })
}

function productId(value) {
  const id = String(value || '').trim()
  if (!/^[a-z][a-z0-9_-]{2,63}$/.test(id)) throw businessError('商品 ID 无效')
  return id
}

function productInput(value, existing) {
  const name = String(value.name || '').trim()
  const description = String(value.description || '').trim()
  const priceCents = Math.trunc(Number(value.priceCents))
  const durationDays = Math.trunc(Number(value.durationDays))
  const entitlementCode = String(value.entitlementCode || 'premium').trim()
  const status = value.status || existing && existing.status || 'draft'
  if (!name || name.length > 80) throw businessError('商品名称不能为空且不能超过 80 字')
  if (description.length > 500) throw businessError('商品说明不能超过 500 字')
  if (!Number.isInteger(priceCents) || priceCents < 1 || priceCents > 10000000) throw businessError('商品价格无效')
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650) throw businessError('权益有效天数无效')
  if (!/^[a-z][a-z0-9_-]{2,63}$/.test(entitlementCode)) throw businessError('权益代码无效')
  if (!['draft', 'active', 'inactive'].includes(status)) throw businessError('商品状态无效')
  return { name, description, priceCents, durationDays, entitlementCode, status }
}

function publicProduct(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    priceCents: row.price_cents,
    durationDays: row.duration_days,
    entitlementCode: row.entitlement_code,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function publicOrder(row) {
  return {
    id: row.id,
    outTradeNo: row.out_trade_no,
    userId: row.user_id,
    productId: row.product_id,
    productName: row.product_name,
    priceCents: row.price_cents,
    durationDays: row.duration_days,
    entitlementCode: row.entitlement_code,
    status: row.status,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    closedAt: row.closed_at,
    updatedAt: row.updated_at
  }
}

function tradeNumber() {
  const date = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
  return `KR${date}${crypto.randomBytes(7).toString('hex')}`
}

function addDays(isoValue, days) {
  return new Date(new Date(isoValue).getTime() + days * 24 * 60 * 60 * 1000).toISOString()
}

export class CommerceService {
  constructor(options) {
    this.database = options.database
    this.audit = options.audit
  }

  listProducts(options = {}) {
    const rows = options.publicOnly
      ? this.database.connection.prepare("SELECT * FROM products WHERE status = 'active' ORDER BY price_cents, created_at").all()
      : this.database.connection.prepare('SELECT * FROM products ORDER BY created_at DESC').all()
    return rows.map(publicProduct)
  }

  saveProduct(value, actor) {
    const id = productId(value.id)
    const existing = this.database.connection.prepare('SELECT * FROM products WHERE id = ?').get(id)
    const normalized = productInput(value, existing)
    const now = new Date().toISOString()
    this.database.connection.prepare(`
      INSERT INTO products (
        id, name, description, price_cents, duration_days, entitlement_code,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        description = excluded.description,
        price_cents = excluded.price_cents,
        duration_days = excluded.duration_days,
        entitlement_code = excluded.entitlement_code,
        status = excluded.status,
        updated_at = excluded.updated_at
    `).run(
      id, normalized.name, normalized.description, normalized.priceCents,
      normalized.durationDays, normalized.entitlementCode, normalized.status,
      existing ? existing.created_at : now, now
    )
    this.audit(actor, existing ? 'update-product' : 'create-product', 'product', id, normalized.name)
    return publicProduct(this.database.connection.prepare('SELECT * FROM products WHERE id = ?').get(id))
  }

  createOrder(userId, value) {
    const idempotencyKey = String(value.idempotencyKey || '').trim()
    if (!/^[a-zA-Z0-9:_-]{8,120}$/.test(idempotencyKey)) throw businessError('下单幂等键无效')
    const existing = this.database.connection.prepare(`
      SELECT * FROM orders WHERE user_id = ? AND idempotency_key = ?
    `).get(userId, idempotencyKey)
    if (existing) return publicOrder(existing)
    const product = this.database.connection.prepare("SELECT * FROM products WHERE id = ? AND status = 'active'")
      .get(productId(value.productId))
    if (!product) throw businessError('商品不存在或已下架', 404, 'product-unavailable')
    const now = new Date().toISOString()
    const order = {
      id: crypto.randomUUID(),
      outTradeNo: tradeNumber()
    }
    this.database.connection.prepare(`
      INSERT INTO orders (
        id, out_trade_no, user_id, product_id, product_name, price_cents,
        duration_days, entitlement_code, status, idempotency_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
    `).run(
      order.id, order.outTradeNo, userId, product.id, product.name, product.price_cents,
      product.duration_days, product.entitlement_code, idempotencyKey, now, now
    )
    return this.getOrder(userId, order.id)
  }

  getOrder(userId, orderId) {
    const row = this.database.connection.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, userId)
    if (!row) throw businessError('订单不存在', 404, 'order-not-found')
    return publicOrder(row)
  }

  listUserOrders(userId) {
    return this.database.connection.prepare(`
      SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50
    `).all(userId).map(publicOrder)
  }

  getOrderByTradeNumber(outTradeNo) {
    const row = this.database.connection.prepare('SELECT * FROM orders WHERE out_trade_no = ?').get(outTradeNo)
    return row ? publicOrder(row) : null
  }

  listOrders(options = {}) {
    const status = ['pending', 'paid', 'closed', 'payment_error', 'refunding', 'refunded'].includes(options.status)
      ? options.status
      : ''
    const query = String(options.query || '').replace(/[%_]/g, '').trim()
    const where = []
    const parameters = []
    if (status) { where.push('status = ?'); parameters.push(status) }
    if (query) {
      where.push('(out_trade_no LIKE ? OR id LIKE ? OR user_id LIKE ?)')
      parameters.push(`${query}%`, `${query}%`, `${query}%`)
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
    return this.database.connection.prepare(`
      SELECT * FROM orders ${clause} ORDER BY created_at DESC LIMIT 100
    `).all(...parameters).map(publicOrder)
  }

  getAdminOrder(orderId) {
    const row = this.database.connection.prepare('SELECT * FROM orders WHERE id = ?').get(orderId)
    if (!row) throw businessError('订单不存在', 404, 'order-not-found')
    const order = publicOrder(row)
    order.paymentTransactions = this.database.connection.prepare(`
      SELECT provider_transaction_id AS providerTransactionId, provider,
        amount_cents AS amountCents, status, paid_at AS paidAt
      FROM payment_transactions WHERE order_id = ? ORDER BY created_at
    `).all(orderId)
    order.entitlement = this.database.connection.prepare(`
      SELECT id, code, starts_at AS startsAt, ends_at AS endsAt, status
      FROM entitlements WHERE source_order_id = ?
    `).get(orderId) || null
    order.refunds = this.database.connection.prepare(`
      SELECT id, out_refund_no AS outRefundNo, amount_cents AS amountCents,
        status, reason, created_at AS createdAt, succeeded_at AS succeededAt
      FROM refunds WHERE order_id = ? ORDER BY created_at DESC
    `).all(orderId)
    return order
  }

  listEntitlements(userId) {
    const now = new Date().toISOString()
    this.database.connection.prepare(`
      UPDATE entitlements SET status = 'expired', updated_at = ?
      WHERE user_id = ? AND status = 'active' AND ends_at <= ?
    `).run(now, userId, now)
    return this.database.connection.prepare(`
      SELECT id, code, starts_at AS startsAt, ends_at AS endsAt,
        status, source_order_id AS sourceOrderId
      FROM entitlements WHERE user_id = ? ORDER BY ends_at DESC
    `).all(userId)
  }

  hasEntitlement(userId, code) {
    if (!userId) return false
    return Boolean(this.database.connection.prepare(`
      SELECT 1 FROM entitlements
      WHERE user_id = ? AND code = ? AND status = 'active' AND ends_at > ? LIMIT 1
    `).get(userId, code, new Date().toISOString()))
  }

  canAccessLesson(userId, lesson) {
    if (!lesson || (lesson.accessTier || 'free') === 'free') return true
    return this.hasEntitlement(userId, lesson.requiredEntitlement || 'premium')
  }

  catalogForUser(catalog, userId) {
    const next = structuredClone(catalog)
    for (const scene of next.scenes || []) {
      for (const lesson of scene.lessons || []) {
        lesson.accessTier = lesson.accessTier || 'free'
        lesson.requiredEntitlement = lesson.requiredEntitlement || 'premium'
        lesson.sentenceCount = (lesson.sentences || []).length
        lesson.locked = !this.canAccessLesson(userId, lesson)
        if (lesson.locked) lesson.sentences = []
      }
    }
    return next
  }

  markOrderPaid(value) {
    const now = value.paidAt || new Date().toISOString()
    let order
    this.database.transaction(() => {
      const row = this.database.connection.prepare('SELECT * FROM orders WHERE out_trade_no = ?').get(value.outTradeNo)
      if (!row) throw businessError('支付订单不存在', 404, 'order-not-found')
      if (Number(value.amountCents) !== row.price_cents) throw businessError('支付金额与订单不一致', 409, 'payment-amount-mismatch')
      if (row.status === 'paid') {
        const transaction = this.database.connection.prepare(`
          SELECT provider_transaction_id, amount_cents FROM payment_transactions WHERE order_id = ?
        `).get(row.id)
        if (!transaction || transaction.provider_transaction_id !== String(value.providerTransactionId || '') || transaction.amount_cents !== row.price_cents) {
          throw businessError('重复支付结果与原交易不一致', 409, 'payment-transaction-mismatch')
        }
        order = row
        return
      }
      if (row.status !== 'pending' && row.status !== 'payment_error') {
        throw businessError('当前订单状态不能确认支付', 409, 'invalid-order-transition')
      }
      const transactionId = String(value.providerTransactionId || '')
      if (!transactionId) throw businessError('支付交易号不能为空')
      this.database.connection.prepare(`
        UPDATE orders SET status = 'paid', paid_at = ?, updated_at = ? WHERE id = ?
      `).run(now, now, row.id)
      this.database.connection.prepare(`
        INSERT INTO payment_transactions (
          id, order_id, provider_transaction_id, provider, amount_cents,
          status, notification_id, paid_at, created_at
        ) VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?)
      `).run(
        crypto.randomUUID(), row.id, transactionId, value.provider || 'mock', row.price_cents,
        value.notificationId || null, now, now
      )
      const latest = this.database.connection.prepare(`
        SELECT MAX(ends_at) AS ends_at FROM entitlements
        WHERE user_id = ? AND code = ? AND status = 'active' AND ends_at > ?
      `).get(row.user_id, row.entitlement_code, now)
      const startsAt = latest && latest.ends_at || now
      const endsAt = addDays(startsAt, row.duration_days)
      this.database.connection.prepare(`
        INSERT INTO entitlements (
          id, user_id, code, source_order_id, starts_at, ends_at,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(crypto.randomUUID(), row.user_id, row.entitlement_code, row.id, startsAt, endsAt, now, now)
      order = Object.assign({}, row, { status: 'paid', paid_at: now, updated_at: now })
    })()
    return publicOrder(order)
  }

  markOrderRefunded(value) {
    const now = value.succeededAt || new Date().toISOString()
    let order
    this.database.transaction(() => {
      const refund = this.database.connection.prepare(`
        SELECT refunds.*, orders.user_id, orders.entitlement_code, orders.price_cents,
          orders.status AS order_status
        FROM refunds JOIN orders ON orders.id = refunds.order_id
        WHERE refunds.out_refund_no = ?
      `).get(value.outRefundNo)
      if (!refund) throw businessError('退款单不存在', 404, 'refund-not-found')
      if (Number(value.amountCents) !== refund.amount_cents || refund.amount_cents !== refund.price_cents) {
        throw businessError('退款金额与订单不一致', 409, 'refund-amount-mismatch')
      }
      if (refund.status === 'succeeded') {
        if (refund.provider_refund_id !== String(value.providerRefundId || '')) {
          throw businessError('重复退款结果与原退款交易不一致', 409, 'refund-transaction-mismatch')
        }
        order = this.database.connection.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id)
        return
      }
      if (!['pending', 'processing'].includes(refund.status) || !['paid', 'refunding'].includes(refund.order_status)) {
        throw businessError('当前状态不能确认退款', 409, 'invalid-refund-transition')
      }
      const providerRefundId = String(value.providerRefundId || '')
      if (!providerRefundId) throw businessError('支付平台退款号不能为空')
      this.database.connection.prepare(`
        UPDATE refunds SET status = 'succeeded', provider_refund_id = ?, succeeded_at = ?, updated_at = ? WHERE id = ?
      `).run(providerRefundId, now, now, refund.id)
      this.database.connection.prepare("UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ?")
        .run(now, refund.order_id)
      this.database.connection.prepare(`
        UPDATE entitlements SET status = 'revoked', revoked_at = ?, updated_at = ?
        WHERE source_order_id = ? AND status != 'revoked'
      `).run(now, now, refund.order_id)

      const remaining = this.database.connection.prepare(`
        SELECT entitlements.id, entitlements.starts_at, entitlements.ends_at, orders.duration_days
        FROM entitlements JOIN orders ON orders.id = entitlements.source_order_id
        WHERE entitlements.user_id = ? AND entitlements.code = ? AND entitlements.status = 'active'
          AND entitlements.ends_at > ?
        ORDER BY entitlements.starts_at, entitlements.created_at
      `).all(refund.user_id, refund.entitlement_code, now)
      let cursor = now
      for (const entitlement of remaining) {
        if (entitlement.starts_at <= now) {
          cursor = entitlement.ends_at > cursor ? entitlement.ends_at : cursor
          continue
        }
        const endsAt = addDays(cursor, entitlement.duration_days)
        this.database.connection.prepare(`
          UPDATE entitlements SET starts_at = ?, ends_at = ?, updated_at = ? WHERE id = ?
        `).run(cursor, endsAt, now, entitlement.id)
        cursor = endsAt
      }
      order = this.database.connection.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id)
    })()
    return publicOrder(order)
  }
}

export function createCommerceService(options) {
  return new CommerceService(options)
}
