import crypto from 'node:crypto'

function badRequest(message, type = 'invalid-user-operation') {
  return Object.assign(new Error(message), { statusCode: 400, type })
}

function requireReason(value) {
  const reason = String(value || '').trim()
  if (reason.length < 3 || reason.length > 200) throw badRequest('请填写 3～200 字的操作原因')
  return reason
}

function publicUser(row) {
  return {
    id: row.id,
    status: row.status,
    level: row.level || 'A2',
    levelChosen: Boolean(row.level_chosen),
    createdAt: row.created_at,
    lastActiveAt: row.last_active_at,
    deletedAt: row.deleted_at,
    validAttempts: Number(row.valid_attempts) || 0,
    completedLessons: Number(row.completed_lessons) || 0,
    activeEntitlement: row.entitlement_code ? {
      code: row.entitlement_code,
      endsAt: row.entitlement_ends_at
    } : null
  }
}

export class UserManagementService {
  constructor(options) {
    this.database = options.database
    this.audit = options.audit
  }

  listUsers(options = {}) {
    const query = String(options.query || '').trim()
    const status = ['active', 'disabled', 'deleted'].includes(options.status) ? options.status : ''
    const limit = Math.max(1, Math.min(100, Number(options.limit) || 50))
    const offset = Math.max(0, Number(options.offset) || 0)
    const where = []
    const parameters = []
    if (query) {
      where.push('users.id LIKE ?')
      parameters.push(`${query.replace(/[%_]/g, '')}%`)
    }
    if (status) {
      where.push('users.status = ?')
      parameters.push(status)
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const rows = this.database.connection.prepare(`
      SELECT users.id, users.status, users.created_at, users.last_active_at, users.deleted_at,
        user_profiles.level, user_profiles.level_chosen,
        (SELECT COUNT(*) FROM attempts WHERE attempts.user_id = users.id AND attempts.valid = 1) AS valid_attempts,
        (SELECT COUNT(*) FROM lesson_progress WHERE lesson_progress.user_id = users.id AND lesson_progress.completed = 1) AS completed_lessons,
        (SELECT code FROM entitlements
          WHERE entitlements.user_id = users.id AND entitlements.status = 'active' AND entitlements.ends_at > ?
          ORDER BY entitlements.ends_at DESC LIMIT 1) AS entitlement_code,
        (SELECT ends_at FROM entitlements
          WHERE entitlements.user_id = users.id AND entitlements.status = 'active' AND entitlements.ends_at > ?
          ORDER BY entitlements.ends_at DESC LIMIT 1) AS entitlement_ends_at
      FROM users
      LEFT JOIN user_profiles ON user_profiles.user_id = users.id
      ${clause}
      ORDER BY users.last_active_at DESC
      LIMIT ? OFFSET ?
    `).all(new Date().toISOString(), new Date().toISOString(), ...parameters, limit, offset)
    const total = this.database.connection.prepare(`
      SELECT COUNT(*) AS count FROM users ${clause}
    `).get(...parameters).count
    return { items: rows.map(publicUser), total, limit, offset }
  }

  getUser(userId) {
    const row = this.database.connection.prepare(`
      SELECT users.id, users.status, users.created_at, users.last_active_at, users.deleted_at,
        user_profiles.level, user_profiles.level_chosen,
        (SELECT COUNT(*) FROM attempts WHERE attempts.user_id = users.id AND attempts.valid = 1) AS valid_attempts,
        (SELECT COUNT(*) FROM lesson_progress WHERE lesson_progress.user_id = users.id AND lesson_progress.completed = 1) AS completed_lessons,
        (SELECT code FROM entitlements
          WHERE entitlements.user_id = users.id AND entitlements.status = 'active' AND entitlements.ends_at > ?
          ORDER BY entitlements.ends_at DESC LIMIT 1) AS entitlement_code,
        (SELECT ends_at FROM entitlements
          WHERE entitlements.user_id = users.id AND entitlements.status = 'active' AND entitlements.ends_at > ?
          ORDER BY entitlements.ends_at DESC LIMIT 1) AS entitlement_ends_at
      FROM users
      LEFT JOIN user_profiles ON user_profiles.user_id = users.id
      WHERE users.id = ?
    `).get(new Date().toISOString(), new Date().toISOString(), userId)
    if (!row) throw Object.assign(new Error('用户不存在'), { statusCode: 404, type: 'user-not-found' })
    const user = publicUser(row)
    user.progress = this.database.connection.prepare(`
      SELECT lesson_id AS lessonId, stage, position, roleplay_complete AS roleplayComplete,
        completed, updated_at AS updatedAt
      FROM lesson_progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50
    `).all(userId).map((item) => Object.assign(item, {
      roleplayComplete: Boolean(item.roleplayComplete),
      completed: Boolean(item.completed)
    }))
    user.recentAttempts = this.database.connection.prepare(`
      SELECT id, lesson_id AS lessonId, sentence_id AS sentenceId, stage, overall,
        provider, created_at AS createdAt
      FROM attempts WHERE user_id = ? ORDER BY created_at DESC LIMIT 20
    `).all(userId)
    user.consents = this.database.connection.prepare(`
      SELECT consent_type AS type, document_version AS documentVersion,
        state, occurred_at AS occurredAt
      FROM user_consents WHERE user_id = ? ORDER BY occurred_at DESC LIMIT 20
    `).all(userId)
    user.entitlements = this.database.connection.prepare(`
      SELECT id, code, starts_at AS startsAt, ends_at AS endsAt, status,
        source_order_id AS sourceOrderId
      FROM entitlements WHERE user_id = ? ORDER BY ends_at DESC
    `).all(userId)
    return user
  }

  setStatus(userId, nextStatus, actor, reasonValue) {
    if (!['disabled', 'active'].includes(nextStatus)) throw badRequest('用户状态无效')
    const reason = requireReason(reasonValue)
    const current = this.database.connection.prepare('SELECT status FROM users WHERE id = ?').get(userId)
    if (!current) throw Object.assign(new Error('用户不存在'), { statusCode: 404 })
    if (current.status === 'deleted') throw Object.assign(new Error('已删除用户不能恢复或禁用'), { statusCode: 409 })
    const now = new Date().toISOString()
    this.database.transaction(() => {
      this.database.connection.prepare('UPDATE users SET status = ? WHERE id = ?').run(nextStatus, userId)
      if (nextStatus === 'disabled') {
        this.database.connection.prepare(`
          UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL
        `).run(now, userId)
      }
    })()
    this.audit(actor, nextStatus === 'disabled' ? 'disable-user' : 'restore-user', 'user', userId, reason)
    return this.getUser(userId)
  }

  requestDeletion(userId) {
    const existing = this.database.connection.prepare(`
      SELECT id, status, requested_at AS requestedAt
      FROM data_deletion_requests
      WHERE user_id = ? AND status IN ('pending', 'processing')
      ORDER BY requested_at DESC LIMIT 1
    `).get(userId)
    if (existing) return existing
    const request = {
      id: crypto.randomUUID(),
      status: 'pending',
      requestedAt: new Date().toISOString()
    }
    this.database.connection.prepare(`
      INSERT INTO data_deletion_requests (id, user_id, status, requested_at)
      VALUES (?, ?, 'pending', ?)
    `).run(request.id, userId, request.requestedAt)
    return request
  }

  listDeletionRequests(options = {}) {
    const status = ['pending', 'processing', 'completed', 'rejected'].includes(options.status)
      ? options.status
      : 'pending'
    return this.database.connection.prepare(`
      SELECT id, user_id AS userId, status, requested_at AS requestedAt,
        processed_at AS processedAt, note
      FROM data_deletion_requests WHERE status = ? ORDER BY requested_at
    `).all(status)
  }

  completeDeletion(requestId, actor, noteValue) {
    const note = requireReason(noteValue)
    const request = this.database.connection.prepare(`
      SELECT * FROM data_deletion_requests WHERE id = ?
    `).get(requestId)
    if (!request) throw Object.assign(new Error('删除申请不存在'), { statusCode: 404 })
    if (request.status === 'completed') return { id: request.id, status: request.status }
    if (!['pending', 'processing'].includes(request.status)) {
      throw Object.assign(new Error('当前删除申请不能完成'), { statusCode: 409 })
    }
    const now = new Date().toISOString()
    this.database.transaction(() => {
      const userId = request.user_id
      this.database.connection.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(userId)
      this.database.connection.prepare('DELETE FROM user_consents WHERE user_id = ?').run(userId)
      this.database.connection.prepare('DELETE FROM attempts WHERE user_id = ?').run(userId)
      this.database.connection.prepare('DELETE FROM progress_sentences WHERE user_id = ?').run(userId)
      this.database.connection.prepare('DELETE FROM lesson_progress WHERE user_id = ?').run(userId)
      this.database.connection.prepare('DELETE FROM favorites WHERE user_id = ?').run(userId)
      this.database.connection.prepare('DELETE FROM daily_activities WHERE user_id = ?').run(userId)
      this.database.connection.prepare('DELETE FROM sync_operations WHERE user_id = ?').run(userId)
      this.database.connection.prepare('DELETE FROM user_profiles WHERE user_id = ?').run(userId)
      this.database.connection.prepare(`
        UPDATE entitlements SET user_id = NULL, status = 'revoked', revoked_at = ?, updated_at = ?
        WHERE user_id = ?
      `).run(now, now, userId)
      this.database.connection.prepare('UPDATE orders SET user_id = NULL, updated_at = ? WHERE user_id = ?').run(now, userId)
      this.database.connection.prepare(`
        UPDATE users SET wechat_id_hash = NULL, wechat_id_ciphertext = NULL,
          status = 'deleted', deleted_at = ?, last_active_at = ?
        WHERE id = ?
      `).run(now, now, userId)
      this.database.connection.prepare(`
        UPDATE data_deletion_requests SET status = 'completed', processed_at = ?, note = ?
        WHERE id = ?
      `).run(now, note, requestId)
    })()
    this.audit(actor, 'complete-user-deletion', 'user', request.user_id, note)
    return { id: requestId, status: 'completed', processedAt: now }
  }
}

export function createUserManagementService(options) {
  return new UserManagementService(options)
}
