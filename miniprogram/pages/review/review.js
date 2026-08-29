const content = require('../../services/content')
const storage = require('../../services/storage')

Page({
  data: {
    items: [],
    loading: true,
    loadError: ''
  },

  onShow() {
    this.loadItems()
  },

  loadItems() {
    this.setData({ loading: true, loadError: '' })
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
      this.setData({ items, loading: false })
    }).catch(() => {
      this.setData({ loading: false, loadError: '复习内容暂时不可用，请检查网络后重试。', items: [] })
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
