import crypto from 'node:crypto'

function yesterdayInShanghai() {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(yesterday)
}

function shanghaiHour() {
  return Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', hour12: false
  }).format(new Date()))
}

export class JobRunner {
  constructor(options) {
    this.database = options.database
    this.payments = options.payments
    this.operations = options.operations
    this.intervalMs = options.intervalMs || 5 * 60 * 1000
    this.ownerId = crypto.randomUUID()
    this.timer = null
    this.running = false
    this.lastResult = null
  }

  async withLease(name, lifetimeMs, callback) {
    const now = new Date().toISOString()
    const expiresAt = new Date(Date.now() + lifetimeMs).toISOString()
    let acquired = false
    this.database.transaction(() => {
      const row = this.database.connection.prepare('SELECT * FROM job_leases WHERE name = ?').get(name)
      if (!row) {
        this.database.connection.prepare(`
          INSERT INTO job_leases (name, owner_id, expires_at, updated_at) VALUES (?, ?, ?, ?)
        `).run(name, this.ownerId, expiresAt, now)
        acquired = true
      } else if (row.owner_id === this.ownerId || row.expires_at <= now) {
        this.database.connection.prepare(`
          UPDATE job_leases SET owner_id = ?, expires_at = ?, updated_at = ? WHERE name = ?
        `).run(this.ownerId, expiresAt, now, name)
        acquired = true
      }
    })()
    if (!acquired) return { skipped: true, reason: 'lease-held' }
    try {
      return await callback()
    } finally {
      this.database.connection.prepare(`
        UPDATE job_leases SET expires_at = ?, updated_at = ? WHERE name = ? AND owner_id = ?
      `).run(new Date(0).toISOString(), new Date().toISOString(), name, this.ownerId)
    }
  }

  async runOnce(options = {}) {
    if (this.running) return { skipped: true, reason: 'runner-busy' }
    this.running = true
    const result = { startedAt: new Date().toISOString() }
    try {
      const paymentEnabled = this.payments.publicConfiguration().enabled
      if (paymentEnabled) {
        result.orders = await this.withLease('payment-compensation', 4 * 60 * 1000, () => {
          return this.payments.compensatePendingOrders()
        })
        result.refunds = await this.withLease('refund-compensation', 4 * 60 * 1000, () => {
          return this.payments.compensateRefunds()
        })
      } else {
        result.orders = { skipped: true, reason: 'payment-disabled' }
        result.refunds = { skipped: true, reason: 'payment-disabled' }
      }
      if (this.operations) {
        result.cleanup = await this.withLease('daily-cleanup', 10 * 60 * 1000, () => this.operations.cleanup())
        if (this.operations.backupDirectory) {
          result.backup = await this.withLease('daily-backup', 30 * 60 * 1000, () => this.operations.backup())
        }
        if (result.orders.failed || result.refunds.failed) {
          await this.operations.alert('payment-compensation-failed', '支付或退款补偿存在失败项', {
            orders: result.orders,
            refunds: result.refunds
          })
        }
      }
      if (paymentEnabled && (options.reconcile || shanghaiHour() >= 10)) {
        const reconciliationDate = options.reconciliationDate || yesterdayInShanghai()
        const existing = this.database.connection.prepare(`
          SELECT status FROM reconciliation_runs WHERE reconciliation_date = ?
        `).get(reconciliationDate)
        if (!existing || existing.status === 'failed') {
          result.reconciliation = await this.withLease('daily-reconciliation', 15 * 60 * 1000, () => {
            return this.payments.reconcile(reconciliationDate)
          })
          if (this.operations && result.reconciliation.differenceCount) {
            await this.operations.alert('reconciliation-difference', '微信支付每日对账发现差异', {
              reconciliationDate,
              differenceCount: result.reconciliation.differenceCount
            })
          }
        }
      }
      result.completedAt = new Date().toISOString()
      this.lastResult = result
      return result
    } finally {
      this.running = false
    }
  }

  start() {
    if (this.timer) return
    const execute = () => this.runOnce().catch((error) => {
      this.lastResult = { failedAt: new Date().toISOString(), message: error.message }
      console.error('后台补偿任务失败', error.message)
      if (this.operations) this.operations.alert('background-job-failed', '后台补偿任务失败', { message: error.message })
    })
    this.timer = setInterval(execute, this.intervalMs)
    this.timer.unref()
    setTimeout(execute, 1000).unref()
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}

export function createJobRunner(options) {
  return new JobRunner(options)
}
