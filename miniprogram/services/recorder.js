const manager = wx.getRecorderManager()
let stopHandler = null
let errorHandler = null
let interruptionHandler = null
let recording = false
let startedAt = 0

manager.onStart(() => {
  recording = true
  startedAt = Date.now()
})

manager.onStop((result) => {
  const durationMs = startedAt ? Date.now() - startedAt : 0
  recording = false
  startedAt = 0
  if (stopHandler) stopHandler(Object.assign({}, result, { durationMs }))
})

manager.onError((error) => {
  recording = false
  startedAt = 0
  if (errorHandler) errorHandler(error)
})

if (manager.onInterruptionBegin) {
  manager.onInterruptionBegin(() => {
    recording = false
    if (interruptionHandler) interruptionHandler()
  })
}

function requirePrivacy() {
  return new Promise((resolve, reject) => {
    if (!wx.requirePrivacyAuthorize) {
      resolve()
      return
    }
    wx.requirePrivacyAuthorize({ success: resolve, fail: reject })
  })
}

function authorizeRecord() {
  return new Promise((resolve, reject) => {
    wx.getSetting({
      success(settings) {
        if (settings.authSetting['scope.record']) {
          resolve()
          return
        }
        wx.authorize({ scope: 'scope.record', success: resolve, fail: reject })
      },
      fail: reject
    })
  })
}

function ensurePermission() {
  return requirePrivacy().then(authorizeRecord).catch((error) => {
    wx.showModal({
      title: '需要麦克风权限',
      content: '开启麦克风后才能练口语。拒绝授权不影响浏览课程和播放示范音频。',
      confirmText: '去设置',
      cancelText: '稍后再说',
      success(result) {
        if (result.confirm) wx.openSetting()
      }
    })
    throw error
  })
}

function start(handlers) {
  stopHandler = handlers.onStop
  errorHandler = handlers.onError
  interruptionHandler = handlers.onInterruption
  manager.start({
    duration: 15000,
    sampleRate: 16000,
    numberOfChannels: 1,
    encodeBitRate: 48000,
    format: 'wav'
  })
}

function stop() {
  if (recording) manager.stop()
}

module.exports = {
  ensurePermission,
  isRecording: () => recording,
  start,
  stop
}
