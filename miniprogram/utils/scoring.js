function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, Math.round(value)))
}

function hashText(text) {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash >>> 0)
}

function scoreLabel(score) {
  if (score >= 90) return { key: 'natural', title: '很自然', hint: '这句已经很清楚，试试脱稿再说一次。' }
  if (score >= 75) return { key: 'clear', title: '表达清楚', hint: '整体很好，再让语速连贯一点会更自然。' }
  if (score >= 60) return { key: 'spoken', title: '已经说出来了', hint: '听一次慢速音频，再跟着节奏试试。' }
  return { key: 'closer', title: '再靠近一点', hint: '先把整句话说完整，不用急着追求速度。' }
}

function normalizeWords(text) {
  const matches = String(text || '')
    .toLowerCase()
    .replace(/[’]/g, "'")
    .match(/[a-z0-9]+(?:'[a-z0-9]+)*/g)
  return (matches || []).map((word) => word.replace(/'/g, ''))
}

function editDistance(left, right) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex]
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1)
      )
    }
    previous.splice(0, previous.length, ...current)
  }
  return previous[right.length]
}

function wordSimilarity(left, right) {
  if (left === right) return 1
  if (!left || !right || Math.max(left.length, right.length) < 4) return 0
  const similarity = 1 - editDistance(left, right) / Math.max(left.length, right.length)
  return similarity >= 0.68 ? similarity : 0
}

function alignWords(targetWords, recognizedWords) {
  const rows = targetWords.length + 1
  const columns = recognizedWords.length + 1
  const costs = Array.from({ length: rows }, () => Array(columns).fill(0))
  const moves = Array.from({ length: rows }, () => Array(columns).fill(''))

  for (let index = 1; index < rows; index += 1) {
    costs[index][0] = index
    moves[index][0] = 'delete'
  }
  for (let index = 1; index < columns; index += 1) {
    costs[0][index] = index
    moves[0][index] = 'insert'
  }

  for (let row = 1; row < rows; row += 1) {
    for (let column = 1; column < columns; column += 1) {
      const similarity = wordSimilarity(targetWords[row - 1], recognizedWords[column - 1].normalized)
      const candidates = [
        { move: 'match', cost: costs[row - 1][column - 1] + (1 - similarity) },
        { move: 'delete', cost: costs[row - 1][column] + 1 },
        { move: 'insert', cost: costs[row][column - 1] + 1 }
      ].sort((left, right) => left.cost - right.cost)
      costs[row][column] = candidates[0].cost
      moves[row][column] = candidates[0].move
    }
  }

  const aligned = Array.from({ length: targetWords.length }, (_, index) => ({
    target: targetWords[index],
    recognized: null,
    similarity: 0,
    confidence: 0
  }))
  let row = targetWords.length
  let column = recognizedWords.length
  let extraWords = 0
  while (row > 0 || column > 0) {
    const move = moves[row][column]
    if (move === 'match') {
      const recognized = recognizedWords[column - 1]
      aligned[row - 1] = {
        target: targetWords[row - 1],
        recognized: recognized.word,
        similarity: wordSimilarity(targetWords[row - 1], recognized.normalized),
        confidence: recognized.confidence
      }
      row -= 1
      column -= 1
    } else if (move === 'delete') {
      row -= 1
    } else {
      extraWords += 1
      column -= 1
    }
  }
  return { aligned, extraWords }
}

function fluencyScore(options, targetWordCount, recognizedWords) {
  if (!recognizedWords.length) return 0
  const metrics = options.audioMetrics || {}
  const first = recognizedWords.find((word) => Number.isFinite(word.start))
  const last = [...recognizedWords].reverse().find((word) => Number.isFinite(word.end))
  const spokenSeconds = first && last
    ? Math.max(0.35, last.end - first.start)
    : Math.max(0.35, (Number(options.durationMs) || Number(metrics.durationMs) || 1000) / 1000)
  const wordsPerMinute = recognizedWords.length / spokenSeconds * 60
  const pace = clamp(100 - Math.abs(wordsPerMinute - 145) * 0.62, 20, 100)
  const speechRatio = Number.isFinite(metrics.speechRatio) ? metrics.speechRatio : Math.min(1, spokenSeconds / Math.max(spokenSeconds, (Number(options.durationMs) || 0) / 1000))
  const pauseCount = Math.max(0, Number(metrics.pauseCount) || 0)
  const continuity = clamp(100 - pauseCount * 12 - Math.max(0, 0.42 - speechRatio) * 120, 10, 100)
  const lengthGuard = Math.min(1, recognizedWords.length / Math.max(1, targetWordCount * 0.45))
  return clamp((pace * 0.55 + continuity * 0.45) * lengthGuard, 0, 100)
}

function ruleHint(scores, transcript) {
  if (!transcript) return '没有识别到清晰的英文，请靠近麦克风，把整句话说出来。'
  if (scores.completeness < 65) return '先把整句话说完整；橙色单词是没有稳定识别到的部分。'
  if (scores.accuracy < 70) return '对照“识别到”检查发音，重点重读橙色单词。'
  if (scores.fluency < 70) return '词句已经比较清楚，下一次减少长停顿，让节奏更连贯。'
  return scoreLabel(scores.overall).hint
}

