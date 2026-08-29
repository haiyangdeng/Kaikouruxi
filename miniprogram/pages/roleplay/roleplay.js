const audioService = require('../../services/audio')
const content = require('../../services/content')
const evaluator = require('../../services/evaluator')
const recorder = require('../../services/recorder')
const storage = require('../../services/storage')
const session = require('../../services/session')

Page({
  data: {
    lesson: null,
    sentence: null,
    turn: 0,
    progressPercent: 0,
    state: 'ready',
    recordingSeconds: '0.0',
    showTarget: false,
    result: null,
    errorMessage: '',
    isMockMode: false
  },

  onLoad(options) {
    this.active = true
    this.lessonId = options.lessonId
    this.audio = audioService.createAudioController()
    this.audio.context.onEnded(() => {
      if (this.active && this.data.state === 'partner') this.setData({ state: 'ready' })
    })
    content.getLesson(this.lessonId).then((lesson) => {
      if (!lesson) return
      this.lesson = lesson
      this.turn = 0
      this.showTurn(true)
    }).catch(() => {
      wx.showModal({
        title: '课程暂时不可用',
        content: '请检查网络后返回重试。',
        showCancel: false,
        success: () => wx.navigateBack()
      })
    })
  },

  onUnload() {
    this.active = false
    this.clearTimer()
    if (recorder.isRecording()) recorder.stop()
    if (this.audio) this.audio.destroy()
  },

  showTurn(autoPlay) {
    const sentence = this.lesson.sentences[this.turn]
    this.setData({
      lesson: this.lesson,
      sentence,
      turn: this.turn,
      progressPercent: Math.round(((this.turn + 1) / this.lesson.sentences.length) * 100),
      state: 'ready',
      showTarget: false,
      result: null,
      errorMessage: '',
      recordingSeconds: '0.0',
      isMockMode: evaluator.isMock()
    })
    const profile = storage.getProfile()
    if (autoPlay && profile.autoPlay) setTimeout(() => this.playPartner(), 350)
  },

  playPartner() {
    this.setData({ state: 'partner' })
    this.audio.play(this.data.sentence.partnerAudio, 1)
  },

  revealTarget() {
    this.setData({ showTarget: true })
  },

  handleRecordButton() {
    if (this.data.state === 'recording') {
      recorder.stop()
      return
    }
    recorder.ensurePermission().then(() => {
      session.recordConsent('recording_privacy', 'accepted').catch(() => {})
      this.audio.stop()
      this.startedAt = Date.now()
      this.setData({ state: 'recording', result: null, errorMessage: '', recordingSeconds: '0.0' })
      this.timer = setInterval(() => {
        if (this.active) this.setData({ recordingSeconds: ((Date.now() - this.startedAt) / 1000).toFixed(1) })
      }, 200)
      recorder.start({
        onStop: (result) => this.evaluateRecording(result),
        onError: () => this.recordingFailed('录音没有成功，请再试一次。'),
        onInterruption: () => this.recordingFailed('录音被系统中断了，请重新录制。')
      })
    }).catch(() => {})
  },

  evaluateRecording(recording) {
    this.clearTimer()
    if (!this.active) return
    if (recording.durationMs < 800) {
      this.setData({ state: 'ready', errorMessage: '录音太短了，请把这一轮说完整。' })
      return
    }
    const sentence = this.data.sentence
    const attemptId = storage.createRecordId('attempt')
    this.setData({ state: 'evaluating', recordingSeconds: (recording.durationMs / 1000).toFixed(1) })
    evaluator.evaluate({
      filePath: recording.tempFilePath,
      lessonId: this.lesson.id,
      sentenceId: sentence.id,
      target: sentence.target,
      durationMs: recording.durationMs,
      attemptNumber: storage.attemptsFor(sentence.id).length + 1,
      attemptId,
      stage: 'roleplay',
      activityDate: storage.localDateKey()
    }).then((result) => {
      if (!this.active) return
      storage.recordAttempt({
        id: attemptId,
        lessonId: this.lesson.id,
        sentenceId: sentence.id,
        stage: 'roleplay',
        overall: result.overall,
        accuracy: result.accuracy,
        fluency: result.fluency,
        completeness: result.completeness,
        provider: result.provider
      })
      this.setData({ state: 'scored', result })
    }).catch(() => {
      if (this.active) this.setData({ state: 'ready', errorMessage: '这次评分没有回来，不算你的成绩，可以重试或继续。' })
    })
  },

  recordingFailed(message) {
    this.clearTimer()
    if (this.active) this.setData({ state: 'ready', errorMessage: message })
  },

  clearTimer() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  },

  retry() {
    this.setData({ state: 'ready', result: null, errorMessage: '' })
  },

  skip() {
    storage.skipSentence(this.lesson.id, this.data.sentence.id)
    this.advance()
  },

  nextTurn() {
    this.advance()
  },

  advance() {
    if (this.turn + 1 < this.lesson.sentences.length) {
      this.turn += 1
      storage.updateProgress(this.lesson.id, { stage: 'roleplay', position: this.turn })
      this.showTurn(true)
      return
    }
    storage.completeLesson(this.lesson.id, true)
    wx.redirectTo({ url: `/pages/result/result?lessonId=${this.lesson.id}` })
  }
})
