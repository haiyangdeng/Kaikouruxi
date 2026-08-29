const content = require('../../services/content')
const storage = require('../../services/storage')

Page({
  data: {
    lesson: null,
    progress: null,
    buttonText: '开始练习',
    loading: true,
    loadError: ''
  },

  onLoad(options) {
    this.lessonId = options.id
  },

  onShow() {
    this.loadLesson()
  },

  loadLesson() {
    this.setData({ loading: true, loadError: '' })
    content.getLesson(this.lessonId).then((lesson) => {
      if (!lesson) {
        this.setData({ loading: false, loadError: '课程不存在或已下线。' })
        wx.showToast({ title: '课程不存在或已下线', icon: 'none' })
        return
      }
      const progress = storage.getProgress(lesson.id)
      this.setData({
        lesson,
        progress,
        loading: false,
        buttonText: lesson.locked ? '开通会员后学习' : progress && !progress.completed ? '继续练习' : progress && progress.completed ? '再练一次' : '开始练习'
      })
    }).catch(() => {
      this.setData({ loading: false, loadError: '课程暂时不可用，请检查网络后重试。' })
    })
  },

  startLesson() {
    const lesson = this.data.lesson
    if (!lesson) return
    if (lesson.locked) {
      wx.navigateTo({ url: '/pages/membership/membership' })
      return
    }
    if (this.data.progress && this.data.progress.completed) {
      storage.updateProgress(lesson.id, {
        stage: 'imitate',
        position: 0,
        attemptedSentenceIds: [],
        skippedSentenceIds: [],
        roleplayComplete: false,
        completed: false,
        startedAt: Date.now()
      })
    }
    wx.navigateTo({ url: `/pages/practice/practice?lessonId=${lesson.id}` })
  }
})
