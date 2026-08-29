const config = require('../config')
const session = require('./session')

function request(path, options) {
  return session.ensureSession().then((active) => new Promise((resolve, reject) => {
    wx.request({
      url: `${config.apiBaseUrl}${path}`,
      method: options && options.method || 'GET',
      header: Object.assign({ authorization: `Bearer ${active.token}` }, options && options.data ? { 'content-type': 'application/json' } : {}),
      data: options && options.data,
      timeout: config.requestTimeoutMs,
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) resolve(response.data)
        else reject(Object.assign(new Error(response.data && response.data.message || '会员服务返回异常'), {
          statusCode: response.statusCode,
          type: response.data && response.data.type
        }))
      },
      fail: reject
    })
  }))
}

function money(cents) {
  return `¥${(Number(cents || 0) / 100).toFixed(2)}`
}

function decorateProduct(product) {
  return Object.assign({}, product, { priceLabel: money(product.priceCents) })
}

function decorateOrder(order) {
  const statusLabel = {
    pending: '待支付', paid: '已支付', closed: '已关闭', payment_error: '支付异常',
    refunding: '退款中', refunded: '已退款'
  }[order.status] || order.status
  return Object.assign({}, order, {
    priceLabel: money(order.priceCents),
    statusLabel,
    createdLabel: order.createdAt ? new Date(order.createdAt).toLocaleString() : '',
    canContinuePayment: ['pending', 'payment_error'].includes(order.status)
  })
}

function listProducts() {
  return request('/api/products').then((result) => ({
    items: result.items.map(decorateProduct),
    payment: result.payment
  }))
}

function listEntitlements() {
  return request('/api/me/entitlements').then((result) => result.items.map((item) => Object.assign({}, item, {
    startsLabel: new Date(item.startsAt).toLocaleDateString(),
    endsLabel: new Date(item.endsAt).toLocaleDateString()
  })))
}

function listOrders() {
  return request('/api/me/orders').then((result) => result.items.map(decorateOrder))
}

function paymentRequest(parameters) {
  return new Promise((resolve, reject) => wx.requestPayment(Object.assign({}, parameters, {
    success: resolve,
    fail: reject
  })))
}

function purchaseKey(productId) {
  return `purchase_${productId}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function refreshUntilSettled(orderId) {
  let order
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (attempt) await delay(800)
    order = decorateOrder(await request(`/api/orders/${orderId}/refresh`, { method: 'POST' }))
    if (order.status !== 'pending' && order.status !== 'payment_error') break
  }
  return order
}

async function buy(productId) {
  const created = await request('/api/orders', {
    method: 'POST',
    data: { productId, idempotencyKey: purchaseKey(productId) }
  })
  if (!created.payment) return decorateOrder(created.order)
  if (created.payment.mock) {
    return decorateOrder(await request(`/api/orders/${created.order.id}/mock-payment`, { method: 'POST' }))
  }
  await paymentRequest(created.payment)
  return refreshUntilSettled(created.order.id)
}

async function continuePayment(orderId) {
  const prepared = await request(`/api/orders/${orderId}/payment`, { method: 'POST' })
  if (!prepared.payment) return decorateOrder(prepared.order)
  if (prepared.payment.mock) {
    return decorateOrder(await request(`/api/orders/${orderId}/mock-payment`, { method: 'POST' }))
  }
  await paymentRequest(prepared.payment)
  return refreshUntilSettled(orderId)
}

function requestDeletion() {
  return request('/api/me/deletion-requests', { method: 'POST' })
}

module.exports = {
  buy,
  continuePayment,
  listEntitlements,
  listOrders,
  listProducts,
  requestDeletion
}
