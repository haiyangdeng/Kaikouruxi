const content = require('../../services/content')
const storage = require('../../services/storage')

Page({
  data: {
    scenes: [],
    selectedSceneId: 'all',
    lessons: []
  },

  onShow() {
    content.getCatalog().then((catalog) => {
      this.catalog = catalog
      this.setData({ scenes: catalog.scenes })
      this.applyFilter()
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
        const state = current && current.completed ? '已完成' : current ? '进行中' : '未开始'
        return Object.assign({}, lesson, { state })
      })
    this.setData({ lessons })
  },

  openLesson(event) {
    wx.navigateTo({ url: `/pages/lesson/lesson?id=${event.currentTarget.dataset.id}` })
  }
})

