import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import BetterSqlite3 from 'better-sqlite3'

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url))
const defaultMigrationsDirectory = path.join(moduleDirectory, 'migrations')

function ensureParent(filePath) {
  if (filePath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true })
}

function migrationFiles(directory) {
  return fs.readdirSync(directory)
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
    .sort((left, right) => left.localeCompare(right))
}

function migrationVersion(filename) {
  return Number(filename.split('_', 1)[0])
}

export class AppDatabase {
  constructor(options = {}) {
    this.filePath = options.filePath || ':memory:'
    ensureParent(this.filePath)
    this.connection = new BetterSqlite3(this.filePath, {
      readonly: Boolean(options.readonly),
      fileMustExist: Boolean(options.readonly)
    })

    if (options.readonly) {
      this.connection.pragma('foreign_keys = ON')
      return
    }

    this.connection.pragma('journal_mode = WAL')
    this.connection.pragma('foreign_keys = ON')
    this.connection.pragma('busy_timeout = 5000')
    this.connection.pragma('synchronous = FULL')
    this.runMigrations(options.migrationsDirectory || defaultMigrationsDirectory)
  }

  runMigrations(directory) {
    this.connection.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        filename TEXT NOT NULL,
        applied_at TEXT NOT NULL
      )
    `)
    const applied = new Set(
      this.connection.prepare('SELECT version FROM schema_migrations').all().map((row) => row.version)
    )
    const insert = this.connection.prepare(
      'INSERT INTO schema_migrations (version, filename, applied_at) VALUES (?, ?, ?)'
    )

    for (const filename of migrationFiles(directory)) {
      const version = migrationVersion(filename)
      if (!Number.isSafeInteger(version) || version <= 0) throw new Error(`数据库迁移版本无效：${filename}`)
      if (applied.has(version)) continue
      const sql = fs.readFileSync(path.join(directory, filename), 'utf8')
      this.connection.transaction(() => {
        this.connection.exec(sql)
        insert.run(version, filename, new Date().toISOString())
      })()
    }
  }

  readDocument(key) {
    const row = this.connection.prepare(
      'SELECT key, version, payload_json AS payloadJson, created_at AS createdAt, updated_at AS updatedAt FROM app_documents WHERE key = ?'
    ).get(key)
    if (!row) return null
    return Object.assign(row, { payload: JSON.parse(row.payloadJson) })
  }

  writeDocument(key, payload) {
    const now = new Date().toISOString()
    const serialized = JSON.stringify(payload)
    this.connection.prepare(`
      INSERT INTO app_documents (key, version, payload_json, created_at, updated_at)
      VALUES (?, 1, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        version = app_documents.version + 1,
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `).run(key, serialized, now, now)
    return this.readDocument(key)
  }

  transaction(callback) {
    return this.connection.transaction(callback)
  }

  integrityCheck() {
    const rows = this.connection.pragma('integrity_check')
    const messages = rows.map((row) => Object.values(row)[0])
    return { ok: messages.length === 1 && messages[0] === 'ok', messages }
  }

  isReady() {
    try {
      return this.connection.prepare('SELECT 1 AS ready').get().ready === 1
    } catch (error) {
      return false
    }
  }

  async backup(destination) {
    ensureParent(destination)
    if (fs.existsSync(destination)) throw new Error(`备份目标已存在：${destination}`)
    await this.connection.backup(destination)
    const backup = new AppDatabase({ filePath: destination, readonly: true })
    try {
      const result = backup.integrityCheck()
      if (!result.ok) throw new Error(`备份完整性校验失败：${result.messages.join('; ')}`)
    } finally {
      backup.close()
    }
    return destination
  }

  close() {
    if (this.connection.open) this.connection.close()
  }
}

export function openDatabase(options) {
  return new AppDatabase(options)
}
