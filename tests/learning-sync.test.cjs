const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

async function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kaikou-learning-sync-test-'))
  const [{ openDatabase }, { createUserAuthService }, { createLearningSyncService }] = await Promise.all([
    import('../server/db/database.mjs'),
    import('../server/auth/user-auth.mjs'),
    import('../server/learning/sync.mjs')
  ])
  const database = openDatabase({ filePath: path.join(directory, 'learning.sqlite') })
  const auth = createUserAuthService({
    database,
    environment: 'test',
    loginProvider: { exchange: async () => ({ externalId: 'learning-sync-openid' }) },
    lookupKey: 'learning-sync-lookup-key-that-is-long-enough-for-tests',
    encryptionKey: Buffer.alloc(32, 9).toString('base64')
  })
  const login = await auth.login({})
  return {
    database,
    directory,
    userId: login.user.id,
    service: createLearningSyncService({ database }),
    close() {
      database.close()
      fs.rmSync(directory, { recursive: true, force: true })
    }
  }
}

function payload(operationId) {
  const baseTime = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()
  const startedTime = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString()
  return {
    operationId,
    profile: {
      level: 'B1',
      levelChosen: true,
      autoPlay: false,
      playbackRate: 0.8,
      updatedAt: baseTime
    },
    progress: [{
      lessonId: 'coffee-natural-order',
      stage: 'recall',
      position: 2,
      attemptedSentenceIds: ['coffee-order-01'],
      skippedSentenceIds: [],
      roleplayComplete: false,
      completed: false,
      startedAt: startedTime,
      updatedAt: baseTime
    }],
    attempts: [{
      id: 'attempt_stable_001',
      lessonId: 'coffee-natural-order',
      sentenceId: 'coffee-order-01',
      stage: 'imitate',
      accuracy: 82,
      fluency: 76,
      completeness: 91,
      overall: 84,
      provider: 'legacy-local',
      valid: true,
      createdAt: baseTime
    }],
    favorites: [{
      sentenceId: 'coffee-order-01',
      active: true,
      updatedAt: baseTime
    }],
    daily: [{
      date: '2026-08-30',
      validAttempts: 1,
      completedLessons: 0,
      updatedAt: baseTime
    }]
  }
}

test('学习同步可重复重试且不会重复练习记录', async () => {
  const context = await fixture()
  try {
    const first = context.service.sync(context.userId, payload('sync_operation_001'))
    assert.equal(first.deduplicated, false)
    assert.equal(first.snapshot.attempts.length, 1)
    assert.equal(first.snapshot.profile.level, 'B1')

    const duplicateBatch = context.service.sync(context.userId, payload('sync_operation_001'))
    assert.equal(duplicateBatch.deduplicated, true)
    assert.equal(duplicateBatch.snapshot.attempts.length, 1)

    const duplicateRecord = context.service.sync(context.userId, payload('sync_operation_002'))
    assert.equal(duplicateRecord.deduplicated, false)
    assert.equal(duplicateRecord.snapshot.attempts.length, 1)
    assert.equal(context.database.connection.prepare('SELECT COUNT(*) AS count FROM attempts').get().count, 1)
  } finally {
    context.close()
  }
})

test('离线冲突保留完课状态、句子集合和较新的收藏状态', async () => {
  const context = await fixture()
  try {
    context.service.sync(context.userId, payload('sync_conflict_001'))
    const newer = payload('sync_conflict_002')
    newer.progress[0] = Object.assign({}, newer.progress[0], {
      stage: 'roleplay',
      position: 5,
      attemptedSentenceIds: ['coffee-order-02'],
      skippedSentenceIds: ['coffee-order-03'],
      completed: true,
      roleplayComplete: true,
      completedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    })
    newer.favorites[0] = Object.assign({}, newer.favorites[0], {
      active: false,
      updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    })
    context.service.sync(context.userId, newer)

    const older = payload('sync_conflict_003')
    older.progress[0].updatedAt = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString()
    older.favorites[0].active = true
    older.favorites[0].updatedAt = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString()
    const result = context.service.sync(context.userId, older)
    const progress = result.snapshot.progress[0]
    assert.equal(progress.completed, true)
    assert.equal(progress.roleplayComplete, true)
    assert.equal(progress.stage, 'roleplay')
    assert.deepEqual(new Set(progress.attemptedSentenceIds), new Set(['coffee-order-01', 'coffee-order-02']))
    assert.deepEqual(progress.skippedSentenceIds, ['coffee-order-03'])
    assert.equal(result.snapshot.favorites[0].active, false)
  } finally {
    context.close()
  }
})

test('服务端评测记录使用稳定 ID 防止重复计数', async () => {
  const context = await fixture()
  try {
    const value = {
      id: 'attempt_remote_001',
      lessonId: 'coffee-natural-order',
      sentenceId: 'coffee-order-01',
      stage: 'imitate',
      accuracy: 90,
      fluency: 85,
      completeness: 95,
      overall: 91,
      provider: 'self-hosted-rules-v1',
      valid: true,
      activityDate: '2026-08-30',
      createdAt: '2026-08-30T10:00:00.000Z'
    }
    context.service.recordEvaluationAttempt(context.userId, value)
    context.service.recordEvaluationAttempt(context.userId, value)
    assert.equal(context.database.connection.prepare('SELECT COUNT(*) AS count FROM attempts').get().count, 1)
    assert.equal(
      context.database.connection.prepare('SELECT valid_attempts FROM daily_activities').get().valid_attempts,
      1
    )
  } finally {
    context.close()
  }
})

test('同步拒绝越界分数和过大的批次', async () => {
  const context = await fixture()
  try {
    const invalidScore = payload('sync_invalid_score')
    invalidScore.attempts[0].overall = 101
    assert.throws(() => context.service.sync(context.userId, invalidScore), /分数无效/)

    const oversized = payload('sync_oversized')
    oversized.progress = Array.from({ length: 501 }, (_, index) => ({ lessonId: `lesson_${index}` }))
    assert.throws(() => context.service.sync(context.userId, oversized), /数量无效/)
  } finally {
    context.close()
  }
})
