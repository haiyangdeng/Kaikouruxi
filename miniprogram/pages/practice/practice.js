const audioService = require('../../services/audio')
const config = require('../../config')
const content = require('../../services/content')
const evaluator = require('../../services/evaluator')
const recorder = require('../../services/recorder')
const session = require('../../services/session')
const storage = require('../../services/storage')

Page({
  data: {
    lesson: null,
    sentence: null,
    stage: 'imitate',
    stageTitle: '模仿跟读',
    position: 0,
    stageCount: 0,
    progressPercent: 0,
    showTarget: true,
    isFavorite: false,
    recordingState: 'idle',
    recordingSeconds: '0.0',
    tempFilePath: '',
    durationMs: 0,
    result: null,
    errorMessage: '',
    isMockMode: false,
    isReviewMode: false
  },

  onLoad(options) {
    this.active = true
    this.lessonId = options.lessonId
    this.reviewSentenceId = options.sentenceId || ''
    this.isReviewMode = options.mode === 'review'
    this.audio = audioService.createAudioController()
    this.audio.context.onError((error) => {
      console.error('示范音频播放失败', error)
      if (config.isDevelopment) {
        wx.showModal({
          title: '示范音频无法播放',
          content: `${error.errMsg || '未知错误'}（${error.errCode || '无错误码'}）`,
          showCancel: false
        })
        return
      }
      wx.showToast({ title: '示范音频暂时无法播放', icon: 'none' })
    })

    content.getLesson(this.lessonId).then((lesson) => {
      if (!lesson) {
        wx.showToast({ title: '课程不存在或已下线', icon: 'none' })
        return
      }
      this.lesson = lesson
      this.configurePlan(lesson)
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
    this.clearRecordingTimer()
    if (recorder.isRecording()) recorder.stop()
    if (this.audio) this.audio.destroy()
  },

  configurePlan(lesson) {
    if (this.isReviewMode) {
      const reviewIndex = Math.max(0, lesson.sentences.findIndex((item) => item.id === this.reviewSentenceId))
      this.stage = 'review'
      this.position = 0
      this.stageIndexes = [reviewIndex]
    } else {
      const progress = storage.getProgress(lesson.id)
      this.stage = progress && progress.stage === 'recall' ? 'recall' : 'imitate'
      this.position = progress && progress.stage === this.stage ? progress.position || 0 : 0
      this.stageIndexes = this.getStageIndexes(this.stage)
      if (this.position >= this.stageIndexes.length) this.position = 0
      storage.updateProgress(lesson.id, { stage: this.stage, position: this.position })
    }
    this.showCurrent()
  },

  getStageIndexes(stage) {
    if (stage === 'recall') {
      return this.lesson.sentences.map((item, index) => index).filter((index) => index % 2 === 0).slice(0, 3)
    }
    return this.lesson.sentences.map((item, index) => index)
  },

  showCurrent() {
    const sentenceIndex = this.stageIndexes[this.position]
    const sentence = this.lesson.sentences[sentenceIndex]
    const stageTitle = this.stage === 'imitate' ? '模仿跟读' : this.stage === 'recall' ? '提示复述' : '复习一句'
    const progressPercent = Math.round(((this.position + 1) / this.stageIndexes.length) * 100)
    this.setData({
      lesson: this.lesson,
      sentence,
      stage: this.stage,
      stageTitle,
      position: this.position,
      stageCount: this.stageIndexes.length,
      progressPercent,
      showTarget: this.stage !== 'recall',
      isFavorite: storage.isFavorite(sentence.id),
      recordingState: 'idle',
      recordingSeconds: '0.0',
      tempFilePath: '',
      durationMs: 0,
      result: null,
      errorMessage: '',
      isMockMode: evaluator.isMock(),
      isReviewMode: this.isReviewMode
    })
  },

  playNormal() {
    this.audio.play(this.data.sentence.audioNormal, 1)
  },

  playSlow() {
    this.audio.play(this.data.sentence.audioSlow, 0.8)
  },

  revealTarget() {
    this.setData({ showTarget: true })
  },

  toggleFavorite() {
    const isFavorite = storage.toggleFavorite(this.data.sentence.id)
    this.setData({ isFavorite })
    wx.showToast({ title: isFavorite ? '已加入复习' : '已取消收藏', icon: 'none' })
  },

  handleRecordButton() {
    if (this.data.recordingState === 'recording') {
      recorder.stop()
      return
    }
    this.beginRecording()
  },

  beginRecording() {
    this.audio.stop()
    recorder.ensurePermission().then(() => {
      if (!this.active) return
      session.recordConsent('recording_privacy', 'accepted').catch(() => {})
      this.recordingStartedAt = Date.now()
      this.setData({
        recordingState: 'recording',
        recordingSeconds: '0.0',
        tempFilePath: '',
        result: null,
        errorMessage: ''
      })
      this.recordingTimer = setInterval(() => {
        const elapsed = (Date.now() - this.recordingStartedAt) / 1000
        if (this.active) this.setData({ recordingSeconds: elapsed.toFixed(1) })
      }, 200)
      recorder.start({
        onStop: (result) => this.handleRecordingStopped(result),
        onError: () => this.handleRecordingError('录音没有成功，请再试一次。'),
        onInterruption: () => this.handleRecordingError('录音被系统中断了，请重新录制。')
      })
    }).catch(() => {})
  },

  handleRecordingStopped(result) {
    this.clearRecordingTimer()
    if (!this.active) return
    if (result.durationMs < 800) {
      this.setData({ recordingState: 'idle', errorMessage: '录音太短了，请把整句话说出来。' })
      return
    }
    this.setData({
      recordingState: 'ready',
      tempFilePath: result.tempFilePath,
      durationMs: result.durationMs,
      recordingSeconds: (result.durationMs / 1000).toFixed(1)
    })
    this.evaluationAttemptId = storage.createRecordId('attempt')
  },

  handleRecordingError(message) {
    this.clearRecordingTimer()
    if (this.active) this.setData({ recordingState: 'idle', errorMessage: message })
  },

  clearRecordingTimer() {
    if (this.recordingTimer) clearInterval(this.recordingTimer)
    this.recordingTimer = null
  },

  playRecording() {
    if (this.data.tempFilePath) this.audio.play(this.data.tempFilePath, 1)
  },

  submitEvaluation() {
    if (!this.data.tempFilePath || this.data.recordingState === 'evaluating') return
    const sentence = this.data.sentence
    const attemptId = this.evaluationAttemptId || storage.createRecordId('attempt')
    this.evaluationAttemptId = attemptId
    const attemptNumber = storage.attemptsFor(sentence.id).length + 1
    this.setData({ recordingState: 'evaluating', errorMessage: '' })
    evaluator.evaluate({
      filePath: this.data.tempFilePath,
      lessonId: this.lesson.id,
      sentenceId: sentence.id,
      target: sentence.target,
      durationMs: this.data.durationMs,
      attemptNumber,
      attemptId,
      stage: this.stage,
      activityDate: storage.localDateKey()
    }).then((result) => {
      if (!this.active) return
      storage.recordAttempt({
        id: attemptId,
        lessonId: this.lesson.id,
        sentenceId: sentence.id,
        stage: this.stage,
        overall: result.overall,
        accuracy: result.accuracy,
        fluency: result.fluency,
        completeness: result.completeness,
        provider: result.provider
      })
      this.setData({ result, recordingState: 'scored' })
    }).catch((error) => {
      if (!this.active) return
      const message = error.type === 'network'
        ? '网络开小差了，录音还在本机，可以重新提交。'
        : error.type === 'invalid-audio'
          ? '录音没有被正确识别，请重新录制后再试。'
          : '这次评分没有回来，不算你的成绩。'
      this.setData({ recordingState: 'ready', errorMessage: message })
    })
  },

  retry() {
    this.evaluationAttemptId = ''
    this.setData({ recordingState: 'idle', tempFilePath: '', result: null, errorMessage: '' })
  },

  nextSentence() {
    if (this.isReviewMode) {
      wx.navigateBack()
      return
    }
    this.advance()
  },

  skipSentence() {
    storage.skipSentence(this.lesson.id, this.data.sentence.id)
    if (this.isReviewMode) wx.navigateBack()
    else this.advance()
  },

  advance() {
    if (this.position + 1 < this.stageIndexes.length) {
      this.position += 1
      storage.updateProgress(this.lesson.id, { stage: this.stage, position: this.position })
      this.showCurrent()
      return
    }
    if (this.stage === 'imitate') {
      this.stage = 'recall'
      this.position = 0
      this.stageIndexes = this.getStageIndexes('recall')
      storage.updateProgress(this.lesson.id, { stage: 'recall', position: 0 })
      wx.showToast({ title: '第一幕完成，试试脱离英文提示', icon: 'none', duration: 1800 })
      this.showCurrent()
      return
    }
    storage.updateProgress(this.lesson.id, { stage: 'roleplay', position: 0 })
    wx.redirectTo({ url: `/pages/roleplay/roleplay?lessonId=${this.lesson.id}` })
  }
})
