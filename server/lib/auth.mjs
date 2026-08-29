import crypto from 'node:crypto'

const tokenLifetimeMs = 8 * 60 * 60 * 1000

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left))
  const rightBuffer = Buffer.from(String(right))
  if (leftBuffer.length !== rightBuffer.length) return false
  return crypto.timingSafeEqual(leftBuffer, rightBuffer)
}

function verifyScrypt(password, encoded) {
  const [salt, expected] = String(encoded).split(':')
  if (!salt || !expected) return false
  const actual = crypto.scryptSync(password, salt, 64).toString('hex')
  return safeEqual(actual, expected)
}

function normalizeAccount(account) {
  return {
    username: account.username,
    password: account.password,
    passwordHash: account.passwordHash,
    roles: Array.isArray(account.roles) ? account.roles : []
  }
}

export function loadAccounts() {
  if (process.env.KAIKOU_ADMIN_ACCOUNTS_JSON) {
    const accounts = JSON.parse(process.env.KAIKOU_ADMIN_ACCOUNTS_JSON)
    if (!Array.isArray(accounts) || accounts.length === 0) throw new Error('KAIKOU_ADMIN_ACCOUNTS_JSON 必须是非空数组')
    return accounts.map(normalizeAccount)
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('生产环境必须配置 KAIKOU_ADMIN_ACCOUNTS_JSON')
  }
  return [
    { username: 'admin', password: 'local-admin-only', roles: ['superadmin', 'editor', 'reviewer'] },
    { username: 'editor', password: 'local-editor-only', roles: ['editor'] },
    { username: 'reviewer', password: 'local-reviewer-only', roles: ['reviewer'] }
  ]
}

export function createAuth(accounts) {
  const sessions = new Map()
  const failures = new Map()

  function authenticate(username, password, ipAddress) {
    const failure = failures.get(ipAddress) || { count: 0, blockedUntil: 0 }
    if (failure.blockedUntil > Date.now()) {
      return { error: '尝试次数过多，请稍后再试', statusCode: 429 }
    }
    const account = accounts.find((item) => item.username === username)
    const valid = account && (
      account.passwordHash ? verifyScrypt(password, account.passwordHash) : safeEqual(password, account.password || '')
    )
    if (!valid) {
      failure.count += 1
      if (failure.count >= 5) {
        failure.blockedUntil = Date.now() + 60 * 1000
        failure.count = 0
      }
      failures.set(ipAddress, failure)
      return { error: '账号或密码不正确', statusCode: 401 }
    }
    failures.delete(ipAddress)
    const token = crypto.randomBytes(32).toString('hex')
    const session = {
      token,
      username: account.username,
      roles: account.roles,
      expiresAt: Date.now() + tokenLifetimeMs
    }
    sessions.set(token, session)
    return { session }
  }

  function readSession(authorization) {
    const token = String(authorization || '').replace(/^Bearer\s+/i, '')
    const session = sessions.get(token)
    if (!session) return null
    if (session.expiresAt <= Date.now()) {
      sessions.delete(token)
      return null
    }
    return session
  }

  function logout(token) {
    sessions.delete(String(token || '').replace(/^Bearer\s+/i, ''))
  }

  return { authenticate, logout, readSession }
}

export function hasRole(session, allowedRoles) {
  if (!session) return false
  if (session.roles.includes('superadmin')) return true
  return allowedRoles.some((role) => session.roles.includes(role))
}

