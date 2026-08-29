const storage = require('../../services/storage')
const commerce = require('../../services/commerce')

Page({
  data: {
    profile: null,
    stats: null,
    membershipLabel: '查看会员与订单',
    levels: [
      { value: 'A1', label: '简单句起步' },
      { value: 'A2', label: '日常交流' },
      { value: 'B1', label: '自然表达' }
    ]
  },

  onShow() {
    this.setData({ profile: storage.getProfile(), stats: storage.getStats() })
    commerce.listEntitlements().then((items) => {
      const active = items.find((item) => item.status === 'active')
      this.setData({ membershipLabel: active ? `会员有效至 ${active.endsLabel}` : '查看会员与订单' })
    }).catch(() => {})
  },

  chooseLevel(event) {
    const profile = storage.saveProfile({ level: event.currentTarget.dataset.level, levelChosen: true })
    this.setData({ profile })
  },

  changeAutoPlay(event) {
    const profile = storage.saveProfile({ autoPlay: event.detail.value })
    this.setData({ profile })
  },

  chooseSpeed(event) {
    const profile = storage.saveProfile({ playbackRate: Number(event.currentTarget.dataset.speed) })
    this.setData({ profile })
  },

  openPrivacy() {
    if (wx.openPrivacyContract) wx.openPrivacyContract({})
    else wx.showToast({ title: '当前微信版本暂不支持打开隐私指引', icon: 'none' })
  },

  openMembership() {
    wx.navigateTo({ url: '/pages/membership/membership' })
  },

  openAgreement(event) {
    wx.navigateTo({ url: `/pages/agreements/agreements?section=${event.currentTarget.dataset.section}` })
  },

  requestDeletion() {
    wx.showModal({
      title: '申请删除账号数据？',
      content: '提交后管理员将删除学习记录、撤销会话并去标识化身份。依法需要保留的支付与退款记录不会一并删除。',
      confirmText: '提交申请',
      confirmColor: '#b64d3e',
      success: (result) => {
        if (!result.confirm) return
        commerce.requestDeletion().then(() => {
          wx.showToast({ title: '删除申请已提交', icon: 'success' })
        }).catch((error) => {
          wx.showToast({ title: error.message || '提交失败', icon: 'none' })
        })
      }
    })
  },

  resetLearning() {
    wx.showModal({
      title: '清除本地学习记录？',
      content: '课程进度、评分和收藏都会被删除，开发音频不会受影响。',
      confirmColor: '#b64d3e',
      success: (result) => {
        if (!result.confirm) return
        storage.resetLearning()
        this.setData({ stats: storage.getStats() })
        wx.showToast({ title: '已清除', icon: 'success' })
      }
    })
  }
})
