import fs from 'node:fs'
import path from 'node:path'
import { openDatabase } from '../server/db/database.mjs'

const source = process.argv[2] || process.env.KAIKOU_DATABASE_PATH
const targetDirectory = process.argv[3] || process.env.KAIKOU_BACKUP_DIRECTORY

if (!source || !targetDirectory) {
  console.error('用法：node scripts/backup-database.mjs <数据库路径> <备份目录>')
  process.exit(1)
}
if (!fs.existsSync(source)) {
  console.error(`数据库不存在：${source}`)
  process.exit(1)
}

const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
const destination = path.join(path.resolve(targetDirectory), `kaikou-${timestamp}.sqlite`)
const database = openDatabase({ filePath: path.resolve(source) })

try {
  await database.backup(destination)
  console.log(destination)
} finally {
  database.close()
}
