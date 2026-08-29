const content = require('../../services/content')
const storage = require('../../services/storage')

Page({
  data: {
    lesson: null,
    stars: [],
    validAttempts: 0,
    bestScore: 0,
    takeaways: [],
    durationMinutes: 0,
    nextLessonId: ''
  },

  onLoad(options) {
    this.lessonId = options.lessonId
    content.getCatalog().then((catalog) => {
      const lessons = content.flattenLessons(catalog)
      const lesson = lessons.find((item) => item.id === this.lessonId)
      if (!lesson) return
      const progress = storage.getProgress(lesson.id) || {}
      const attempts = lesson.sentences.flatMap((sentence) => storage.attemptsFor(sentence.id))
      const bestScores = lesson.sentences.map((sentence) => storage.bestAttempt(sentence.id)).filter(Boolean)
      const bestScore = bestScores.length
        ? Math.round(bestScores.reduce((sum, item) => sum + item.overall, 0) / bestScores.length)
        : 0
      const allAttempted = lesson.sentences.every((sentence) => (progress.attemptedSentenceIds || []).includes(sentence.id))
      const starCount = (allAttempted ? 1 : 0) + (progress.roleplayComplete ? 1 : 0) + ((progress.skippedSentenceIds || []).length === 0 ? 1 : 0)
      const currentIndex = lessons.findIndex((item) => item.id === lesson.id)
      this.setData({
        lesson,
        stars: [1, 2, 3].map((number) => ({ number, filled: number <= starCount })),
        validAttempts: attempts.length,
        bestScore,
        takeaways: lesson.keyChunks.slice(0, 2),
        durationMinutes: Math.max(1, Math.round(((progress.completedAt || Date.now()) - (progress.startedAt || Date.now())) / 60000)),
        nextLessonId: lessons[currentIndex + 1] ? lessons[currentIndex + 1].id : ''
      })
    })
  },

  goHome() {
    wx.switchTab({ url: '/pages/home/home' })
  },

  goReview() {
    wx.switchTab({ url: '/pages/review/review' })
  },

  openNext() {
    if (!this.data.nextLessonId) {
      this.goHome()
      return
    }
    wx.redirectTo({ url: `/pages/lesson/lesson?id=${this.data.nextLessonId}` })
  }
})
