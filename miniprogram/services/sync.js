const config = require('../config')
const session = require('./session')
const storage = require('./storage')

const PENDING_KEY = 'kaikou.sync.pending.v2'
let timer = null
let running = null
let synchronizeAgain = false

function safeGetPending() {
  try {
    return wx.getStorageSync(PENDING_KEY) || null
  } catch (error) {
    return null
  }
}

function safeSetPending(value) {
  try {
    if (value) wx.setStorageSync(PENDING_KEY, value)
    else wx.removeStorageSync(PENDING_KEY)
  } catch (error) {
    console.warn('保存同步队列失败', error)
  }
}

function requestSync(activeSession, payload) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${config.apiBaseUrl}/api/me/sync`,
      method: 'POST',
      timeout: Math.max(config.requestTimeoutMs, 10000),
      header: {
        authorization: `Bearer ${activeSession.token}`,
        'content-type': 'application/json'
      },
      data: payload,
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) resolve(response.data)
        else reject(Object.assign(new Error(response.data && response.data.message || '学习数据同步失败'), {
          statusCode: response.statusCode,
          type: response.data && response.data.type
        }))
      },
      fail: reject
    })
  })
}

function newOperationId() {
  return storage.createRecordId('sync')
}

async function performSync() {
  let pending = safeGetPending()
  if (!pending) {
    pending = storage.buildSyncPayload(newOperationId())
    safeSetPending(pending)
  }
  const before = JSON.stringify(storage.buildSyncPayload('comparison'))
  const pendingComparison = JSON.stringify(Object.assign({}, pending, { operationId: 'comparison' }))
  const changedWhilePending = pendingComparison !== before
  try {
    const activeSession = await session.ensureSession()
    const result = await requestSync(activeSession, pending)
    storage.mergeServerSnapshot(result.snapshot)
    const latest = safeGetPending()
    if (latest && latest.operationId === pending.operationId) safeSetPending(null)
    const after = JSON.stringify(storage.buildSyncPayload('comparison'))
    if (changedWhilePending || before !== after) synchronizeAgain = true
    return result
  } catch (error) {
    if (error.statusCode === 401) session.clearSession()
    throw error
  }
}

function syncNow() {
  if (running) {
    synchronizeAgain = true
    return running
  }
  running = performSync()
    .catch((error) => {
      console.warn('学习数据暂未同步，将在稍后重试', error.message || error)
      return null
    })
    .finally(() => {
      running = null
      if (synchronizeAgain) {
        synchronizeAgain = false
        schedule(300)
      }
    })
  return running
}

function schedule(delay) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    syncNow()
  }, Number(delay) || 900)
}

module.exports = {
  schedule,
  syncNow
}
