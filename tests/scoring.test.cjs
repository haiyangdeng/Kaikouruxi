const test = require('node:test')
const assert = require('node:assert/strict')
const { clamp, createMockEvaluation, createRuleEvaluation, normalizeWords, scoreLabel } = require('../miniprogram/utils/scoring')

test('clamp 将分数约束在 0 到 100', () => {
  assert.equal(clamp(-4, 0, 100), 0)
  assert.equal(clamp(104, 0, 100), 100)
  assert.equal(clamp(72.6, 0, 100), 73)
})

test('开发模拟评分可重复且明确标注为 mock', () => {
  const input = {
    sentenceId: 'coffee-order-01',
    target: 'Could I get a medium latte, please?',
    durationMs: 3200,
    attemptNumber: 1
  }
  const first = createMockEvaluation(input)
  const second = createMockEvaluation(input)
  assert.deepEqual(first, second)
  assert.equal(first.isMock, true)
  assert.equal(first.provider, 'development-mock')
  assert.ok(first.overall >= 0 && first.overall <= 100)
  assert.ok(first.words.length > 0)
})

test('结果等级覆盖四个 PRD 区间', () => {
  assert.equal(scoreLabel(92).key, 'natural')
  assert.equal(scoreLabel(80).key, 'clear')
  assert.equal(scoreLabel(64).key, 'spoken')
  assert.equal(scoreLabel(40).key, 'closer')
})

test('自托管规则评分对完整清晰的朗读给出可解释结果', () => {
  const words = ['could', 'i', 'get', 'a', 'medium', 'latte', 'please'].map((word, index) => ({
    word,
    confidence: 0.94,
    start: index * 0.38,
    end: index * 0.38 + 0.3
  }))
  const result = createRuleEvaluation({
    target: 'Could I get a medium latte, please?',
    transcript: 'could i get a medium latte please',
    words,
    durationMs: 2900,
    audioMetrics: { durationMs: 2900, speechRatio: 0.74, pauseCount: 0, clippingRatio: 0 }
  })

  assert.equal(result.provider, 'self-hosted-rules-v1')
  assert.equal(result.isMock, false)
  assert.equal(result.completeness, 100)
  assert.ok(result.accuracy >= 90)
  assert.ok(result.overall >= 85)
  assert.equal(result.words.filter((word) => word.needsAttention).length, 0)
  assert.match(result.methodNote, /本地规则评分/)
})

test('自托管规则评分能标记漏词和无关回答', () => {
  const missing = createRuleEvaluation({
    target: 'Could I get a medium latte, please?',
    transcript: 'could i get latte',
    words: ['could', 'i', 'get', 'latte'].map((word, index) => ({ word, confidence: 0.9, start: index * 0.4, end: index * 0.4 + 0.3 })),
    durationMs: 2200,
    audioMetrics: { durationMs: 2200, speechRatio: 0.62, pauseCount: 1, clippingRatio: 0 }
  })
  const unrelated = createRuleEvaluation({
    target: 'Could I get a medium latte, please?',
    transcript: 'the weather is nice today',
    words: ['the', 'weather', 'is', 'nice', 'today'].map((word, index) => ({ word, confidence: 0.9, start: index * 0.35, end: index * 0.35 + 0.25 })),
    durationMs: 2100,
    audioMetrics: { durationMs: 2100, speechRatio: 0.68, pauseCount: 0, clippingRatio: 0 }
  })

  assert.ok(missing.completeness < 75)
  assert.ok(missing.words.some((word) => word.needsAttention))
  assert.ok(unrelated.overall < 30)
  assert.equal(normalizeWords("I'd like one.").join(' '), 'id like one')
})
