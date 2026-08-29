const content = require('../../services/content')
const storage = require('../../services/storage')

Page({
  data: {
    loading: true,
    levelSheetVisible: false,
    profile: null,
    stats: null,
    scenes: [],
    dailyLesson: null,
    continueLesson: null
  },

  onShow() {
    this.loadPage()
  },

  loadPage() {
    const profile = storage.getProfile()
    const stats = storage.getStats()
    content.getCatalog().then((catalog) => {
      const lessons = content.flattenLessons(catalog)
      const unfinished = lessons.find((lesson) => {
        const progress = storage.getProgress(lesson.id)
        return progress && !progress.completed
      })
      const recommended = lessons.find((lesson) => {
        const progress = storage.getProgress(lesson.id)
        return lesson.difficulty === profile.level && (!progress || !progress.completed)
      }) || lessons.find((lesson) => !storage.getProgress(lesson.id)) || lessons[0]

      this.setData({
        loading: false,
        levelSheetVisible: !profile.levelChosen,
        profile,
        stats,
        scenes: catalog.scenes.slice(0, 4),
        dailyLesson: recommended,
        continueLesson: unfinished || null
      })
    })
  },

  chooseLevel(event) {
    const profile = storage.saveProfile({ level: event.currentTarget.dataset.level, levelChosen: true })
    this.setData({ profile, levelSheetVisible: false })
    this.loadPage()
  },

  skipLevel() {
    const profile = storage.saveProfile({ level: 'A2', levelChosen: true })
    this.setData({ profile, levelSheetVisible: false })
    this.loadPage()
  },

  noop() {},

  openLesson(event) {
    const id = event.currentTarget.dataset.id
    if (id) wx.navigateTo({ url: `/pages/lesson/lesson?id=${id}` })
  },

  openCourses() {
    wx.switchTab({ url: '/pages/courses/courses' })
  }
})
