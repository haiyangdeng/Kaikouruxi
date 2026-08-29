const storage = require('./services/storage')
const session = require('./services/session')
const sync = require('./services/sync')

App({
  globalData: {
    catalog: null,
    profile: null,
    user: null,
    sessionReady: null
  },

  onLaunch() {
    this.globalData.profile = storage.getProfile()
    this.globalData.sessionReady = session.ensureSession()
      .then((result) => {
        this.globalData.user = result.user
        if (result) sync.syncNow()
        return result
      })
      .catch((error) => {
        console.warn('用户服务暂时不可用，继续使用本地学习数据', error.message)
        return null
      })
  }
})
