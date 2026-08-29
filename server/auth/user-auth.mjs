import crypto from 'node:crypto'
import { createIdentityCrypto, developmentIdentityKeys } from './identity-crypto.mjs'
import { createWechatLoginProvider } from './wechat-login.mjs'

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex')
}

function isoAfter(milliseconds) {
  return new Date(Date.now() + milliseconds).toISOString()
}

function publicUser(row) {
  return {
    id: row.id,
    status: row.status,
    level: row.level,
    levelChosen: Boolean(row.level_chosen),
    autoPlay: Boolean(row.auto_play),
    playbackRate: Number(row.playback_rate),
    createdAt: row.created_at,
    lastActiveAt: row.last_active_at
  }
}

export class UserAuthService {
  constructor(options) {
    this.database = options.database
    this.loginProvider = options.loginProvider
    this.identityCrypto = options.identityCrypto
    this.sessionLifetimeMs = options.sessionLifetimeMs
  }

  findUser(userId) {
    return this.database.connection.prepare(`
      SELECT users.*, user_profiles.level, user_profiles.level_chosen,
        user_profiles.auto_play, user_profiles.playback_rate
      FROM users
      JOIN user_profiles ON user_profiles.user_id = users.id
      WHERE users.id = ?
    `).get(userId)
  }

  async login(payload) {
    const identity = await this.loginProvider.exchange(payload || {})
    const identityHash = this.identityCrypto.hashExternalId(identity.externalId)
    const now = new Date().toISOString()
    const rawToken = crypto.randomBytes(32).toString('base64url')
    const expiresAt = isoAfter(this.sessionLifetimeMs)
    let user

    this.database.transaction(() => {
      user = this.database.connection.prepare('SELECT * FROM users WHERE wechat_id_hash = ?').get(identityHash)
      if (!user) {
        const userId = crypto.randomUUID()
        this.database.connection.prepare(`
          INSERT INTO users (id, wechat_id_hash, wechat_id_ciphertext, status, created_at, last_active_at)
          VALUES (?, ?, ?, 'active', ?, ?)
        `).run(userId, identityHash, this.identityCrypto.encryptExternalId(identity.externalId), now, now)
        this.database.connection.prepare(`
          INSERT INTO user_profiles (user_id, level, level_chosen, auto_play, playback_rate, updated_at)
          VALUES (?, 'A2', 0, 1, 1.0, ?)
        `).run(userId, now)
        user = this.database.connection.prepare('SELECT * FROM users WHERE id = ?').get(userId)
      }
      if (user.status === 'disabled') {
        throw Object.assign(new Error('账号暂时不可用'), { statusCode: 403, type: 'user-disabled' })
      }
      if (user.status === 'deleted') {
        throw Object.assign(new Error('账号已删除'), { statusCode: 403, type: 'user-deleted' })
      }
      this.database.connection.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now, user.id)
      this.database.connection.prepare(`
        INSERT INTO user_sessions (id, user_id, token_hash, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), user.id, tokenHash(rawToken), now, expiresAt)
    })()

    return { token: rawToken, expiresAt, user: publicUser(this.findUser(user.id)) }
  }

  readSession(authorization) {
    const token = String(authorization || '').replace(/^Bearer\s+/i, '')
    if (!token) return null
    const now = new Date().toISOString()
    const row = this.database.connection.prepare(`
      SELECT user_sessions.id AS session_id, user_sessions.user_id, user_sessions.expires_at,
        users.status
      FROM user_sessions
      JOIN users ON users.id = user_sessions.user_id
      WHERE user_sessions.token_hash = ? AND user_sessions.revoked_at IS NULL
    `).get(tokenHash(token))
    if (!row || row.expires_at <= now || row.status !== 'active') return null
    return { sessionId: row.session_id, userId: row.user_id, expiresAt: row.expires_at }
  }

  getUser(userId) {
    const row = this.findUser(userId)
    return row ? publicUser(row) : null
  }

  recordConsent(userId, payload) {
    const consentType = String(payload && payload.type || '').trim()
    const documentVersion = String(payload && payload.documentVersion || '').trim()
    const state = String(payload && payload.state || '').trim()
    if (!/^[a-z][a-z0-9_-]{1,63}$/.test(consentType)) {
      throw Object.assign(new Error('同意类型无效'), { statusCode: 400, type: 'invalid-consent-type' })
    }
    if (!documentVersion || documentVersion.length > 64) {
      throw Object.assign(new Error('隐私文档版本无效'), { statusCode: 400, type: 'invalid-consent-version' })
    }
    if (!['accepted', 'declined', 'withdrawn'].includes(state)) {
      throw Object.assign(new Error('同意状态无效'), { statusCode: 400, type: 'invalid-consent-state' })
    }
    const consent = {
      id: crypto.randomUUID(),
      userId,
      type: consentType,
      documentVersion,
      state,
      occurredAt: new Date().toISOString()
    }
    this.database.connection.prepare(`
      INSERT INTO user_consents (id, user_id, consent_type, document_version, state, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(consent.id, consent.userId, consent.type, consent.documentVersion, consent.state, consent.occurredAt)
    return consent
  }

  listConsents(userId) {
    return this.database.connection.prepare(`
      SELECT id, consent_type AS type, document_version AS documentVersion,
        state, occurred_at AS occurredAt
      FROM user_consents
      WHERE user_id = ?
      ORDER BY occurred_at DESC
    `).all(userId)
  }

  logout(authorization) {
    const token = String(authorization || '').replace(/^Bearer\s+/i, '')
    if (!token) return
    this.database.connection.prepare(`
      UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL
    `).run(new Date().toISOString(), tokenHash(token))
  }

  decryptExternalId(userId) {
    const row = this.database.connection.prepare('SELECT wechat_id_ciphertext FROM users WHERE id = ?').get(userId)
    if (!row || !row.wechat_id_ciphertext) throw new Error('用户微信身份不存在')
    return this.identityCrypto.decryptExternalId(row.wechat_id_ciphertext)
  }
}

export function createUserAuthService(options) {
  const environment = options.environment || process.env.NODE_ENV || 'development'
  const developmentKeys = developmentIdentityKeys()
  const lookupKey = options.lookupKey || process.env.KAIKOU_USER_IDENTITY_LOOKUP_KEY || (environment === 'production' ? '' : developmentKeys.lookupKey)
  const encryptionKey = options.encryptionKey || process.env.KAIKOU_USER_IDENTITY_ENCRYPTION_KEY || (environment === 'production' ? '' : developmentKeys.encryptionKey)
  if (!lookupKey || !encryptionKey) throw new Error('生产环境必须配置用户身份查找和加密密钥')
  const ttlDays = Number(options.sessionTtlDays || process.env.KAIKOU_USER_SESSION_TTL_DAYS || 30)
  if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > 90) throw new Error('用户会话有效天数必须在 1 到 90 之间')
  return new UserAuthService({
    database: options.database,
    loginProvider: options.loginProvider || createWechatLoginProvider({
      environment,
      provider: options.loginProviderName,
      appId: options.appId,
      appSecret: options.appSecret,
      fetch: options.fetch
    }),
    identityCrypto: options.identityCrypto || createIdentityCrypto({ lookupKey, encryptionKey }),
    sessionLifetimeMs: ttlDays * 24 * 60 * 60 * 1000
  })
}
