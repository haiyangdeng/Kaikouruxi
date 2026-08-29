function authError(message, statusCode, type) {
  return Object.assign(new Error(message), { statusCode, type })
}

export class DevelopmentWechatLoginProvider {
  async exchange(payload) {
    const developerUserId = String(payload && payload.developerUserId || '').trim()
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(developerUserId)) {
      throw authError('开发用户标识无效', 400, 'invalid-development-user')
    }
    return { externalId: `development:${developerUserId}` }
  }
}

export class WechatCodeLoginProvider {
  constructor(options) {
    this.appId = options.appId
    this.appSecret = options.appSecret
    this.fetch = options.fetch || globalThis.fetch
    if (!this.appId || !this.appSecret) throw new Error('微信登录需要 AppID 和 AppSecret')
  }

  async exchange(payload) {
    const code = String(payload && payload.code || '').trim()
    if (!code || code.length > 256) throw authError('微信登录凭证无效', 400, 'invalid-wechat-code')
    const query = new URLSearchParams({
      appid: this.appId,
      secret: this.appSecret,
      js_code: code,
      grant_type: 'authorization_code'
    })
    let response
    try {
      response = await this.fetch(`https://api.weixin.qq.com/sns/jscode2session?${query}`, {
        method: 'GET',
        signal: AbortSignal.timeout(8000)
      })
    } catch (error) {
      throw authError('微信登录服务暂时不可用', 503, 'wechat-unavailable')
    }
    if (!response.ok) throw authError('微信登录服务返回异常', 502, 'wechat-response')
    const result = await response.json()
    if (result.errcode || !result.openid) throw authError('微信登录凭证已失效，请重试', 401, 'wechat-code-rejected')
    return { externalId: result.openid }
  }
}

export function createWechatLoginProvider(options = {}) {
  const environment = options.environment || process.env.NODE_ENV || 'development'
  const provider = options.provider || process.env.KAIKOU_WECHAT_LOGIN_PROVIDER || (environment === 'production' ? 'wechat' : 'mock')
  if (provider === 'mock') {
    if (environment === 'production') throw new Error('生产环境禁止使用模拟微信登录')
    return new DevelopmentWechatLoginProvider()
  }
  if (provider !== 'wechat') throw new Error(`不支持的微信登录适配器：${provider}`)
  return new WechatCodeLoginProvider({
    appId: options.appId || process.env.KAIKOU_WECHAT_APP_ID,
    appSecret: options.appSecret || process.env.KAIKOU_WECHAT_APP_SECRET,
    fetch: options.fetch
  })
}
