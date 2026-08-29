const defaults = require('./config.example')
const { finalizeConfig } = require('./utils/config')

let local = {}
try {
  local = require('./config.local')
} catch (error) {
  local = {}
}

let automation = {}
try {
  const system = wx.getSystemInfoSync()
  if (system.platform === 'devtools') automation = wx.getStorageSync('kaikou.automation-config.v2') || {}
} catch (error) {
  automation = {}
}

module.exports = finalizeConfig(defaults, local, automation)
