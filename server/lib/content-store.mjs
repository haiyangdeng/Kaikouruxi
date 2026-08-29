import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { enrichCatalog } from '../../scripts/content-utils.mjs'

function deepClone(value) {
  return structuredClone(value)
}

function findLesson(catalog, lessonId) {
  for (const scene of catalog.scenes) {
    const index = scene.lessons.findIndex((lesson) => lesson.id === lessonId)
    if (index >= 0) return { scene, lesson: scene.lessons[index], index }
  }
  return null
}

function validateLesson(lesson) {
  const errors = []
  for (const field of ['id', 'sceneId', 'title', 'story', 'role', 'goal', 'difficulty']) {
    if (!lesson[field] || !String(lesson[field]).trim()) errors.push(`${field} 不能为空`)
  }
  if (!Array.isArray(lesson.keyChunks) || lesson.keyChunks.length < 2) errors.push('至少需要 2 个核心表达')
  if (!['free', 'premium'].includes(lesson.accessTier || 'free')) errors.push('课程访问级别必须是 free 或 premium')
  if ((lesson.accessTier || 'free') === 'premium' && !/^[a-z][a-z0-9_-]{2,63}$/.test(lesson.requiredEntitlement || '')) {
    errors.push('会员课程必须配置有效的权益代码')
  }
  if (!Array.isArray(lesson.sentences) || lesson.sentences.length < 5 || lesson.sentences.length > 7) {
    errors.push('课程必须包含 5～7 个目标句')
  }
  const sentenceIds = new Set()
  for (const sentence of lesson.sentences || []) {
    for (const field of ['id', 'partnerLine', 'target', 'translation', 'keyChunk', 'usageNote']) {
      if (!sentence[field] || !String(sentence[field]).trim()) errors.push(`句子 ${sentence.id || 'unknown'} 的 ${field} 不能为空`)
    }
    if (sentenceIds.has(sentence.id)) errors.push(`句子 ID 重复：${sentence.id}`)
    sentenceIds.add(sentence.id)
    if (String(sentence.target || '').trim().split(/\s+/).length > 30) errors.push(`句子 ${sentence.id} 超过 30 个单词`)
    if (!sentence.audioNormal) errors.push(`句子 ${sentence.id} 缺少标准音频`)
    if (!sentence.partnerAudio) errors.push(`句子 ${sentence.id} 缺少对话音频`)
    if ((lesson.accessTier || 'free') === 'premium') {
      for (const field of ['audioNormal', 'audioSlow', 'partnerAudio']) {
        if (!String(sentence[field] || '').startsWith('/assets/audio/')) {
          errors.push(`会员课程句子 ${sentence.id} 的 ${field} 必须使用受保护的 /assets/audio/ 路径`)
        }
      }
    }
  }
  return errors
}

export class ContentStore {
  constructor(options) {
    this.database = options.database
    this.legacyFilePath = options.legacyFilePath
    this.seedCatalog = options.seedCatalog
    this.store = this.load()
  }

  load() {
    const existing = this.database.readDocument('content-store')
    if (existing) return existing.payload

    if (this.legacyFilePath && fs.existsSync(this.legacyFilePath)) {
      const legacy = JSON.parse(fs.readFileSync(this.legacyFilePath, 'utf8'))
      this.persist(legacy)
      const migratedPath = `${this.legacyFilePath}.migrated-${new Date().toISOString().replace(/[:.]/g, '-')}`
      fs.renameSync(this.legacyFilePath, migratedPath)
      return legacy
    }

    const published = enrichCatalog(this.seedCatalog)
    const draft = deepClone(published)
    for (const scene of draft.scenes) {
      for (const lesson of scene.lessons) lesson.workflowStatus = 'published'
    }
    const store = { published, draft, auditLogs: [] }
    this.persist(store)
    return store
  }

  persist(value) {
    this.database.writeDocument('content-store', value)
  }

  save() {
    this.persist(this.store)
  }

  audit(actor, action, objectType, objectId, summary) {
    this.store.auditLogs.unshift({
      id: crypto.randomUUID(),
      actor,
      action,
      objectType,
      objectId,
      summary,
      createdAt: new Date().toISOString()
    })
    this.store.auditLogs = this.store.auditLogs.slice(0, 500)
  }

  getPublished() {
    return deepClone(this.store.published)
  }

  getAdminView() {
    return {
      draft: deepClone(this.store.draft),
      publishedVersion: this.store.published.contentVersion,
      publishedAt: this.store.published.publishedAt
    }
  }

  getAuditLogs(limit = 100) {
    return deepClone(this.store.auditLogs.slice(0, Math.min(200, limit)))
  }

