const test = require('node:test')
const assert = require('node:assert/strict')

const { finalizeConfig } = require('../miniprogram/utils/config')

test('生产小程序强制微信登录、远程评分并关闭内置内容回退', () => {
  const config = finalizeConfig({
    authMode: 'mock', evaluationMode: 'mock', contentSource: 'bundled',
    allowBundledFallback: true, isDevelopment: true
  }, {
    apiBaseUrl: 'https://api.example.test', isDevelopment: false
  })
  assert.equal(config.authMode, 'wechat')
  assert.equal(config.evaluationMode, 'remote')
  assert.equal(config.contentSource, 'remote-first')
  assert.equal(config.allowBundledFallback, false)
})

test('生产小程序拒绝非 HTTPS API，开发配置保留模拟能力', () => {
  assert.throws(() => finalizeConfig({ isDevelopment: true }, {
    apiBaseUrl: 'http://api.example.test', isDevelopment: false
  }), /HTTPS/)
  const development = finalizeConfig({ authMode: 'mock', allowBundledFallback: true }, { isDevelopment: true })
  assert.equal(development.authMode, 'mock')
  assert.equal(development.allowBundledFallback, true)
})
