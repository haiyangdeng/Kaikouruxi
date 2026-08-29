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
    playbackRate: 1
  }
}

function defaultLearning() {
  return {
    progress: {},
    attempts: {},
    favorites: [],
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

function getProfile() {
  return Object.assign(defaultProfile(), safeGet(PROFILE_KEY, {}))
}

function saveProfile(patch) {
  const profile = Object.assign(getProfile(), patch)
  safeSet(PROFILE_KEY, profile)
  return profile
}

function getLearning() {
  return Object.assign(defaultLearning(), safeGet(LEARNING_KEY, {}))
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
  return learning.progress[lessonId]
}

function recordAttempt(payload) {
  const learning = getLearning()
  const sentenceAttempts = learning.attempts[payload.sentenceId] || []
  const attempt = Object.assign({}, payload, {
    createdAt: Date.now(),
    valid: true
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
  const daily = learning.daily[day] || { validAttempts: 0, completedLessons: [] }
  daily.validAttempts += 1
  learning.daily[day] = daily
  saveLearning(learning)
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
  const daily = learning.daily[day] || { validAttempts: 0, completedLessons: [] }
  if (!daily.completedLessons.includes(lessonId)) daily.completedLessons.push(lessonId)
  learning.daily[day] = daily
  saveLearning(learning)
  return progress
}

function toggleFavorite(sentenceId) {
  const learning = getLearning()
  const index = learning.favorites.indexOf(sentenceId)
  if (index >= 0) learning.favorites.splice(index, 1)
  else learning.favorites.push(sentenceId)
  saveLearning(learning)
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

module.exports = {
  attemptsFor,
  bestAttempt,
  completeLesson,
  getLearning,
  getProfile,
  getProgress,
  getReviewSentenceIds,
  getStats,
  isFavorite,
  recordAttempt,
  resetLearning,
  saveProfile,
  skipSentence,
  toggleFavorite,
  updateProgress
}

