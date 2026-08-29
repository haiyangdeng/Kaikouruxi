const bundledCatalog = require('../data/catalog')
const config = require('../config')
const catalogUtils = require('../utils/catalog')
const session = require('./session')

let cache = null

function resolveRemoteAssets(catalog) {
  for (const scene of catalog.scenes || []) {
    for (const lesson of scene.lessons || []) {
      for (const sentence of lesson.sentences || []) {
        for (const field of ['audioNormal', 'audioSlow', 'partnerAudio']) {
          const value = sentence[field]
          if (typeof value === 'string' && value.startsWith('/')) {
            sentence[field] = `${config.apiBaseUrl}${value}`
          }
        }
      }
    }
  }
  return catalog
}

function requestCatalog() {
  return session.ensureSession().catch(() => null).then(() => new Promise((resolve, reject) => {
    if (!config.apiBaseUrl) {
      reject(new Error('API 地址未配置'))
      return
    }
    wx.request({
      url: `${config.apiBaseUrl}/api/catalog`,
      method: 'GET',
      header: session.authorizationHeader(),
      timeout: config.requestTimeoutMs,
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300 && response.data && response.data.scenes) {
          resolve(resolveRemoteAssets(response.data))
        } else {
          reject(new Error(`内容接口返回 ${response.statusCode}`))
        }
      },
      fail: reject
    })
  }))
}

function getCatalog(options) {
  const force = options && options.force
  if (cache && !force) return Promise.resolve(cache)
  if (config.contentSource === 'bundled') {
    cache = catalogUtils.publishedCatalog(bundledCatalog)
    return Promise.resolve(cache)
  }
  return requestCatalog()
    .then((remote) => {
      cache = catalogUtils.publishedCatalog(remote)
      return cache
    })
    .catch((error) => {
      if (!config.allowBundledFallback) throw error
      cache = catalogUtils.publishedCatalog(bundledCatalog)
      return cache
    })
}

function getLesson(lessonId) {
  return getCatalog().then((catalog) => catalogUtils.findLesson(catalog, lessonId))
}

function clearCache() {
  cache = null
}

module.exports = {
  findSentence: catalogUtils.findSentence,
  flattenLessons: catalogUtils.flattenLessons,
  clearCache,
  getCatalog,
  getLesson
}
