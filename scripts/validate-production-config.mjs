import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function httpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:'
  } catch (error) {
    return false
  }
}

export function validateProductionConfiguration(environment = process.env) {
  const errors = []
  const warnings = []
  const required = (name) => {
    if (!String(environment[name] || '').trim()) errors.push(`缺少 ${name}`)
  }

  required('KAIKOU_DATABASE_PATH')
  required('KAIKOU_AUDIO_DIRECTORY')
  required('KAIKOU_WECHAT_APP_ID')
  required('KAIKOU_WECHAT_APP_SECRET')
  required('KAIKOU_USER_IDENTITY_LOOKUP_KEY')
  required('KAIKOU_USER_IDENTITY_ENCRYPTION_KEY')
  required('KAIKOU_ASSET_SIGNING_KEY')
  required('KAIKOU_ADMIN_ACCOUNTS_JSON')
  required('KAIKOU_BACKUP_DIRECTORY')
  required('KAIKOU_ALERT_WEBHOOK_URL')

  for (const name of ['KAIKOU_DATABASE_PATH', 'KAIKOU_AUDIO_DIRECTORY', 'KAIKOU_BACKUP_DIRECTORY']) {
    if (environment[name] && !path.isAbsolute(environment[name])) errors.push(`${name} 必须使用绝对路径`)
  }
  if (String(environment.KAIKOU_AUDIO_DIRECTORY || '').includes('/miniprogram/')) {
    errors.push('KAIKOU_AUDIO_DIRECTORY 不得指向小程序源码目录')
  }

  if (Buffer.byteLength(String(environment.KAIKOU_USER_IDENTITY_LOOKUP_KEY || '')) < 32) {
    errors.push('KAIKOU_USER_IDENTITY_LOOKUP_KEY 至少需要 32 字节')
  }
  if (Buffer.byteLength(String(environment.KAIKOU_ASSET_SIGNING_KEY || '')) < 32) {
    errors.push('KAIKOU_ASSET_SIGNING_KEY 至少需要 32 字节')
  }
  let identityKey = Buffer.alloc(0)
  try { identityKey = Buffer.from(String(environment.KAIKOU_USER_IDENTITY_ENCRYPTION_KEY || ''), 'base64') } catch (error) {}
  if (identityKey.length !== 32) errors.push('KAIKOU_USER_IDENTITY_ENCRYPTION_KEY 必须是 32 字节 Base64')

  try {
    const accounts = JSON.parse(environment.KAIKOU_ADMIN_ACCOUNTS_JSON || '[]')
    if (!Array.isArray(accounts) || accounts.length < 2) errors.push('生产后台至少配置两个分权账号')
    const usernames = new Set()
    for (const account of accounts) {
      if (!/^[a-zA-Z0-9_.-]{3,64}$/.test(String(account.username || ''))) errors.push('后台账号必须使用有效 username')
      if (usernames.has(account.username)) errors.push(`后台账号 ${account.username} 重复`)
      usernames.add(account.username)
      if (!/^[a-f0-9]+:[a-f0-9]{128}$/i.test(String(account.passwordHash || ''))) errors.push('后台账号必须使用 scrypt passwordHash')
      if (account.password) errors.push(`后台账号 ${account.username || 'unknown'} 不得配置明文 password`)
      if (!Array.isArray(account.roles) || !account.roles.length) errors.push(`后台账号 ${account.username || 'unknown'} 缺少角色`)
    }
    const editor = accounts.find((account) => account.roles && account.roles.includes('editor'))
    const reviewer = accounts.find((account) => account.roles && account.roles.includes('reviewer') && account.username !== (editor && editor.username))
    if (!editor || !reviewer) errors.push('生产后台必须由不同账号承担编辑和审核角色')
  } catch (error) {
    errors.push('KAIKOU_ADMIN_ACCOUNTS_JSON 不是有效 JSON')
  }

  const provider = environment.KAIKOU_PAYMENT_PROVIDER || 'disabled'
  if (provider === 'mock') errors.push('生产环境禁止使用 mock 支付')
  if (!['disabled', 'wechat', 'wechat-v3'].includes(provider)) errors.push(`支付服务无效：${provider}`)
  if (provider === 'disabled') warnings.push('支付处于 disabled；免费服务可上线，但不能购买会员')
  if (['wechat', 'wechat-v3'].includes(provider)) {
    for (const name of [
      'KAIKOU_WECHAT_PAY_MCH_ID', 'KAIKOU_WECHAT_PAY_CERT_SERIAL', 'KAIKOU_WECHAT_PAY_PRIVATE_KEY_PATH',
      'KAIKOU_WECHAT_PAY_PUBLIC_KEY_ID', 'KAIKOU_WECHAT_PAY_PUBLIC_KEY_PATH', 'KAIKOU_WECHAT_PAY_API_V3_KEY',
      'KAIKOU_WECHAT_PAY_NOTIFY_URL', 'KAIKOU_WECHAT_PAY_REFUND_NOTIFY_URL'
    ]) required(name)
    if (Buffer.byteLength(String(environment.KAIKOU_WECHAT_PAY_API_V3_KEY || '')) !== 32) errors.push('微信支付 APIv3 密钥必须是 32 字节')
    for (const name of ['KAIKOU_WECHAT_PAY_NOTIFY_URL', 'KAIKOU_WECHAT_PAY_REFUND_NOTIFY_URL']) {
      if (environment[name] && !httpsUrl(environment[name])) errors.push(`${name} 必须使用 HTTPS`)
    }
    const privateKeyPath = environment.KAIKOU_WECHAT_PAY_PRIVATE_KEY_PATH
    if (privateKeyPath && !fs.existsSync(privateKeyPath)) errors.push('微信支付商户私钥文件不存在')
    if (privateKeyPath && fs.existsSync(privateKeyPath) && (fs.statSync(privateKeyPath).mode & 0o077)) {
      errors.push('微信支付商户私钥文件权限必须限制为仅属主可读写（chmod 600）')
    }
    const publicKeyPath = environment.KAIKOU_WECHAT_PAY_PUBLIC_KEY_PATH
    if (publicKeyPath && !fs.existsSync(publicKeyPath)) errors.push('微信支付公钥文件不存在')
  }

  if (environment.KAIKOU_ALERT_WEBHOOK_URL && !httpsUrl(environment.KAIKOU_ALERT_WEBHOOK_URL)) {
    errors.push('KAIKOU_ALERT_WEBHOOK_URL 必须使用 HTTPS')
  }
  if (!environment.KAIKOU_BACKUP_UPLOAD_URL) warnings.push('未配置异机备份上传地址，服务器损坏时本机备份可能同时丢失')
  else if (!httpsUrl(environment.KAIKOU_BACKUP_UPLOAD_URL)) errors.push('KAIKOU_BACKUP_UPLOAD_URL 必须使用 HTTPS')
  if (environment.KAIKOU_EVALUATION_PROVIDER !== 'self-hosted') errors.push('生产口语评分必须设置为 self-hosted')
  return { errors, warnings }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = validateProductionConfiguration()
  for (const warning of result.warnings) console.warn(`警告：${warning}`)
  if (result.errors.length) {
    for (const error of result.errors) console.error(`错误：${error}`)
    process.exit(1)
  }
  console.log('生产配置校验通过')
}