function createRuleEvaluation(options) {
  const targetDisplayWords = String(options.target || '').match(/[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*/g) || []
  const targetWords = targetDisplayWords.map((word) => normalizeWords(word)[0]).filter(Boolean)
  const transcript = String(options.transcript || '').trim()
  const recognizedWords = (options.words && options.words.length ? options.words : normalizeWords(transcript).map((word) => ({ word, confidence: 0.72 })))
    .map((item) => ({
      word: String(item.word || ''),
      normalized: normalizeWords(item.word)[0] || '',
      confidence: Math.max(0, Math.min(1, Number(item.confidence ?? item.conf ?? 0.72))),
      start: Number.isFinite(Number(item.start)) ? Number(item.start) : undefined,
      end: Number.isFinite(Number(item.end)) ? Number(item.end) : undefined
    }))
    .filter((item) => item.normalized)
  const { aligned, extraWords } = alignWords(targetWords, recognizedWords)
  const matched = aligned.filter((item) => item.similarity >= 0.68)
  const completeness = clamp(aligned.reduce((total, item) => total + item.similarity, 0) / Math.max(1, targetWords.length) * 100, 0, 100)
  const confidenceAverage = matched.length
    ? matched.reduce((total, item) => total + item.confidence * item.similarity, 0) / matched.length * 100
    : 0
  const metrics = options.audioMetrics || {}
  const clippingPenalty = Math.min(18, Math.max(0, Number(metrics.clippingRatio) || 0) * 240)
  const extraPenalty = Math.min(20, extraWords / Math.max(1, targetWords.length) * 35)
  const accuracy = clamp(confidenceAverage - extraPenalty - clippingPenalty, 0, 100)
  const fluency = fluencyScore(options, targetWords.length, recognizedWords)
  let overall = clamp(accuracy * 0.45 + completeness * 0.35 + fluency * 0.2, 0, 100)
  if ((Number(metrics.speechRatio) || 0) < 0.08 || !transcript) overall = Math.min(overall, 20)
  const scores = { overall, accuracy, completeness, fluency }
  const label = scoreLabel(overall)

  return {
    overall,
    accuracy,
    fluency,
    completeness,
    label: Object.assign({}, label, { hint: ruleHint(scores, transcript) }),
    transcript,
    words: aligned.map((item, index) => ({
      word: targetDisplayWords[index] || item.target,
      recognizedWord: item.recognized || '',
      needsAttention: item.similarity < 0.85 || item.confidence < 0.68,
      reason: !item.recognized ? '未识别到' : item.similarity < 0.68 ? `识别为 ${item.recognized}` : item.confidence < 0.68 ? '发音不够清晰' : ''
    })),
    diagnostics: {
      wordsPerMinute: recognizedWords.length && metrics.durationMs ? Math.round(recognizedWords.length / (metrics.durationMs / 60000)) : 0,
      speechRatio: Number(metrics.speechRatio) || 0,
      pauseCount: Number(metrics.pauseCount) || 0
    },
    methodNote: '本地规则评分：依据识别文本、完整度、语速和停顿，不等同于专业音素测评。',
    provider: 'self-hosted-rules-v1',
    isMock: false
  }
}

function buildWordFeedback(target, seed) {
  const words = target.replace(/[,.?!]/g, '').split(/\s+/).filter(Boolean)
  return words.map((word, index) => ({
    word,
    needsAttention: words.length > 4 && index === seed % words.length
  }))
}

function createMockEvaluation(options) {
  const sentenceId = options.sentenceId || 'sentence'
  const target = options.target || ''
  const durationMs = Math.max(0, Number(options.durationMs) || 0)
  const attemptNumber = Math.max(1, Number(options.attemptNumber) || 1)
  const seed = hashText(`${sentenceId}:${attemptNumber}`)
  const expectedMs = Math.max(1500, target.split(/\s+/).length * 430)
  const durationRatio = Math.min(1, durationMs / expectedMs)
  const completeness = clamp(55 + durationRatio * 38 + (seed % 6), 0, 98)
  const accuracy = clamp(70 + (seed % 17) + Math.min(6, attemptNumber * 2), 0, 96)
  const fluencyPenalty = Math.abs(durationMs - expectedMs) / expectedMs * 18
  const fluency = clamp(86 - fluencyPenalty + (seed % 7), 0, 96)
  const overall = clamp(accuracy * 0.5 + fluency * 0.25 + completeness * 0.25, 0, 100)

  return {
    overall,
    accuracy,
    fluency,
    completeness,
    label: scoreLabel(overall),
    words: buildWordFeedback(target, seed),
    provider: 'development-mock',
    isMock: true
  }
}

module.exports = {
  alignWords,
  clamp,
  createMockEvaluation,
  createRuleEvaluation,
  normalizeWords,
  scoreLabel
}
