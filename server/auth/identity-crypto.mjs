import crypto from 'node:crypto'

function encryptionKey(value) {
  let key
  try {
    key = Buffer.from(String(value || ''), 'base64')
  } catch (error) {
    key = Buffer.alloc(0)
  }
  if (key.length !== 32) throw new Error('用户身份加密密钥必须是 32 字节 Base64')
  return key
}

export function createIdentityCrypto(options) {
  const lookupKey = String(options.lookupKey || '')
  if (Buffer.byteLength(lookupKey) < 32) throw new Error('用户身份查找密钥至少需要 32 字节')
  const key = encryptionKey(options.encryptionKey)

  function hashExternalId(externalId) {
    return crypto.createHmac('sha256', lookupKey).update(String(externalId)).digest('hex')
  }

  function encryptExternalId(externalId) {
    const iv = crypto.randomBytes(12)
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from('kaikou-user-identity:v1'))
    const encrypted = Buffer.concat([cipher.update(String(externalId), 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return ['v1', iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.')
  }

  function decryptExternalId(encoded) {
    const [version, ivValue, tagValue, encryptedValue] = String(encoded || '').split('.')
    if (version !== 'v1' || !ivValue || !tagValue || !encryptedValue) throw new Error('用户身份密文格式无效')
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivValue, 'base64url'))
    decipher.setAAD(Buffer.from('kaikou-user-identity:v1'))
    decipher.setAuthTag(Buffer.from(tagValue, 'base64url'))
    return Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, 'base64url')),
      decipher.final()
    ]).toString('utf8')
  }

  return { decryptExternalId, encryptExternalId, hashExternalId }
}

export function developmentIdentityKeys() {
  return {
    lookupKey: crypto.createHash('sha256').update('kaikou-development-identity-lookup').digest('hex'),
    encryptionKey: crypto.createHash('sha256').update('kaikou-development-identity-encryption').digest('base64')
  }
}
