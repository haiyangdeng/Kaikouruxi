import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { createRuleEvaluation } = require('../../miniprogram/utils/scoring')

function serviceError(message, details) {
  return Object.assign(new Error(message), {
    statusCode: 503,
    type: 'self-hosted-evaluation',
    details
  })
}

export async function evaluateWithSelfHosted(options) {
  const workerUrl = process.env.KAIKOU_SPEECH_WORKER_URL || 'http://speech-worker:8081'
  let response
  try {
    response = await fetch(`${workerUrl}/transcribe`, {
      method: 'POST',
      headers: { 'content-type': 'audio/wav' },
      body: options.audio,
      signal: AbortSignal.timeout(12000)
    })
  } catch (error) {
    throw serviceError('本地语音识别服务暂时不可用', error.name)
  }

  let recognition
  try {
    recognition = await response.json()
  } catch (error) {
    throw serviceError('本地语音识别返回了无效结果', 'invalid-json')
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw Object.assign(new Error(recognition.message || '评分人数较多，请稍后重试'), {
        statusCode: 503,
        type: 'evaluation-busy'
      })
    }
    throw Object.assign(new Error(recognition.message || '本地语音识别失败'), {
      statusCode: response.status >= 500 ? 503 : 422,
      type: 'invalid-audio'
    })
  }

  return createRuleEvaluation({
    target: options.referenceText,
    durationMs: options.durationMs,
    transcript: recognition.transcript,
    words: recognition.words,
    audioMetrics: recognition.audioMetrics
  })
}
