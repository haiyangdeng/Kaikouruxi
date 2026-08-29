const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

test('自托管适配器调用内部识别服务并应用本地规则', async () => {
  const worker = http.createServer((request, response) => {
    request.resume()
    request.on('end', () => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        transcript: 'thanks that works for me',
        words: ['thanks', 'that', 'works', 'for', 'me'].map((word, index) => ({
          word,
          confidence: 0.92,
          start: index * 0.35,
          end: index * 0.35 + 0.27
        })),
        audioMetrics: { durationMs: 2100, speechRatio: 0.7, pauseCount: 0, clippingRatio: 0 }
      }))
    })
  })
  await new Promise((resolve) => worker.listen(0, '127.0.0.1', resolve))
  const previous = process.env.KAIKOU_SPEECH_WORKER_URL
  process.env.KAIKOU_SPEECH_WORKER_URL = `http://127.0.0.1:${worker.address().port}`

  try {
    const { evaluateWithSelfHosted } = await import('../server/lib/self-hosted-evaluation.mjs')
    const result = await evaluateWithSelfHosted({
      audio: Buffer.from('wav fixture'),
      durationMs: 2100,
      referenceText: 'Thanks, that works for me.'
    })
    assert.equal(result.provider, 'self-hosted-rules-v1')
    assert.equal(result.transcript, 'thanks that works for me')
    assert.ok(result.overall >= 80)
  } finally {
    if (previous === undefined) delete process.env.KAIKOU_SPEECH_WORKER_URL
    else process.env.KAIKOU_SPEECH_WORKER_URL = previous
    await new Promise((resolve) => worker.close(resolve))
  }
})
