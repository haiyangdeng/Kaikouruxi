const storage = require('../../services/storage')

Page({
  data: {
    profile: null,
    stats: null,
    levels: [
      { value: 'A1', label: '简单句起步' },
      { value: 'A2', label: '日常交流' },
      { value: 'B1', label: '自然表达' }
    ]
  },

  onShow() {
    this.setData({ profile: storage.getProfile(), stats: storage.getStats() })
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
