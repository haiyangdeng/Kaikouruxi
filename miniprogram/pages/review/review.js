const content = require('../../services/content')
const storage = require('../../services/storage')

Page({
  data: {
    items: []
  },

  onShow() {
    content.getCatalog().then((catalog) => {
      const items = storage.getReviewSentenceIds().map((sentenceId) => {
        const found = content.findSentence(catalog, sentenceId)
        if (!found) return null
        const best = storage.bestAttempt(sentenceId)
        return {
          sentence: found.sentence,
          lesson: found.lesson,
          bestScore: best ? best.overall : null,
          favorite: storage.isFavorite(sentenceId)
        }
      }).filter(Boolean).slice(0, 10)
      this.setData({ items })
    })
  },

  practice(event) {
    const lessonId = event.currentTarget.dataset.lesson
    const sentenceId = event.currentTarget.dataset.sentence
    wx.navigateTo({ url: `/pages/practice/practice?lessonId=${lessonId}&sentenceId=${sentenceId}&mode=review` })
  },

  openCourses() {
    wx.switchTab({ url: '/pages/courses/courses' })
  }
})

