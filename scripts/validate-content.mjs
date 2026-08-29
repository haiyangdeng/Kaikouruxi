import fs from 'node:fs'
import path from 'node:path'
import { enrichCatalog, flattenLessons, flattenSentences, projectRoot, readCatalog } from './content-utils.mjs'

const errors = []
const ids = new Set()
const catalog = enrichCatalog(readCatalog())

function requireValue(value, label) {
  if (value === undefined || value === null || String(value).trim() === '') {
    errors.push(`${label} 不能为空`)
  }
}

function requireUnique(id, label) {
  requireValue(id, `${label}.id`)
  if (ids.has(id)) errors.push(`${label}.id 重复：${id}`)
  ids.add(id)
}

requireValue(catalog.schemaVersion, 'schemaVersion')
requireValue(catalog.contentVersion, 'contentVersion')

for (const scene of catalog.scenes) {
  requireUnique(scene.id, `scene:${scene.title || 'unknown'}`)
  requireValue(scene.title, `scene:${scene.id}.title`)
  requireValue(scene.status, `scene:${scene.id}.status`)
}

for (const { scene, lesson } of flattenLessons(catalog)) {
  requireUnique(lesson.id, `lesson:${lesson.title || 'unknown'}`)
  for (const field of ['title', 'story', 'role', 'goal', 'difficulty', 'status']) {
    requireValue(lesson[field], `lesson:${lesson.id}.${field}`)
  }
  if (lesson.sceneId !== scene.id) errors.push(`${lesson.id} 的 sceneId 与父场景不一致`)
  if (lesson.sentences.length < 5 || lesson.sentences.length > 7) {
    errors.push(`${lesson.id} 应包含 5～7 个目标句，当前为 ${lesson.sentences.length}`)
  }
}

for (const { lesson, sentence } of flattenSentences(catalog)) {
  requireUnique(sentence.id, `sentence:${sentence.target || 'unknown'}`)
  for (const field of ['partnerLine', 'target', 'translation', 'keyChunk', 'usageNote']) {
    requireValue(sentence[field], `sentence:${sentence.id}.${field}`)
  }
  const wordCount = sentence.target.trim().split(/\s+/).length
  if (wordCount > 30) errors.push(`${sentence.id} 超过 30 个英文单词`)
  if (!sentence.audioNormal || !sentence.partnerAudio) errors.push(`${sentence.id} 缺少派生音频路径`)
  if (!lesson.keyChunks.includes(sentence.keyChunk) && lesson.keyChunks.length < 2) {
    errors.push(`${lesson.id} 至少需要两个课程核心表达`)
  }
  if ((lesson.accessTier || 'free') === 'premium') {
    for (const field of ['audioNormal', 'audioSlow', 'partnerAudio']) {
      const asset = String(sentence[field] || '')
      if (!asset.startsWith('/assets/audio/')) continue
      const bundledPath = path.join(projectRoot, 'miniprogram', asset)
      if (fs.existsSync(bundledPath)) errors.push(`${sentence.id} 的会员音频不得进入小程序包：${asset}`)
    }
  }
}

const lessonCount = flattenLessons(catalog).length
const sentenceCount = flattenSentences(catalog).length

if (errors.length) {
  console.error(`内容校验失败（${errors.length} 项）：`)
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}

console.log(`内容校验通过：${catalog.scenes.length} 个场景、${lessonCount} 节课、${sentenceCount} 个目标句`)
