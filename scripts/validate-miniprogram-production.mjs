import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const require = createRequire(import.meta.url)
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))

export function validateMiniprogramConfiguration(config) {
  const errors = []
  if (config.isDevelopment !== false) errors.push('生产小程序必须设置 isDevelopment=false')
  if (!/^https:\/\//i.test(String(config.apiBaseUrl || ''))) errors.push('生产小程序 apiBaseUrl 必须使用 HTTPS')
  if (config.authMode !== 'wechat') errors.push('生产小程序必须使用 authMode=wechat')
  if (config.evaluationMode !== 'remote') errors.push('生产小程序必须使用 evaluationMode=remote')
  if (config.contentSource !== 'remote-first') errors.push('生产小程序必须使用 contentSource=remote-first')
  if (config.allowBundledFallback !== false) errors.push('生产小程序必须关闭 allowBundledFallback')
  const operatorName = String(config.operatorName || '').trim()
  if (!operatorName || operatorName.includes('以小程序资料页公示为准')) errors.push('operatorName 必须填写认证主体全称')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(config.agreementEffectiveDate || ''))) errors.push('agreementEffectiveDate 必须使用 YYYY-MM-DD')
  return { errors }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let config
  try {
    config = require(path.join(scriptDirectory, '..', 'miniprogram', 'config.js'))
  } catch (error) {
    console.error(`错误：无法读取生产小程序配置：${error.message}`)
    process.exit(1)
  }
  const result = validateMiniprogramConfiguration(config)
  if (result.errors.length) {
    for (const error of result.errors) console.error(`错误：${error}`)
    process.exit(1)
  }
  console.log('生产小程序配置校验通过')
}
