const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

let temporaryDirectory
let openDatabase
let ContentStore
let readCatalog
let enrichCatalog

test.before(async () => {
  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'kaikou-database-test-'))
  ;({ openDatabase } = await import('../server/db/database.mjs'))
  ;({ ContentStore } = await import('../server/lib/content-store.mjs'))
  ;({ readCatalog, enrichCatalog } = await import('../scripts/content-utils.mjs'))
})

test.after(() => {
  fs.rmSync(temporaryDirectory, { recursive: true, force: true })
})

test('数据库迁移可重复执行且文档事务持久化', () => {
  const databasePath = path.join(temporaryDirectory, 'documents.sqlite')
  let database = openDatabase({ filePath: databasePath })
  const applied = database.connection.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
  assert.deepEqual(applied.map((row) => row.version), [1, 2])

  const first = database.writeDocument('test-document', { value: 1 })
  const second = database.writeDocument('test-document', { value: 2 })
  assert.equal(first.version, 1)
  assert.equal(second.version, 2)
  database.close()

  database = openDatabase({ filePath: databasePath })
  assert.equal(database.readDocument('test-document').payload.value, 2)
  assert.equal(database.connection.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count, 2)
  assert.equal(database.integrityCheck().ok, true)
  database.close()
})

test('旧内容 JSON 在数据库提交成功后迁移并保留备份', () => {
  const databasePath = path.join(temporaryDirectory, 'legacy.sqlite')
  const legacyPath = path.join(temporaryDirectory, 'runtime-store.json')
  const published = enrichCatalog(readCatalog())
  const draft = structuredClone(published)
  for (const scene of draft.scenes) {
    for (const lesson of scene.lessons) lesson.workflowStatus = 'published'
  }
  fs.writeFileSync(legacyPath, JSON.stringify({ published, draft, auditLogs: [] }))

  const database = openDatabase({ filePath: databasePath })
  const store = new ContentStore({ database, legacyFilePath: legacyPath, seedCatalog: readCatalog() })
  assert.equal(store.getPublished().scenes.length, 4)
  assert.equal(fs.existsSync(legacyPath), false)
  assert.equal(fs.readdirSync(temporaryDirectory).filter((name) => name.startsWith('runtime-store.json.migrated-')).length, 1)
  assert.equal(database.readDocument('content-store').payload.published.scenes.length, 4)
  database.close()
})

test('数据库备份可校验并恢复到新文件', async () => {
  const sourcePath = path.join(temporaryDirectory, 'source.sqlite')
  const backupPath = path.join(temporaryDirectory, 'backup.sqlite')
  const restoredPath = path.join(temporaryDirectory, 'restored.sqlite')
  const database = openDatabase({ filePath: sourcePath })
  database.writeDocument('backup-fixture', { durable: true })
  await database.backup(backupPath)
  database.close()

  const result = spawnSync(process.execPath, [
    path.resolve(__dirname, '../scripts/restore-database.mjs'),
    backupPath,
    restoredPath
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)

  const restored = openDatabase({ filePath: restoredPath, readonly: true })
  assert.equal(restored.integrityCheck().ok, true)
  assert.equal(restored.readDocument('backup-fixture').payload.durable, true)
  restored.close()
})

test('恢复命令拒绝覆盖现有数据库', () => {
  const backupPath = path.join(temporaryDirectory, 'backup.sqlite')
  const existingPath = path.join(temporaryDirectory, 'existing.sqlite')
  fs.writeFileSync(existingPath, 'do-not-overwrite')
  const result = spawnSync(process.execPath, [
    path.resolve(__dirname, '../scripts/restore-database.mjs'),
    backupPath,
    existingPath
  ], { encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.equal(fs.readFileSync(existingPath, 'utf8'), 'do-not-overwrite')
})
