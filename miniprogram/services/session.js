const config = require('../config')

const TOKEN_KEY = 'kaikou.session.token.v2'
const DEVELOPMENT_USER_KEY = 'kaikou.development-user.v2'

let currentSession = null
let pendingLogin = null

function request(options) {
  return new Promise((resolve, reject) => {
    wx.request(Object.assign({}, options, {
      timeout: config.requestTimeoutMs,
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) resolve(response.data)
        else reject(Object.assign(new Error(response.data && response.data.message || '用户服务返回异常'), {
          statusCode: response.statusCode,
          type: response.data && response.data.type
        }))
      },
      fail: reject
    }))
  })
}

function getStoredToken() {
  try {
    return wx.getStorageSync(TOKEN_KEY) || ''
  } catch (error) {
    return ''
  }
}

function saveToken(token) {
  try {
    if (token) wx.setStorageSync(TOKEN_KEY, token)
    else wx.removeStorageSync(TOKEN_KEY)
  } catch (error) {
    console.warn('保存用户会话失败', error)
  }
}

function developmentUserId() {
  let value = ''
  try {
    value = wx.getStorageSync(DEVELOPMENT_USER_KEY) || ''
    if (!value) {
      value = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`
      wx.setStorageSync(DEVELOPMENT_USER_KEY, value)
    }
  } catch (error) {
    value = 'development_fallback_user'
  }
  return value
}

function wechatCode() {
  return new Promise((resolve, reject) => {
    wx.login({
      success(result) {
        if (result.code) resolve(result.code)
        else reject(new Error('微信登录没有返回凭证'))
      },
      fail: reject
    })
  })
}

async function login() {
  const payload = config.authMode === 'mock'
    ? { developerUserId: developmentUserId() }
    : { code: await wechatCode() }
  const result = await request({
    url: `${config.apiBaseUrl}/api/auth/wechat`,
    method: 'POST',
    header: { 'content-type': 'application/json' },
    data: payload
  })
  currentSession = result
  saveToken(result.token)
  return result
}

async function ensureSession() {
  if (currentSession) return currentSession
  if (pendingLogin) return pendingLogin
  pendingLogin = (async () => {
    const token = getStoredToken()
    if (token) {
      try {
        const result = await request({
          url: `${config.apiBaseUrl}/api/me`,
          method: 'GET',
          header: { authorization: `Bearer ${token}` }
        })
        currentSession = { token, user: result.user }
        return currentSession
      } catch (error) {
        if (error.statusCode === 401) saveToken('')
        else throw error
      }
    }
    return login()
  })().finally(() => {
    pendingLogin = null
  })
  return pendingLogin
}

function authorizationHeader() {
  const token = currentSession && currentSession.token || getStoredToken()
  return token ? { authorization: `Bearer ${token}` } : {}
}

function clearSession() {
  currentSession = null
  saveToken('')
}

async function recordConsent(type, state) {
  const active = await ensureSession()
  return request({
    url: `${config.apiBaseUrl}/api/me/consents`,
    method: 'POST',
    header: {
      authorization: `Bearer ${active.token}`,
      'content-type': 'application/json'
    },
    data: {
      type,
      state,
      documentVersion: config.privacyDocumentVersion
    }
  })
}

module.exports = {
  authorizationHeader,
  clearSession,
  ensureSession,
  recordConsent
}
