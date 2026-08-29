const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

test('一期本地数据获得稳定 ID 并可与服务端快照合并', () => {
  const values = new Map()
  values.set('kaikou.profile.v1', { level: 'A2', levelChosen: true, autoPlay: true, playbackRate: 1 })
  values.set('kaikou.learning.v1', {
    progress: {
      'coffee-natural-order': {
        lessonId: 'coffee-natural-order',
        stage: 'imitate',
        position: 1,
        attemptedSentenceIds: ['coffee-order-01'],
        skippedSentenceIds: [],
        completed: false,
        updatedAt: 1000
      }
    },
    attempts: {
      'coffee-order-01': [{
        lessonId: 'coffee-natural-order',
        sentenceId: 'coffee-order-01',
        stage: 'imitate',
        overall: 70,
        provider: 'development-mock'
      }]
    },
    favorites: ['coffee-order-01'],
    daily: {
      '2026-08-30': { validAttempts: 1, completedLessons: [] }
    }
  })
  global.wx = {
    getStorageSync(key) { return values.get(key) },
    setStorageSync(key, value) { values.set(key, structuredClone(value)) },
    removeStorageSync(key) { values.delete(key) }
  }

  const modulePath = path.resolve(__dirname, '../miniprogram/services/storage.js')
  delete require.cache[modulePath]
  const storage = require(modulePath)
  const first = storage.buildSyncPayload('migration_operation')
  const second = storage.buildSyncPayload('migration_operation_retry')
  assert.match(first.attempts[0].id, /^attempt_/)
  assert.equal(first.attempts[0].id, second.attempts[0].id)
  assert.equal(first.favorites[0].active, true)
  assert.ok(first.profile.updatedAt)

  storage.mergeServerSnapshot({
    profile: Object.assign({}, first.profile, { level: 'B1', updatedAt: new Date(Date.now() + 1000).toISOString() }),
    progress: [{
      lessonId: 'coffee-natural-order',
      stage: 'roleplay',
      position: 5,
      attemptedSentenceIds: ['coffee-order-02'],
      skippedSentenceIds: ['coffee-order-03'],
      completed: true,
      roleplayComplete: true,
      updatedAt: new Date(Date.now() + 1000).toISOString()
    }],
    attempts: [first.attempts[0]],
    favorites: [{
      sentenceId: 'coffee-order-01',
      active: false,
      updatedAt: new Date(Date.now() + 1000).toISOString()
    }],
    daily: [{
      date: '2026-08-30',
      validAttempts: 3,
      completedLessons: 1,
      updatedAt: new Date(Date.now() + 1000).toISOString()
    }]
  })

  const merged = storage.getLearning()
  assert.equal(storage.getProfile().level, 'B1')
  assert.equal(merged.progress['coffee-natural-order'].completed, true)
  assert.deepEqual(
    new Set(merged.progress['coffee-natural-order'].attemptedSentenceIds),
    new Set(['coffee-order-01', 'coffee-order-02'])
  )
  assert.equal(storage.isFavorite('coffee-order-01'), false)
  assert.equal(merged.daily['2026-08-30'].validAttempts, 3)
  assert.equal(merged.daily['2026-08-30'].completedLessonCount, 1)

  delete global.wx
  delete require.cache[modulePath]
})
