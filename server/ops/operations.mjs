import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

function dateInShanghai(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(date)
}

function safeFilename(value) {
  return String(value).replace(/[^0-9-]/g, '')
}

export class OperationsService {
  constructor(options) {
    this.database = options.database
    this.environment = options.environment
    this.backupDirectory = options.backupDirectory
    this.backupUploadUrl = options.backupUploadUrl
    this.backupUploadToken = options.backupUploadToken
    this.alertWebhookUrl = options.alertWebhookUrl
    this.alertWebhookToken = options.alertWebhookToken
    this.fetch = options.fetch || globalThis.fetch
    this.lastAlertError = null
    this.lastBackupError = null
  }

  health() {
    const issues = []
    if (this.environment === 'production' && !this.alertWebhookUrl) issues.push('alert-webhook-missing')
    if (this.environment === 'production' && !this.backupDirectory) issues.push('backup-directory-missing')
    if (this.lastAlertError) issues.push('alert-delivery-failed')
    if (this.lastBackupError) issues.push('backup-failed')
    return { status: issues.length ? 'degraded' : 'ok', issues }
  }

  async alert(eventType, summary, details = {}) {
    if (!this.alertWebhookUrl) return { delivered: false, reason: 'not-configured' }
    try {
      const response = await this.fetch(this.alertWebhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.alertWebhookToken ? { authorization: `Bearer ${this.alertWebhookToken}` } : {})
        },
        body: JSON.stringify({
          service: 'kaikou-ruxi',
          eventType,
          summary,
          details,
          occurredAt: new Date().toISOString()
        })
      })
      if (!response.ok) throw new Error(`Webhook 返回 ${response.status}`)
      this.lastAlertError = null
      return { delivered: true }
    } catch (error) {
      this.lastAlertError = error.message
      console.error('运维告警发送失败', error.message)
      return { delivered: false, reason: error.message }
    }
  }

  async runDaily(name, runDate, callback) {
    const existing = this.database.connection.prepare(`
      SELECT status FROM maintenance_runs WHERE name = ? AND run_date = ?
    `).get(name, runDate)
    if (existing && existing.status === 'succeeded') return { skipped: true, reason: 'already-succeeded' }
    const now = new Date().toISOString()
    this.database.connection.prepare(`
      INSERT INTO maintenance_runs (name, run_date, status, started_at)
      VALUES (?, ?, 'running', ?)
      ON CONFLICT(name, run_date) DO UPDATE SET
        status = 'running', details_json = '{}', started_at = excluded.started_at, completed_at = NULL
    `).run(name, runDate, now)
    try {
      const details = await callback()
      this.database.connection.prepare(`
        UPDATE maintenance_runs SET status = 'succeeded', details_json = ?, completed_at = ?
        WHERE name = ? AND run_date = ?
      `).run(JSON.stringify(details || {}), new Date().toISOString(), name, runDate)
      return details
    } catch (error) {
      this.database.connection.prepare(`
        UPDATE maintenance_runs SET status = 'failed', details_json = ?, completed_at = ?
        WHERE name = ? AND run_date = ?
      `).run(JSON.stringify({ message: error.message }), new Date().toISOString(), name, runDate)
      throw error
    }
  }

  async backup(runDate = dateInShanghai()) {
    if (!this.backupDirectory) throw new Error('未配置数据库备份目录')
    return this.runDaily('database-backup', runDate, async () => {
      fs.mkdirSync(this.backupDirectory, { recursive: true })
      const filename = `kaikou-${safeFilename(runDate)}.sqlite`
      const destination = path.resolve(this.backupDirectory, filename)
      if (!fs.existsSync(destination)) await this.database.backup(destination)
      const stats = fs.statSync(destination)
      const digest = crypto.createHash('sha256').update(fs.readFileSync(destination)).digest('hex')
      let uploaded = false
      if (this.backupUploadUrl) {
        const uploadUrl = new URL(filename, this.backupUploadUrl.endsWith('/') ? this.backupUploadUrl : `${this.backupUploadUrl}/`)
        const response = await this.fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'content-type': 'application/vnd.sqlite3',
            'x-content-sha256': digest,
            ...(this.backupUploadToken ? { authorization: `Bearer ${this.backupUploadToken}` } : {})
          },
          body: fs.readFileSync(destination)
        })
        if (!response.ok) throw new Error(`异机备份上传失败：${response.status}`)
        uploaded = true
      }
      this.lastBackupError = null
      return { destination, bytes: stats.size, sha256: digest, uploaded }
    }).catch(async (error) => {
      this.lastBackupError = error.message
      await this.alert('backup-failed', '数据库备份失败', { message: error.message, runDate })
      throw error
    })
  }

  cleanup(runDate = dateInShanghai()) {
    return this.runDaily('data-cleanup', runDate, async () => {
      const now = new Date().toISOString()
      const syncBefore = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()
      const securityBefore = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000).toISOString()
      const sessions = this.database.connection.prepare(`
        DELETE FROM user_sessions WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at <= ?)
      `).run(now, syncBefore).changes
      const operations = this.database.connection.prepare('DELETE FROM sync_operations WHERE processed_at <= ?').run(syncBefore).changes
      const securityEvents = this.database.connection.prepare('DELETE FROM security_events WHERE created_at <= ?').run(securityBefore).changes
      return { sessions, operations, securityEvents }
    })
  }

  recordSecurityEvent(eventType, source, summary) {
    const sourceHash = crypto.createHash('sha256').update(String(source || 'unknown')).digest('hex')
    this.database.connection.prepare(`
      INSERT INTO security_events (id, event_type, source_hash, summary, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), eventType, sourceHash, String(summary || '').slice(0, 300), new Date().toISOString())
  }
}

export function createOperationsService(options = {}) {
  const environment = options.environment || process.env.NODE_ENV || 'development'
  return new OperationsService({
    database: options.database,
    environment,
    backupDirectory: options.backupDirectory || process.env.KAIKOU_BACKUP_DIRECTORY,
    backupUploadUrl: options.backupUploadUrl || process.env.KAIKOU_BACKUP_UPLOAD_URL,
    backupUploadToken: options.backupUploadToken || process.env.KAIKOU_BACKUP_UPLOAD_TOKEN,
    alertWebhookUrl: options.alertWebhookUrl || process.env.KAIKOU_ALERT_WEBHOOK_URL,
    alertWebhookToken: options.alertWebhookToken || process.env.KAIKOU_ALERT_WEBHOOK_TOKEN,
    fetch: options.fetch
  })
}
