import crypto from 'node:crypto'

const allowedStages = new Set(['imitate', 'recall', 'roleplay', 'review'])

function badRequest(message, type = 'invalid-sync') {
  return Object.assign(new Error(message), { statusCode: 400, type })
}

function identifier(value, label, maximum = 100) {
  const normalized = String(value || '').trim()
  if (!normalized || normalized.length > maximum || !/^[a-zA-Z0-9:_-]+$/.test(normalized)) {
    throw badRequest(`${label}无效`)
  }
  return normalized
}

function timestamp(value, fallback = new Date().toISOString()) {
  const date = typeof value === 'number' ? new Date(value) : new Date(String(value || ''))
  if (!Number.isFinite(date.getTime())) return fallback
  const latestAllowed = Date.now() + 5 * 60 * 1000
  return new Date(Math.min(date.getTime(), latestAllowed)).toISOString()
}

function booleanInteger(value) {
  return value ? 1 : 0
}

function score(value, label) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0 || number > 100) throw badRequest(`${label}分数无效`)
  return Math.round(number)
}

function limitedArray(value, label, maximum) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.length > maximum) throw badRequest(`${label}数量无效`)
  return value
}

function normalizeProfile(value) {
  if (!value) return null
  const level = ['A1', 'A2', 'B1'].includes(value.level) ? value.level : 'A2'
  const playbackRate = Number(value.playbackRate) === 0.8 ? 0.8 : 1
  return {
    level,
    levelChosen: booleanInteger(value.levelChosen),
    autoPlay: booleanInteger(value.autoPlay !== false),
    playbackRate,
    updatedAt: timestamp(value.updatedAt)
  }
}

function normalizeProgress(value) {
  const stage = allowedStages.has(value.stage) ? value.stage : 'imitate'
  return {
    lessonId: identifier(value.lessonId, '课程 ID'),
    stage,
    position: Math.max(0, Math.min(100, Math.trunc(Number(value.position) || 0))),
    attemptedSentenceIds: limitedArray(value.attemptedSentenceIds, '已练句子', 100)
      .map((item) => identifier(item, '句子 ID')),
    skippedSentenceIds: limitedArray(value.skippedSentenceIds, '跳过句子', 100)
      .map((item) => identifier(item, '句子 ID')),
    roleplayComplete: booleanInteger(value.roleplayComplete),
    completed: booleanInteger(value.completed),
    startedAt: timestamp(value.startedAt),
    completedAt: value.completedAt ? timestamp(value.completedAt) : null,
    updatedAt: timestamp(value.updatedAt)
  }
}

function normalizeAttempt(value) {
  return {
    id: identifier(value.id, '练习记录 ID', 120),
    lessonId: identifier(value.lessonId, '课程 ID'),
    sentenceId: identifier(value.sentenceId, '句子 ID'),
    stage: allowedStages.has(value.stage) ? value.stage : 'imitate',
    accuracy: score(value.accuracy, '准确度'),
    fluency: score(value.fluency, '流利度'),
    completeness: score(value.completeness, '完整度'),
    overall: score(value.overall, '综合'),
    provider: String(value.provider || 'legacy-local').slice(0, 80),
    valid: booleanInteger(value.valid !== false),
    createdAt: timestamp(value.createdAt)
  }
}

function normalizeFavorite(value) {
  return {
    sentenceId: identifier(value.sentenceId, '收藏句子 ID'),
    active: booleanInteger(value.active),
    updatedAt: timestamp(value.updatedAt)
  }
}

