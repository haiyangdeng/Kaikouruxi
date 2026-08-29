import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { projectRoot } from './content-utils.mjs'

const miniRoot = path.join(projectRoot, 'miniprogram')
const errors = []
const excludedDirectories = new Set(['.git', '.runtime', 'node_modules'])

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory() && excludedDirectories.has(entry.name)) return []
    const fullPath = path.join(directory, entry.name)
    return entry.isDirectory() ? walk(fullPath) : [fullPath]
  })
}

for (const file of walk(projectRoot)) {
  if (file.endsWith('.json')) {
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (error) {
      errors.push(`${path.relative(projectRoot, file)} JSON 无效：${error.message}`)
    }
  }
  if (file.endsWith('.js') || file.endsWith('.cjs') || file.endsWith('.mjs')) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
    if (result.status !== 0) errors.push(`${path.relative(projectRoot, file)} 语法错误：${result.stderr.trim()}`)
  }
}

const appConfig = JSON.parse(fs.readFileSync(path.join(miniRoot, 'app.json'), 'utf8'))
for (const page of appConfig.pages) {
  for (const extension of ['.js', '.json', '.wxml', '.wxss']) {
    const file = path.join(miniRoot, `${page}${extension}`)
    if (!fs.existsSync(file)) errors.push(`页面文件缺失：${path.relative(projectRoot, file)}`)
  }
}

if (errors.length) {
  console.error(`工程检查失败（${errors.length} 项）：`)
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}

console.log(`工程检查通过：${appConfig.pages.length} 个小程序页面`)
