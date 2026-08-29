const commerce = require('../../services/commerce')
const content = require('../../services/content')

Page({
  data: {
    loading: true,
    purchasingId: '',
    products: [],
    entitlements: [],
    orders: [],
    activeEntitlement: null,
    paymentMock: false,
    error: ''
  },

  onShow() {
    this.loadPage()
  },

  onPullDownRefresh() {
    this.loadPage().finally(() => wx.stopPullDownRefresh())
  },

  loadPage() {
    this.setData({ loading: true, error: '' })
    return Promise.all([
      commerce.listProducts(),
      commerce.listEntitlements(),
      commerce.listOrders()
    ]).then(([products, entitlements, orders]) => {
      this.setData({
        loading: false,
        products: products.items,
        paymentMock: Boolean(products.payment && products.payment.mock),
        entitlements,
        orders,
        activeEntitlement: entitlements.find((item) => item.status === 'active') || null
      })
    }).catch((error) => {
      this.setData({ loading: false, error: error.message || '会员信息加载失败' })
    })
  },

  buy(event) {
    const product = this.data.products.find((item) => item.id === event.currentTarget.dataset.id)
    if (!product || this.data.purchasingId) return
    wx.showModal({
      title: `购买${product.name}`,
      content: `${product.priceLabel}，购买后获得 ${product.durationDays} 天会员。本服务为固定期限，不会自动续费。`,
      confirmText: '确认购买',
      confirmColor: '#216e5a',
      success: (result) => {
        if (result.confirm) this.startPurchase(product)
      }
    })
  },

  startPurchase(product) {
    this.setData({ purchasingId: product.id })
    commerce.buy(product.id).then((order) => {
      if (order.status === 'paid') {
        content.clearCache()
        wx.showToast({ title: this.data.paymentMock ? '模拟支付成功' : '支付成功', icon: 'success' })
      } else {
        wx.showToast({ title: '支付结果确认中，请稍后刷新', icon: 'none' })
      }
      return this.loadPage()
    }).catch((error) => {
      const cancelled = String(error.errMsg || error.message || '').includes('cancel')
      wx.showToast({ title: cancelled ? '已取消支付，订单已保留' : error.message || '支付未完成', icon: 'none' })
      this.loadPage()
    }).finally(() => this.setData({ purchasingId: '' }))
  },

  continuePayment(event) {
    const orderId = event.currentTarget.dataset.id
    if (!orderId || this.data.purchasingId) return
    this.setData({ purchasingId: orderId })
    commerce.continuePayment(orderId).then((order) => {
      if (order.status === 'paid') {
        content.clearCache()
        wx.showToast({ title: '支付成功', icon: 'success' })
      }
      return this.loadPage()
    }).catch((error) => {
      const cancelled = String(error.errMsg || error.message || '').includes('cancel')
      wx.showToast({ title: cancelled ? '已取消支付' : error.message || '支付未完成', icon: 'none' })
    }).finally(() => this.setData({ purchasingId: '' }))
  },

  openAgreement(event) {
    wx.navigateTo({ url: `/pages/agreements/agreements?section=${event.currentTarget.dataset.section}` })
  }
})
