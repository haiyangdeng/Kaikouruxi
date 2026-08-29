const config = require('../../config')

Page({
  data: {
    section: 'service',
    operatorName: config.operatorName || '开口入戏运营方',
    effectiveDate: config.agreementEffectiveDate || '上线前待确认'
  },

  onLoad(options) {
    const section = options.section === 'refund' ? 'refund' : 'service'
    this.setData({ section })
    wx.setNavigationBarTitle({ title: section === 'refund' ? '退款说明' : '会员服务协议' })
  },

  switchSection(event) {
    const section = event.currentTarget.dataset.section
    this.setData({ section })
    wx.setNavigationBarTitle({ title: section === 'refund' ? '退款说明' : '会员服务协议' })
  }
})