  saveScene(sceneInput, actor) {
    const scene = deepClone(sceneInput)
    if (!scene.id || !scene.title) throw Object.assign(new Error('场景 ID 和标题不能为空'), { statusCode: 400 })
    const existing = this.store.draft.scenes.findIndex((item) => item.id === scene.id)
    if (existing >= 0) {
      const lessons = this.store.draft.scenes[existing].lessons
      this.store.draft.scenes[existing] = Object.assign({}, this.store.draft.scenes[existing], scene, { lessons })
    } else {
      scene.lessons = []
      scene.status = 'draft'
      scene.sort = scene.sort || (this.store.draft.scenes.length + 1) * 10
      this.store.draft.scenes.push(scene)
    }
    this.audit(actor, existing >= 0 ? 'update' : 'create', 'scene', scene.id, scene.title)
    this.save()
    return deepClone(this.store.draft.scenes.find((item) => item.id === scene.id))
  }

  saveLesson(lessonInput, actor) {
    const lesson = deepClone(lessonInput)
    const targetScene = this.store.draft.scenes.find((scene) => scene.id === lesson.sceneId)
    if (!targetScene) throw Object.assign(new Error('目标场景不存在'), { statusCode: 400 })
    for (const scene of this.store.draft.scenes) {
      const oldIndex = scene.lessons.findIndex((item) => item.id === lesson.id)
      if (oldIndex >= 0) scene.lessons.splice(oldIndex, 1)
    }
    lesson.workflowStatus = 'draft'
    lesson.status = lesson.status === 'offline' ? 'offline' : 'published'
    targetScene.lessons.push(lesson)
    this.audit(actor, 'save-draft', 'lesson', lesson.id, lesson.title)
    this.save()
    return deepClone(lesson)
  }

  submitLesson(lessonId, actor) {
    const found = findLesson(this.store.draft, lessonId)
    if (!found) throw Object.assign(new Error('课程不存在'), { statusCode: 404 })
    const errors = validateLesson(found.lesson)
    if (errors.length) throw Object.assign(new Error('课程校验未通过'), { statusCode: 400, details: errors })
    found.lesson.workflowStatus = 'awaiting_review'
    this.audit(actor, 'submit-review', 'lesson', lessonId, found.lesson.title)
    this.save()
    return deepClone(found.lesson)
  }

  publishLesson(lessonId, actor) {
    const draftFound = findLesson(this.store.draft, lessonId)
    if (!draftFound) throw Object.assign(new Error('课程不存在'), { statusCode: 404 })
    if (draftFound.lesson.workflowStatus !== 'awaiting_review') {
      throw Object.assign(new Error('只有待审核课程可以发布'), { statusCode: 409 })
    }
    const errors = validateLesson(draftFound.lesson)
    if (errors.length) throw Object.assign(new Error('课程校验未通过'), { statusCode: 400, details: errors })
    let publishedScene = this.store.published.scenes.find((scene) => scene.id === draftFound.scene.id)
    if (!publishedScene) {
      publishedScene = deepClone(draftFound.scene)
      publishedScene.lessons = []
      publishedScene.status = 'published'
      this.store.published.scenes.push(publishedScene)
    }
    const old = findLesson(this.store.published, lessonId)
    const nextVersion = old ? Number(old.lesson.contentVersion || 0) + 1 : 1
    const publishedLesson = deepClone(draftFound.lesson)
    delete publishedLesson.workflowStatus
    publishedLesson.status = 'published'
    publishedLesson.contentVersion = nextVersion
    if (old) old.scene.lessons.splice(old.index, 1)
    publishedScene.lessons.push(publishedLesson)
    draftFound.lesson.workflowStatus = 'published'
    draftFound.lesson.contentVersion = nextVersion
    this.store.published.contentVersion = Number(this.store.published.contentVersion || 0) + 1
    this.store.published.publishedAt = new Date().toISOString()
    this.audit(actor, 'publish', 'lesson', lessonId, `发布 v${nextVersion}`)
    this.save()
    return deepClone(publishedLesson)
  }

  unpublishLesson(lessonId, actor) {
    const published = findLesson(this.store.published, lessonId)
    if (!published) throw Object.assign(new Error('已发布课程不存在'), { statusCode: 404 })
    published.lesson.status = 'offline'
    const draft = findLesson(this.store.draft, lessonId)
    if (draft) {
      draft.lesson.status = 'offline'
      draft.lesson.workflowStatus = 'offline'
    }
    this.store.published.contentVersion = Number(this.store.published.contentVersion || 0) + 1
    this.store.published.publishedAt = new Date().toISOString()
    this.audit(actor, 'unpublish', 'lesson', lessonId, published.lesson.title)
    this.save()
    return deepClone(published.lesson)
  }
}

export { findLesson, validateLesson }