function normalizeDaily(value) {
  const date = String(value.date || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest('学习日期无效')
  return {
    date,
    validAttempts: Math.max(0, Math.min(10000, Math.trunc(Number(value.validAttempts) || 0))),
    completedLessons: Math.max(0, Math.min(1000, Math.trunc(Number(value.completedLessons) || 0))),
    updatedAt: timestamp(value.updatedAt)
  }
}

function normalizePayload(payload) {
  return {
    operationId: identifier(payload && payload.operationId, '同步操作 ID', 120),
    profile: normalizeProfile(payload.profile),
    progress: limitedArray(payload.progress, '课程进度', 500).map(normalizeProgress),
    attempts: limitedArray(payload.attempts, '练习记录', 2000).map(normalizeAttempt),
    favorites: limitedArray(payload.favorites, '收藏记录', 2000).map(normalizeFavorite),
    daily: limitedArray(payload.daily, '每日活动', 3660).map(normalizeDaily)
  }
}

function snapshot(database, userId) {
  const profileRow = database.connection.prepare(`
    SELECT level, level_chosen, auto_play, playback_rate, updated_at
    FROM user_profiles WHERE user_id = ?
  `).get(userId)
  const progressRows = database.connection.prepare(`
    SELECT lesson_id, stage, position, roleplay_complete, completed,
      started_at, completed_at, updated_at
    FROM lesson_progress WHERE user_id = ? ORDER BY updated_at
  `).all(userId)
  const sentenceRows = database.connection.prepare(`
    SELECT lesson_id, sentence_id, kind FROM progress_sentences WHERE user_id = ?
  `).all(userId)
  const sentenceSets = new Map()
  for (const row of sentenceRows) {
    if (!sentenceSets.has(row.lesson_id)) sentenceSets.set(row.lesson_id, { attempted: [], skipped: [] })
    sentenceSets.get(row.lesson_id)[row.kind].push(row.sentence_id)
  }

  return {
    cursor: new Date().toISOString(),
    profile: profileRow ? {
      level: profileRow.level,
      levelChosen: Boolean(profileRow.level_chosen),
      autoPlay: Boolean(profileRow.auto_play),
      playbackRate: Number(profileRow.playback_rate),
      updatedAt: profileRow.updated_at
    } : null,
    progress: progressRows.map((row) => {
      const sets = sentenceSets.get(row.lesson_id) || { attempted: [], skipped: [] }
      return {
        lessonId: row.lesson_id,
        stage: row.stage,
        position: row.position,
        attemptedSentenceIds: sets.attempted,
        skippedSentenceIds: sets.skipped,
        roleplayComplete: Boolean(row.roleplay_complete),
        completed: Boolean(row.completed),
        startedAt: row.started_at,
        completedAt: row.completed_at,
        updatedAt: row.updated_at
      }
    }),
    attempts: database.connection.prepare(`
      SELECT id, lesson_id AS lessonId, sentence_id AS sentenceId, stage,
        accuracy, fluency, completeness, overall, provider, valid,
        created_at AS createdAt
      FROM attempts WHERE user_id = ? ORDER BY created_at DESC LIMIT 2000
    `).all(userId).reverse().map((row) => Object.assign(row, { valid: Boolean(row.valid) })),
    favorites: database.connection.prepare(`
      SELECT sentence_id AS sentenceId, active, updated_at AS updatedAt
      FROM favorites WHERE user_id = ? ORDER BY updated_at
    `).all(userId).map((row) => Object.assign(row, { active: Boolean(row.active) })),
    daily: database.connection.prepare(`
      SELECT activity_date AS date, valid_attempts AS validAttempts,
        completed_lessons AS completedLessons, updated_at AS updatedAt
      FROM daily_activities WHERE user_id = ? ORDER BY activity_date
    `).all(userId)
  }
}

export class LearningSyncService {
  constructor(options) {
    this.database = options.database
  }

  getSnapshot(userId) {
    return snapshot(this.database, userId)
  }

  sync(userId, rawPayload) {
    const payload = normalizePayload(rawPayload || {})
    const existing = this.database.connection.prepare(`
      SELECT processed_at FROM sync_operations WHERE user_id = ? AND operation_id = ?
    `).get(userId, payload.operationId)
    if (existing) return { deduplicated: true, snapshot: this.getSnapshot(userId) }

    const upsertProfile = this.database.connection.prepare(`
      UPDATE user_profiles SET
        level = ?, level_chosen = ?, auto_play = ?, playback_rate = ?, updated_at = ?
      WHERE user_id = ? AND (level_chosen = 0 OR updated_at < ?)
    `)
    const upsertProgress = this.database.connection.prepare(`
      INSERT INTO lesson_progress (
        user_id, lesson_id, stage, position, roleplay_complete, completed,
        started_at, completed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, lesson_id) DO UPDATE SET
        stage = CASE WHEN excluded.updated_at > lesson_progress.updated_at THEN excluded.stage ELSE lesson_progress.stage END,
        position = CASE WHEN excluded.updated_at > lesson_progress.updated_at THEN excluded.position ELSE lesson_progress.position END,
        roleplay_complete = MAX(lesson_progress.roleplay_complete, excluded.roleplay_complete),
        completed = MAX(lesson_progress.completed, excluded.completed),
        started_at = MIN(lesson_progress.started_at, excluded.started_at),
        completed_at = CASE
          WHEN lesson_progress.completed_at IS NULL THEN excluded.completed_at
          WHEN excluded.completed_at IS NULL THEN lesson_progress.completed_at
          ELSE MIN(lesson_progress.completed_at, excluded.completed_at)
        END,
        updated_at = MAX(lesson_progress.updated_at, excluded.updated_at)
    `)
    const insertProgressSentence = this.database.connection.prepare(`
      INSERT INTO progress_sentences (user_id, lesson_id, sentence_id, kind, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, lesson_id, sentence_id, kind) DO UPDATE SET
        updated_at = MAX(progress_sentences.updated_at, excluded.updated_at)
    `)
    const insertAttempt = this.database.connection.prepare(`
      INSERT OR IGNORE INTO attempts (
        id, user_id, lesson_id, sentence_id, stage, accuracy, fluency,
        completeness, overall, provider, valid, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const upsertFavorite = this.database.connection.prepare(`
      INSERT INTO favorites (user_id, sentence_id, active, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, sentence_id) DO UPDATE SET
        active = excluded.active,
        updated_at = excluded.updated_at
      WHERE excluded.updated_at > favorites.updated_at
    `)
    const upsertDaily = this.database.connection.prepare(`
      INSERT INTO daily_activities (
        user_id, activity_date, valid_attempts, completed_lessons, updated_at
      ) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, activity_date) DO UPDATE SET
        valid_attempts = MAX(daily_activities.valid_attempts, excluded.valid_attempts),
        completed_lessons = MAX(daily_activities.completed_lessons, excluded.completed_lessons),
        updated_at = MAX(daily_activities.updated_at, excluded.updated_at)
    `)

    this.database.transaction(() => {
      if (payload.profile) {
        upsertProfile.run(
          payload.profile.level,
          payload.profile.levelChosen,
          payload.profile.autoPlay,
          payload.profile.playbackRate,
          payload.profile.updatedAt,
          userId,
          payload.profile.updatedAt
        )
      }
      for (const progress of payload.progress) {
        upsertProgress.run(
          userId, progress.lessonId, progress.stage, progress.position,
          progress.roleplayComplete, progress.completed, progress.startedAt,
          progress.completedAt, progress.updatedAt
        )
        for (const sentenceId of progress.attemptedSentenceIds) {
          insertProgressSentence.run(userId, progress.lessonId, sentenceId, 'attempted', progress.updatedAt)
        }
        for (const sentenceId of progress.skippedSentenceIds) {
          insertProgressSentence.run(userId, progress.lessonId, sentenceId, 'skipped', progress.updatedAt)
        }
      }
      for (const attempt of payload.attempts) {
        insertAttempt.run(
          attempt.id, userId, attempt.lessonId, attempt.sentenceId, attempt.stage,
          attempt.accuracy, attempt.fluency, attempt.completeness, attempt.overall,
          attempt.provider, attempt.valid, attempt.createdAt
        )
      }
      for (const favorite of payload.favorites) {
        upsertFavorite.run(userId, favorite.sentenceId, favorite.active, favorite.updatedAt)
      }
      for (const day of payload.daily) {
        upsertDaily.run(userId, day.date, day.validAttempts, day.completedLessons, day.updatedAt)
      }
      this.database.connection.prepare(`
        INSERT INTO sync_operations (user_id, operation_id, processed_at) VALUES (?, ?, ?)
      `).run(userId, payload.operationId, new Date().toISOString())
      this.database.connection.prepare('UPDATE users SET last_active_at = ? WHERE id = ?')
        .run(new Date().toISOString(), userId)
    })()

    return { deduplicated: false, snapshot: this.getSnapshot(userId) }
  }

  recordEvaluationAttempt(userId, value) {
    const attempt = normalizeAttempt(value)
    const activityDate = String(value.activityDate || '')
    const now = new Date().toISOString()
    this.database.transaction(() => {
      const inserted = this.database.connection.prepare(`
        INSERT OR IGNORE INTO attempts (
          id, user_id, lesson_id, sentence_id, stage, accuracy, fluency,
          completeness, overall, provider, valid, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        attempt.id, userId, attempt.lessonId, attempt.sentenceId, attempt.stage,
        attempt.accuracy, attempt.fluency, attempt.completeness, attempt.overall,
        attempt.provider, attempt.valid, attempt.createdAt
      )
      if (inserted.changes && /^\d{4}-\d{2}-\d{2}$/.test(activityDate)) {
        this.database.connection.prepare(`
          INSERT INTO daily_activities (
            user_id, activity_date, valid_attempts, completed_lessons, updated_at
          ) VALUES (?, ?, 1, 0, ?)
          ON CONFLICT(user_id, activity_date) DO UPDATE SET
            valid_attempts = daily_activities.valid_attempts + 1,
            updated_at = excluded.updated_at
        `).run(userId, activityDate, now)
      }
    })()
    return attempt
  }
}

export function createLearningSyncService(options) {
  return new LearningSyncService(options)
}

export function newSyncOperationId() {
  return crypto.randomUUID()
}
