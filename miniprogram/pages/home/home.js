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
    continueLesson: null,
    loadError: ''
  },

  onShow() {
    this.loadPage()
  },

  loadPage() {
    const profile = storage.getProfile()
    const stats = storage.getStats()
    this.setData({ loading: true, loadError: '' })
    content.getCatalog().then((catalog) => {
      const lessons = content.flattenLessons(catalog)
      const accessibleLessons = lessons.filter((lesson) => !lesson.locked)
      const unfinished = accessibleLessons.find((lesson) => {
        const progress = storage.getProgress(lesson.id)
        return progress && !progress.completed
      })
      const recommended = accessibleLessons.find((lesson) => {
        const progress = storage.getProgress(lesson.id)
        return lesson.difficulty === profile.level && (!progress || !progress.completed)
      }) || accessibleLessons.find((lesson) => !storage.getProgress(lesson.id)) || accessibleLessons[0]

      this.setData({
        loading: false,
        levelSheetVisible: !profile.levelChosen,
        profile,
        stats,
        scenes: catalog.scenes.slice(0, 4),
        dailyLesson: recommended,
        continueLesson: unfinished || null
      })
    }).catch(() => {
      this.setData({ loading: false, profile, stats, loadError: '内容服务暂时不可用，请检查网络后重试。' })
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
