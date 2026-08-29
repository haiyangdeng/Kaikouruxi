const content = require('../../services/content')
const storage = require('../../services/storage')

Page({
  data: {
    lesson: null,
    progress: null,
    buttonText: '开始练习'
  },

  onLoad(options) {
    this.lessonId = options.id
  },

  onShow() {
    content.getLesson(this.lessonId).then((lesson) => {
      if (!lesson) {
        wx.showToast({ title: '课程不存在或已下线', icon: 'none' })
        return
      }
      const progress = storage.getProgress(lesson.id)
      this.setData({
        lesson,
        progress,
        buttonText: progress && !progress.completed ? '继续练习' : progress && progress.completed ? '再练一次' : '开始练习'
      })
    })
  },

  startLesson() {
    const lesson = this.data.lesson
    if (!lesson) return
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

