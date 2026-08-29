import crypto from 'node:crypto'

const audioFields = ['audioNormal', 'audioSlow', 'partnerAudio']

function assetPath(value) {
  if (!value) return ''
  try {
    return new URL(value, 'https://assets.invalid').pathname
  } catch (error) {
    return ''
  }
}

function signatureFor(secret, pathname, expires) {
  return crypto.createHmac('sha256', secret).update(`${pathname}\n${expires}`).digest('base64url')
}

export function createAssetAccess(options = {}) {
  const environment = options.environment || 'development'
  const secret = String(options.secret || (environment === 'production' ? '' : 'development-audio-signing-key-change-before-production'))
  const ttlSeconds = Math.max(60, Math.min(3600, Number(options.ttlSeconds) || 600))
  if (Buffer.byteLength(secret) < 32) throw new Error('KAIKOU_ASSET_SIGNING_KEY 至少需要 32 字节')

  function signUrl(value, now = Date.now()) {
    const pathname = assetPath(value)
    if (!pathname.startsWith('/assets/audio/')) return value
    const expires = Math.floor(now / 1000) + ttlSeconds
    const signature = signatureFor(secret, pathname, expires)
    return `${pathname}?expires=${expires}&signature=${signature}`
  }

  function signPremiumCatalog(catalog, now = Date.now()) {
    const next = structuredClone(catalog)
    for (const scene of next.scenes || []) {
      for (const lesson of scene.lessons || []) {
        if ((lesson.accessTier || 'free') !== 'premium' || lesson.locked) continue
        for (const sentence of lesson.sentences || []) {
          for (const field of audioFields) sentence[field] = signUrl(sentence[field], now)
        }
      }
    }
    return next
  }

  function requiresSignature(catalog, pathname) {
    let referencedByPremium = false
    for (const scene of catalog.scenes || []) {
      for (const lesson of scene.lessons || []) {
        for (const sentence of lesson.sentences || []) {
          if (!audioFields.some((field) => assetPath(sentence[field]) === pathname)) continue
          if ((lesson.accessTier || 'free') === 'free') return false
          referencedByPremium = true
        }
      }
    }
    return referencedByPremium || pathname.startsWith('/assets/audio/')
  }

  function verify(pathname, expiresValue, signatureValue, now = Date.now()) {
    const expires = Number(expiresValue)
    if (!Number.isSafeInteger(expires) || expires < Math.floor(now / 1000)) return false
    const expected = Buffer.from(signatureFor(secret, pathname, expires))
    const actual = Buffer.from(String(signatureValue || ''))
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
  }

  return { requiresSignature, signPremiumCatalog, signUrl, verify }
}
