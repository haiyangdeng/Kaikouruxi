function flattenLessons(catalog) {
  if (!catalog || !Array.isArray(catalog.scenes)) return []
  return catalog.scenes.reduce((lessons, scene) => {
    const sceneLessons = (scene.lessons || []).map((lesson) => Object.assign({}, lesson, {
      sceneTitle: scene.title,
      sceneEmoji: scene.emoji
    }))
    return lessons.concat(sceneLessons)
  }, [])
}

function findLesson(catalog, lessonId) {
  return flattenLessons(catalog).find((lesson) => lesson.id === lessonId) || null
}

function findSentence(catalog, sentenceId) {
  const lessons = flattenLessons(catalog)
  for (let index = 0; index < lessons.length; index += 1) {
    const sentence = (lessons[index].sentences || []).find((item) => item.id === sentenceId)
    if (sentence) return { sentence, lesson: lessons[index] }
  }
  return null
}

function publishedCatalog(catalog) {
  const next = JSON.parse(JSON.stringify(catalog))
  next.scenes = next.scenes
    .filter((scene) => scene.status === 'published')
    .map((scene) => Object.assign({}, scene, {
      lessons: (scene.lessons || []).filter((lesson) => lesson.status === 'published').map((lesson) => Object.assign({
        accessTier: 'free',
        requiredEntitlement: 'premium',
        locked: false,
        sentenceCount: (lesson.sentences || []).length
      }, lesson))
    }))
    .filter((scene) => scene.lessons.length > 0)
  return next
}

module.exports = {
  findLesson,
  findSentence,
  flattenLessons,
  publishedCatalog
}
