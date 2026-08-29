const storage = require('./services/storage')

App({
  globalData: {
    catalog: null,
    profile: null
  },

  onLaunch() {
    this.globalData.profile = storage.getProfile()
  }
})

