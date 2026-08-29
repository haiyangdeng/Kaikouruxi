import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
export const projectRoot = path.resolve(scriptDirectory, '..')
export const catalogPath = path.join(projectRoot, 'content', 'catalog.json')

export function readCatalog() {
  return JSON.parse(fs.readFileSync(catalogPath, 'utf8'))
}

export function enrichCatalog(source) {
  const catalog = structuredClone(source)
  for (const scene of catalog.scenes) {
    for (const lesson of scene.lessons) {
      for (const sentence of lesson.sentences) {
        sentence.audioNormal = sentence.audioNormal || `/assets/audio/${sentence.id}-target.m4a`
        sentence.audioSlow = sentence.audioSlow || sentence.audioNormal
        sentence.partnerAudio = sentence.partnerAudio || `/assets/audio/${sentence.id}-partner.m4a`
        sentence.speakerMeta = {
          source: catalog.audioPolicy.source,
          releaseAllowed: catalog.audioPolicy.releaseAllowed
        }
      }
    }
  }
  return catalog
}

export function flattenLessons(catalog) {
  return catalog.scenes.flatMap((scene) => scene.lessons.map((lesson) => ({ scene, lesson })))
}

export function flattenSentences(catalog) {
  return flattenLessons(catalog).flatMap(({ scene, lesson }) =>
    lesson.sentences.map((sentence) => ({ scene, lesson, sentence }))
  )
}
