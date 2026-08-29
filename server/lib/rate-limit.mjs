export function createRateLimiter(options = {}) {
  const windowMs = options.windowMs || 60 * 1000
  const maximum = options.maximum || 60
  const entries = new Map()

  function check(key) {
    const normalized = String(key || 'unknown')
    const now = Date.now()
    let entry = entries.get(normalized)
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs }
      entries.set(normalized, entry)
    }
    entry.count += 1
    if (entries.size > 10000) {
      for (const [entryKey, value] of entries) if (value.resetAt <= now) entries.delete(entryKey)
    }
    if (entry.count <= maximum) return null
    return Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
  }

  return { check }
}

export function enforceRateLimit(limiter, key) {
  const retryAfter = limiter.check(key)
  if (!retryAfter) return
  throw Object.assign(new Error('操作过于频繁，请稍后再试'), {
    statusCode: 429,
    type: 'rate-limit',
    details: { retryAfter }
  })
}
