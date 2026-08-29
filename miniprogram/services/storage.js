const PROFILE_KEY = 'kaikou.profile.v1'
const LEARNING_KEY = 'kaikou.learning.v1'

function localDateKey(date) {
  const value = date || new Date()
  const year = value.getFullYear()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function defaultProfile() {
  return {
    level: 'A2',
    levelChosen: false,
    autoPlay: true,
    playbackRate: 1,
    updatedAt: Date.now()
  }
}

function defaultLearning() {
  return {
    progress: {},
    attempts: {},
    favorites: [],
    favoriteStates: {},
    daily: {}
  }
}

function safeGet(key, fallback) {
  try {
    return wx.getStorageSync(key) || fallback
  } catch (error) {
    return fallback
  }
}

function safeSet(key, value) {
  try {
    wx.setStorageSync(key, value)
  } catch (error) {
    console.warn('保存本地学习数据失败', error)
  }
}

function createRecordId(prefix) {
  return `${prefix || 'local'}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
}

function scheduleSync() {
  setTimeout(() => {
    try {
      require('./sync').schedule()
    } catch (error) {
      console.warn('安排学习数据同步失败', error)
    }
  }, 0)
}

function getProfile() {
  const stored = safeGet(PROFILE_KEY, {})
  const profile = Object.assign(defaultProfile(), stored)
  if (!stored.updatedAt) safeSet(PROFILE_KEY, profile)
  return profile
}

function saveProfile(patch) {
  const profile = Object.assign(getProfile(), patch, { updatedAt: Date.now() })
  safeSet(PROFILE_KEY, profile)
  scheduleSync()
  return profile
}

function getLearning() {
  const learning = Object.assign(defaultLearning(), safeGet(LEARNING_KEY, {}))
  learning.progress = learning.progress || {}
  learning.attempts = learning.attempts || {}
  learning.favorites = Array.isArray(learning.favorites) ? learning.favorites : []
  learning.favoriteStates = learning.favoriteStates || {}
  learning.daily = learning.daily || {}
  let migrated = false

  Object.keys(learning.attempts).forEach((sentenceId) => {
    learning.attempts[sentenceId] = (learning.attempts[sentenceId] || []).map((attempt) => {
      if (attempt.id && attempt.createdAt && attempt.valid !== undefined) return attempt
      migrated = true
      return Object.assign({}, attempt, {
        id: attempt.id || createRecordId('attempt'),
        createdAt: attempt.createdAt || Date.now(),
        valid: attempt.valid !== false
      })
    })
  })
  learning.favorites.forEach((sentenceId) => {
    if (learning.favoriteStates[sentenceId]) return
    learning.favoriteStates[sentenceId] = { active: true, updatedAt: Date.now() }
    migrated = true
  })
  Object.values(learning.progress).forEach((progress) => {
    if (!Array.isArray(progress.attemptedSentenceIds)) {
      progress.attemptedSentenceIds = []
      migrated = true
    }
    if (!Array.isArray(progress.skippedSentenceIds)) {
      progress.skippedSentenceIds = []
      migrated = true
    }
  })
  if (migrated) safeSet(LEARNING_KEY, learning)
  return learning
}

function saveLearning(learning) {
  safeSet(LEARNING_KEY, learning)
  return learning
}

function getProgress(lessonId) {
  return getLearning().progress[lessonId] || null
}

function updateProgress(lessonId, patch) {
  const learning = getLearning()
  const current = learning.progress[lessonId] || {
    lessonId,
    stage: 'imitate',
    position: 0,
    attemptedSentenceIds: [],
    skippedSentenceIds: [],
    roleplayComplete: false,
    completed: false,
    startedAt: Date.now()
  }
  learning.progress[lessonId] = Object.assign(current, patch, { updatedAt: Date.now() })
  saveLearning(learning)
  scheduleSync()
  return learning.progress[lessonId]
}

function recordAttempt(payload) {
  const learning = getLearning()
  const sentenceAttempts = learning.attempts[payload.sentenceId] || []
  const attempt = Object.assign({}, payload, {
    id: payload.id || createRecordId('attempt'),
    createdAt: payload.createdAt || Date.now(),
    valid: payload.valid !== false
  })
  sentenceAttempts.push(attempt)
  learning.attempts[payload.sentenceId] = sentenceAttempts.slice(-10)

  const progress = learning.progress[payload.lessonId] || {
    lessonId: payload.lessonId,
    attemptedSentenceIds: [],
    skippedSentenceIds: [],
    stage: payload.stage || 'imitate',
    position: 0,
    roleplayComplete: false,
    completed: false,
    startedAt: Date.now()
  }
  if (!progress.attemptedSentenceIds.includes(payload.sentenceId)) {
    progress.attemptedSentenceIds.push(payload.sentenceId)
  }
  progress.updatedAt = Date.now()
  learning.progress[payload.lessonId] = progress

  const day = localDateKey()
  const daily = learning.daily[day] || { validAttempts: 0, completedLessons: [], updatedAt: Date.now() }
  daily.validAttempts += 1
  daily.updatedAt = Date.now()
  learning.daily[day] = daily
  saveLearning(learning)
  scheduleSync()
  return attempt
}

function skipSentence(lessonId, sentenceId) {
  const progress = updateProgress(lessonId, {})
  if (!progress.skippedSentenceIds.includes(sentenceId)) progress.skippedSentenceIds.push(sentenceId)
  return updateProgress(lessonId, progress)
}

function completeLesson(lessonId, roleplayComplete) {
  const learning = getLearning()
  const progress = learning.progress[lessonId] || { attemptedSentenceIds: [], skippedSentenceIds: [] }
  progress.completed = true
  progress.roleplayComplete = Boolean(roleplayComplete)
  progress.completedAt = Date.now()
  progress.updatedAt = Date.now()
  learning.progress[lessonId] = progress
  const day = localDateKey()
  const daily = learning.daily[day] || { validAttempts: 0, completedLessons: [], updatedAt: Date.now() }
  if (!daily.completedLessons.includes(lessonId)) daily.completedLessons.push(lessonId)
  daily.updatedAt = Date.now()
  learning.daily[day] = daily
  saveLearning(learning)
  scheduleSync()
  return progress
}

function toggleFavorite(sentenceId) {
  const learning = getLearning()
  const index = learning.favorites.indexOf(sentenceId)
  if (index >= 0) learning.favorites.splice(index, 1)
  else learning.favorites.push(sentenceId)
  learning.favoriteStates[sentenceId] = { active: index < 0, updatedAt: Date.now() }
  saveLearning(learning)
  scheduleSync()
  return index < 0
}

function isFavorite(sentenceId) {
  return getLearning().favorites.includes(sentenceId)
}

function attemptsFor(sentenceId) {
  return getLearning().attempts[sentenceId] || []
}

function bestAttempt(sentenceId) {
  return attemptsFor(sentenceId).reduce((best, attempt) => {
    if (!best || Number(attempt.overall) > Number(best.overall)) return attempt
    return best
  }, null)
}

function getReviewSentenceIds() {
  const learning = getLearning()
  const ids = new Set(learning.favorites)
  Object.keys(learning.attempts).forEach((sentenceId) => {
    const best = bestAttempt(sentenceId)
    if (best && best.overall < 75) ids.add(sentenceId)
  })
  Object.values(learning.progress).forEach((progress) => {
    ;(progress.skippedSentenceIds || []).forEach((sentenceId) => ids.add(sentenceId))
  })
  return Array.from(ids)
}

function getStats() {
  const learning = getLearning()
  const completedLessonIds = Object.keys(learning.progress).filter((id) => learning.progress[id].completed)
  const totalAttempts = Object.values(learning.attempts).reduce((total, attempts) => total + attempts.length, 0)
  const activeDates = Object.keys(learning.daily)
    .filter((date) => learning.daily[date].validAttempts > 0)
    .sort()
  let streak = 0
  const cursor = new Date()
  if (!learning.daily[localDateKey(cursor)]) cursor.setDate(cursor.getDate() - 1)
  while (learning.daily[localDateKey(cursor)] && learning.daily[localDateKey(cursor)].validAttempts > 0) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return {
    completedLessons: completedLessonIds.length,
    totalAttempts,
    streak,
    activeDays: activeDates.length
  }
}

function resetLearning() {
  safeSet(LEARNING_KEY, defaultLearning())
}

function timestampValue(value) {
  if (typeof value === 'number') return value
  const parsed = new Date(value || 0).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

function buildSyncPayload(operationId) {
  const learning = getLearning()
  return {
    operationId,
    profile: getProfile(),
    progress: Object.keys(learning.progress).map((lessonId) => Object.assign(
      { lessonId },
      learning.progress[lessonId]
    )),
    attempts: Object.values(learning.attempts).reduce((items, attempts) => items.concat(attempts), []),
    favorites: Object.keys(learning.favoriteStates).map((sentenceId) => Object.assign(
      { sentenceId },
      learning.favoriteStates[sentenceId]
    )),
    daily: Object.keys(learning.daily).map((date) => {
      const day = learning.daily[date]
      return {
        date,
        validAttempts: Number(day.validAttempts) || 0,
        completedLessons: Math.max(
          Array.isArray(day.completedLessons) ? day.completedLessons.length : 0,
          Number(day.completedLessonCount) || 0
        ),
        updatedAt: day.updatedAt || Date.now()
      }
    })
  }
}

function mergeServerSnapshot(snapshot) {
  if (!snapshot) return
  const localProfile = getProfile()
  if (snapshot.profile && timestampValue(snapshot.profile.updatedAt) >= timestampValue(localProfile.updatedAt)) {
    safeSet(PROFILE_KEY, Object.assign({}, localProfile, snapshot.profile))
  }

  const learning = getLearning()
  ;(snapshot.progress || []).forEach((incoming) => {
    const current = learning.progress[incoming.lessonId]
    if (!current) {
      learning.progress[incoming.lessonId] = incoming
      return
    }
    const incomingNewer = timestampValue(incoming.updatedAt) >= timestampValue(current.updatedAt)
    learning.progress[incoming.lessonId] = Object.assign({}, incomingNewer ? current : incoming, incomingNewer ? incoming : current, {
      attemptedSentenceIds: Array.from(new Set(
        (current.attemptedSentenceIds || []).concat(incoming.attemptedSentenceIds || [])
      )),
      skippedSentenceIds: Array.from(new Set(
        (current.skippedSentenceIds || []).concat(incoming.skippedSentenceIds || [])
      )),
      roleplayComplete: Boolean(current.roleplayComplete || incoming.roleplayComplete),
      completed: Boolean(current.completed || incoming.completed),
      updatedAt: incomingNewer ? incoming.updatedAt : current.updatedAt
    })
  })

  const attemptMap = new Map()
  Object.values(learning.attempts).forEach((attempts) => attempts.forEach((attempt) => attemptMap.set(attempt.id, attempt)))
  ;(snapshot.attempts || []).forEach((attempt) => attemptMap.set(attempt.id, attempt))
  learning.attempts = {}
  Array.from(attemptMap.values())
    .sort((left, right) => timestampValue(left.createdAt) - timestampValue(right.createdAt))
    .forEach((attempt) => {
      const attempts = learning.attempts[attempt.sentenceId] || []
      attempts.push(attempt)
      learning.attempts[attempt.sentenceId] = attempts.slice(-10)
    })

  ;(snapshot.favorites || []).forEach((incoming) => {
    const current = learning.favoriteStates[incoming.sentenceId]
    if (!current || timestampValue(incoming.updatedAt) >= timestampValue(current.updatedAt)) {
      learning.favoriteStates[incoming.sentenceId] = {
        active: Boolean(incoming.active),
        updatedAt: incoming.updatedAt
      }
    }
  })
  learning.favorites = Object.keys(learning.favoriteStates)
    .filter((sentenceId) => learning.favoriteStates[sentenceId].active)

  ;(snapshot.daily || []).forEach((incoming) => {
    const current = learning.daily[incoming.date] || { validAttempts: 0, completedLessons: [] }
    learning.daily[incoming.date] = Object.assign({}, current, {
      validAttempts: Math.max(Number(current.validAttempts) || 0, Number(incoming.validAttempts) || 0),
      completedLessonCount: Math.max(
        Array.isArray(current.completedLessons) ? current.completedLessons.length : 0,
        Number(current.completedLessonCount) || 0,
        Number(incoming.completedLessons) || 0
      ),
      updatedAt: timestampValue(incoming.updatedAt) >= timestampValue(current.updatedAt)
        ? incoming.updatedAt
        : current.updatedAt
    })
  })
  safeSet(LEARNING_KEY, learning)
}

module.exports = {
  attemptsFor,
  bestAttempt,
  buildSyncPayload,
  createRecordId,
  completeLesson,
  getLearning,
  getProfile,
  getProgress,
  getReviewSentenceIds,
  getStats,
  isFavorite,
  localDateKey,
  mergeServerSnapshot,
  recordAttempt,
  resetLearning,
  saveProfile,
  skipSentence,
  toggleFavorite,
  updateProgress
}
