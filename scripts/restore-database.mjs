import fs from 'node:fs'
import path from 'node:path'
import { openDatabase } from '../server/db/database.mjs'

const source = process.argv[2]
const destination = process.argv[3]

if (!source || !destination) {
  console.error('用法：node scripts/restore-database.mjs <备份文件> <新数据库路径>')
  process.exit(1)
}

const resolvedSource = path.resolve(source)
const resolvedDestination = path.resolve(destination)
if (!fs.existsSync(resolvedSource)) throw new Error(`备份文件不存在：${resolvedSource}`)
if (fs.existsSync(resolvedDestination)) throw new Error(`恢复目标已存在，拒绝覆盖：${resolvedDestination}`)

const backup = openDatabase({ filePath: resolvedSource, readonly: true })
try {
  const integrity = backup.integrityCheck()
  if (!integrity.ok) throw new Error(`备份完整性校验失败：${integrity.messages.join('; ')}`)
} finally {
  backup.close()
}

fs.mkdirSync(path.dirname(resolvedDestination), { recursive: true })
const temporary = `${resolvedDestination}.${process.pid}.tmp`
fs.copyFileSync(resolvedSource, temporary, fs.constants.COPYFILE_EXCL)
fs.renameSync(temporary, resolvedDestination)

const restored = openDatabase({ filePath: resolvedDestination })
try {
  const integrity = restored.integrityCheck()
  if (!integrity.ok) throw new Error(`恢复数据库校验失败：${integrity.messages.join('; ')}`)
  console.log(resolvedDestination)
} finally {
  restored.close()
}
