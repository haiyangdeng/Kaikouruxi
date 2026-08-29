import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { flattenSentences, projectRoot, readCatalog } from './content-utils.mjs'

const force = process.argv.includes('--force')
const audioDirectory = path.join(projectRoot, 'miniprogram', 'assets', 'audio')
const availableVoices = execFileSync('say', ['-v', '?'], { encoding: 'utf8' })
const targetVoice = availableVoices.includes('Samantha') ? 'Samantha' : 'Alex'
const partnerVoice = availableVoices.includes('Daniel') ? 'Daniel' : targetVoice
const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'kaikou-audio-'))
let generated = 0
let skippedPremium = 0

fs.mkdirSync(audioDirectory, { recursive: true })

function render(id, kind, text, voice) {
  const destination = path.join(audioDirectory, `${id}-${kind}.m4a`)
  if (!force && fs.existsSync(destination)) return
  const temporaryPath = path.join(temporaryDirectory, `${id}-${kind}.wav`)
  execFileSync('say', [
    '--voice', voice,
    '--rate', kind === 'partner' ? '175' : '165',
    '--file-format', 'WAVE',
    '--data-format', 'LEI16@16000',
    '--output-file', temporaryPath,
    text
  ])
  fs.rmSync(destination, { force: true })
  execFileSync('afconvert', [
    temporaryPath,
    destination,
    '-f', 'm4af',
    '-d', 'aac ',
    '-b', '32000',
    '-c', '1'
  ])
  generated += 1
}

try {
  for (const { lesson, sentence } of flattenSentences(readCatalog())) {
    if ((lesson.accessTier || 'free') === 'premium') {
      skippedPremium += 1
      continue
    }
    render(sentence.id, 'target', sentence.target, targetVoice)
    render(sentence.id, 'partner', sentence.partnerLine, partnerVoice)
  }
} finally {
  fs.rmSync(temporaryDirectory, { recursive: true, force: true })
}

console.log(`开发音频已就绪：新生成 ${generated} 个文件，目录 ${path.relative(projectRoot, audioDirectory)}`)
if (skippedPremium) console.log(`已跳过 ${skippedPremium} 个会员目标句；会员音频请通过后台上传到服务端持久目录。`)
console.log('注意：系统语音仅用于本地原型，公开发布前必须替换为具有商业授权的音频。')
