function finalizeConfig(...sources) {
  const config = Object.assign({}, ...sources)
  if (!config.isDevelopment) {
    config.authMode = 'wechat'
    config.evaluationMode = 'remote'
    config.contentSource = 'remote-first'
    config.allowBundledFallback = false
    if (!/^https:\/\//i.test(config.apiBaseUrl || '')) {
      throw new Error('生产小程序 apiBaseUrl 必须使用 HTTPS')
    }
  }
  return config
}

module.exports = { finalizeConfig }
