const content = require('../../services/content')
const storage = require('../../services/storage')

Page({
  data: {
    scenes: [],
    selectedSceneId: 'all',
    lessons: [],
    loading: true,
    loadError: ''
  },

  onShow() {
    this.loadCatalog()
  },

  loadCatalog() {
    this.setData({ loading: true, loadError: '' })
    content.getCatalog().then((catalog) => {
      this.catalog = catalog
      this.setData({ scenes: catalog.scenes, loading: false })
      this.applyFilter()
    }).catch(() => {
      this.catalog = null
      this.setData({ loading: false, loadError: '课程列表暂时不可用，请检查网络后重试。', lessons: [] })
    })
  },

  selectScene(event) {
    this.setData({ selectedSceneId: event.currentTarget.dataset.id })
    this.applyFilter()
  },

  applyFilter() {
    if (!this.catalog) return
    const progress = storage.getLearning().progress
    const lessons = content.flattenLessons(this.catalog)
      .filter((lesson) => this.data.selectedSceneId === 'all' || lesson.sceneId === this.data.selectedSceneId)
      .map((lesson) => {
        const current = progress[lesson.id]
        const state = lesson.locked ? '会员' : current && current.completed ? '已完成' : current ? '进行中' : '未开始'
        return Object.assign({}, lesson, { state })
      })
    this.setData({ lessons })
  },

  openLesson(event) {
    const lesson = this.data.lessons.find((item) => item.id === event.currentTarget.dataset.id)
    if (lesson && lesson.locked) {
      wx.navigateTo({ url: '/pages/membership/membership' })
      return
    }
    wx.navigateTo({ url: `/pages/lesson/lesson?id=${event.currentTarget.dataset.id}` })
  }
})
