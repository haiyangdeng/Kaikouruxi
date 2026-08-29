function unavailable() {
  throw Object.assign(new Error('支付服务尚未配置，请稍后再试'), {
    statusCode: 503,
    type: 'payment-unavailable'
  })
}

export class DisabledPaymentAdapter {
  constructor() {
    this.kind = 'disabled'
  }

  createPayment() { unavailable() }
  buildPaymentParameters() { unavailable() }
  queryOrder() { unavailable() }
  closeOrder() { unavailable() }
  createRefund() { unavailable() }
  queryRefund() { unavailable() }
  verifyNotification() { unavailable() }
  getTradeBill() { unavailable() }
}

export function createDisabledPaymentAdapter() {
  return new DisabledPaymentAdapter()
}
