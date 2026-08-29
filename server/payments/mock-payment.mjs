import crypto from 'node:crypto'

export class MockPaymentAdapter {
  constructor() {
    this.kind = 'mock'
    this.transactions = new Map()
    this.refunds = new Map()
  }

  async createPayment({ order }) {
    return { prepayId: `mock_prepay_${order.outTradeNo}` }
  }

  buildPaymentParameters(prepayId) {
    return { mock: true, prepayId }
  }

  confirmPayment(order) {
    const existing = this.transactions.get(order.outTradeNo)
    if (existing) return existing
    const result = {
      out_trade_no: order.outTradeNo,
      transaction_id: `mock_tx_${crypto.randomUUID().replaceAll('-', '')}`,
      trade_state: 'SUCCESS',
      success_time: new Date().toISOString(),
      amount: { total: order.priceCents, currency: 'CNY' }
    }
    this.transactions.set(order.outTradeNo, result)
    return result
  }

  async queryOrder(outTradeNo) {
    return this.transactions.get(outTradeNo) || { out_trade_no: outTradeNo, trade_state: 'NOTPAY' }
  }

  async closeOrder(outTradeNo) {
    if (!this.transactions.has(outTradeNo)) {
      this.transactions.set(outTradeNo, { out_trade_no: outTradeNo, trade_state: 'CLOSED' })
    }
    return {}
  }

  async createRefund({ refund }) {
    const result = {
      refund_id: `mock_refund_${crypto.randomUUID().replaceAll('-', '')}`,
      out_refund_no: refund.outRefundNo,
      status: 'SUCCESS',
      success_time: new Date().toISOString(),
      amount: { refund: refund.amountCents, total: refund.amountCents, currency: 'CNY' }
    }
    this.refunds.set(refund.outRefundNo, result)
    return result
  }

  async queryRefund(outRefundNo) {
    return this.refunds.get(outRefundNo) || { out_refund_no: outRefundNo, status: 'PROCESSING' }
  }

  async getTradeBill(reconciliationDate) {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
    })
    return [...this.transactions.values()].filter((transaction) => {
      return transaction.trade_state === 'SUCCESS' && formatter.format(new Date(transaction.success_time)) === reconciliationDate
    }).map((transaction) => ({
      outTradeNo: transaction.out_trade_no,
      transactionId: transaction.transaction_id,
      state: 'SUCCESS',
      amountCents: transaction.amount.total
    }))
  }

  verifyNotification() {
    throw Object.assign(new Error('模拟支付不接收微信回调'), { statusCode: 404, type: 'mock-payment' })
  }
}

export function createMockPaymentAdapter() {
  return new MockPaymentAdapter()
}
