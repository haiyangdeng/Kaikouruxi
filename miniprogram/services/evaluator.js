const config = require('../config')
const scoring = require('../utils/scoring')
const session = require('./session')

function mockEvaluate(options) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(scoring.createMockEvaluation(options)), 650)
  })
}

function remoteEvaluate(options) {
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${config.apiBaseUrl}/api/evaluations`,
      filePath: options.filePath,
      name: 'audio',
      timeout: 15000,
      header: session.authorizationHeader(),
      formData: {
        lessonId: options.lessonId,
        sentenceId: options.sentenceId,
        referenceText: options.target,
        durationMs: String(options.durationMs),
        attemptId: options.attemptId,
        stage: options.stage,
        activityDate: options.activityDate
      },
      success(response) {
        try {
          const data = typeof response.data === 'string' ? JSON.parse(response.data) : response.data
          if (response.statusCode >= 200 && response.statusCode < 300 && data.overall !== undefined) resolve(data)
          else reject(Object.assign(new Error(data.message || '评测服务返回异常'), { type: data.type || 'service' }))
        } catch (error) {
          reject(Object.assign(error, { type: 'invalid-response' }))
        }
      },
      fail(error) {
        reject(Object.assign(error, { type: 'network' }))
      }
    })
  })
}

function evaluate(options) {
  if (config.evaluationMode === 'mock') return mockEvaluate(options)
  return remoteEvaluate(options)
}

module.exports = {
  evaluate,
  isMock: () => config.evaluationMode === 'mock'
}
