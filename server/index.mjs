import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createAuth, hasRole, loadAccounts } from './lib/auth.mjs'
import { ContentStore, findLesson } from './lib/content-store.mjs'
import { openDatabase } from './db/database.mjs'
import { createUserAuthService } from './auth/user-auth.mjs'
import { createLearningSyncService } from './learning/sync.mjs'
import { createUserManagementService } from './users/user-management.mjs'
import { createCommerceService } from './commerce/commerce.mjs'
import { createPaymentProvider, createPaymentService } from './payments/payment-service.mjs'
import { createJobRunner } from './jobs/job-runner.mjs'
import { createOperationsService } from './ops/operations.mjs'
import { createRateLimiter, enforceRateLimit } from './lib/rate-limit.mjs'
import { createAssetAccess } from './lib/asset-access.mjs'
import { parseMultipart, readBody, readJson, sendJson, sendText, serveStatic } from './lib/http-utils.mjs'
import { evaluateWithSelfHosted } from './lib/self-hosted-evaluation.mjs'
import { projectRoot, readCatalog } from '../scripts/content-utils.mjs'

const require = createRequire(import.meta.url)
const scoring = require('../miniprogram/utils/scoring')
const serverDirectory = path.dirname(fileURLToPath(import.meta.url))
const adminDirectory = path.join(projectRoot, 'admin')
const bundledAudioDirectory = path.join(projectRoot, 'miniprogram', 'assets', 'audio')

function cleanId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '')
}

function clientAddress(request) {
  const forwarded = String(request.headers['x-forwarded-for'] || '').split(',')[0].trim()
  return forwarded || request.socket.remoteAddress || 'unknown'
}

function routeMatch(pathname, pattern) {
  const match = pathname.match(pattern)
  return match ? match.slice(1).map(decodeURIComponent) : null
}

function findPublishedSentence(catalog, lessonId, sentenceId) {
  const found = findLesson(catalog, lessonId)
  if (!found || found.lesson.status !== 'published') return null
  const sentence = found.lesson.sentences.find((item) => item.id === sentenceId)
  return sentence ? { lesson: found.lesson, sentence } : null
}

export function createAppServer(options = {}) {
  const environment = options.environment || process.env.NODE_ENV || 'development'
  const evaluationProvider = options.evaluationProvider || process.env.KAIKOU_EVALUATION_PROVIDER || (environment === 'production' ? '' : 'mock')
  if (environment === 'production' && evaluationProvider !== 'self-hosted') {
    throw new Error('生产环境必须配置 KAIKOU_EVALUATION_PROVIDER=self-hosted')
  }
  const legacyStorePath = options.storePath || process.env.KAIKOU_CONTENT_STORE_PATH || path.join(serverDirectory, 'data', 'runtime-store.json')
  const databasePath = options.databasePath || process.env.KAIKOU_DATABASE_PATH || `${legacyStorePath}.sqlite`
  const audioDirectory = options.audioDirectory || process.env.KAIKOU_AUDIO_DIRECTORY || path.join(serverDirectory, 'data', 'audio')
  const database = openDatabase({ filePath: databasePath })
  const store = new ContentStore({
    database,
    legacyFilePath: legacyStorePath,
    seedCatalog: options.seedCatalog || readCatalog()
  })
  const auth = createAuth(options.accounts || loadAccounts())
  const userAuth = createUserAuthService({
    database,
    environment,
    loginProvider: options.loginProvider,
    loginProviderName: options.loginProviderName,
    lookupKey: options.identityLookupKey,
    encryptionKey: options.identityEncryptionKey,
    sessionTtlDays: options.userSessionTtlDays,
    appId: options.wechatAppId,
    appSecret: options.wechatAppSecret,
    fetch: options.fetch
  })
  const learningSync = createLearningSyncService({ database })
  const userManagement = createUserManagementService({
    database,
    audit(actor, action, objectType, objectId, summary) {
      store.audit(actor, action, objectType, objectId, summary)
      store.save()
    }
  })
  const commerce = createCommerceService({
    database,
    audit(actor, action, objectType, objectId, summary) {
      store.audit(actor, action, objectType, objectId, summary)
      store.save()
    }
  })
  const paymentProvider = options.paymentProvider || createPaymentProvider({
    environment,
    providerName: options.paymentProviderName,
    appId: options.wechatAppId,
    merchantId: options.wechatPayMerchantId,
    merchantSerial: options.wechatPayMerchantSerial,
    privateKey: options.wechatPayPrivateKey,
    privateKeyPath: options.wechatPayPrivateKeyPath,
    platformPublicKeyId: options.wechatPayPublicKeyId,
    platformPublicKey: options.wechatPayPublicKey,
    platformPublicKeyPath: options.wechatPayPublicKeyPath,
    apiV3Key: options.wechatPayApiV3Key,
    paymentNotifyUrl: options.wechatPayNotifyUrl,
    refundNotifyUrl: options.wechatPayRefundNotifyUrl,
    fetch: options.fetch
  })
  const payments = createPaymentService({
    database,
    commerce,
    userAuth,
    provider: paymentProvider,
    audit(actor, action, objectType, objectId, summary) {
      store.audit(actor, action, objectType, objectId, summary)
      store.save()
    }
  })
  const operations = createOperationsService({
    database,
    environment,
    backupDirectory: options.backupDirectory,
    backupUploadUrl: options.backupUploadUrl,
    backupUploadToken: options.backupUploadToken,
    alertWebhookUrl: options.alertWebhookUrl,
    alertWebhookToken: options.alertWebhookToken,
    fetch: options.fetch
  })
  const assetAccess = createAssetAccess({
    environment,
    secret: options.assetSigningKey || process.env.KAIKOU_ASSET_SIGNING_KEY,
    ttlSeconds: options.assetUrlTtlSeconds || process.env.KAIKOU_ASSET_URL_TTL_SECONDS
  })
  const jobs = createJobRunner({ database, payments, operations, intervalMs: options.jobIntervalMs })
  const loginLimiter = createRateLimiter({ maximum: 30, windowMs: 10 * 60 * 1000 })
  const orderLimiter = createRateLimiter({ maximum: 10, windowMs: 60 * 1000 })
  const metrics = {
    evaluationRequested: 0,
    evaluationSucceeded: 0,
    evaluationFailed: 0,
    startedAt: new Date().toISOString()
  }

  function requireSession(request, response, roles) {
    const session = auth.readSession(request.headers.authorization)
    if (!session) {
      sendJson(response, 401, { message: '请先登录管理后台' })
      return null
    }
    if (roles && !hasRole(session, roles)) {
      sendJson(response, 403, { message: '当前账号没有执行此操作的权限' })
      return null
    }
    return session
  }

  function requireUserSession(request, response) {
    const session = userAuth.readSession(request.headers.authorization)
    if (!session) {
      sendJson(response, 401, { message: '用户登录已失效，请重新进入小程序', type: 'user-session' })
      return null
    }
    return session
  }

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    const pathname = url.pathname
    const method = request.method || 'GET'

    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('X-Frame-Options', 'DENY')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=()')
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'")
    if (environment === 'production') response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')

    try {
      if (method === 'GET' && pathname === '/api/health') {
        const databaseReady = database.isReady()
        const operationsHealth = operations.health()
        const paymentConfiguration = payments.publicConfiguration()
        const activeProducts = commerce.listProducts({ publicOnly: true }).length
        const issues = [...operationsHealth.issues]
        if (!paymentConfiguration.enabled && activeProducts) issues.push('payment-disabled-with-active-products')
        if (jobs.lastResult && jobs.lastResult.failedAt) issues.push('background-job-failed')
        const ready = databaseReady && issues.length === 0
        sendJson(response, 200, {
          status: ready ? 'ok' : 'degraded',
          contentVersion: store.getPublished().contentVersion,
          evaluationProvider,
          database: databaseReady ? 'ok' : 'unavailable',
          payment: paymentConfiguration.enabled ? paymentConfiguration.provider : 'disabled',
          jobs: jobs.lastResult && jobs.lastResult.failedAt ? 'degraded' : 'ok',
          issues,
          startedAt: metrics.startedAt
        })
        return
      }

      if (method === 'GET' && pathname === '/api/catalog') {
        const userSession = userAuth.readSession(request.headers.authorization)
        const catalog = commerce.catalogForUser(store.getPublished(), userSession && userSession.userId)
        sendJson(response, 200, assetAccess.signPremiumCatalog(catalog))
        return
      }

      if (method === 'GET' && pathname === '/api/products') {
        sendJson(response, 200, {
          items: commerce.listProducts({ publicOnly: true }),
          payment: payments.publicConfiguration()
        })
        return
      }

      if (method === 'POST' && pathname === '/api/payments/wechat/notify') {
        payments.handlePaymentNotification(await readBody(request), request.headers)
        sendJson(response, 200, { code: 'SUCCESS', message: '成功' })
        return
      }

      if (method === 'POST' && pathname === '/api/payments/wechat/refund-notify') {
        payments.handleRefundNotification(await readBody(request), request.headers)
        sendJson(response, 200, { code: 'SUCCESS', message: '成功' })
        return
      }

      if (method === 'POST' && pathname === '/api/auth/wechat') {
        try {
          enforceRateLimit(loginLimiter, clientAddress(request))
        } catch (error) {
          operations.recordSecurityEvent('user-login-rate-limit', clientAddress(request), '微信用户登录触发限流')
          throw error
        }
        const result = await userAuth.login(await readJson(request))
        sendJson(response, 200, result)
        return
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        userAuth.logout(request.headers.authorization)
        sendJson(response, 200, { ok: true })
        return
      }

      if (method === 'GET' && pathname === '/api/me') {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, { user: userAuth.getUser(session.userId) })
        return
      }

      if (method === 'GET' && pathname === '/api/me/consents') {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, { items: userAuth.listConsents(session.userId) })
        return
      }

      if (method === 'POST' && pathname === '/api/me/consents') {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 201, userAuth.recordConsent(session.userId, await readJson(request)))
        return
      }

      if (method === 'GET' && pathname === '/api/me/learning') {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, { snapshot: learningSync.getSnapshot(session.userId) })
        return
      }

      if (method === 'POST' && pathname === '/api/me/sync') {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, learningSync.sync(session.userId, await readJson(request, 2 * 1024 * 1024)))
        return
      }

      if (method === 'POST' && pathname === '/api/me/deletion-requests') {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 202, userManagement.requestDeletion(session.userId))
        return
      }

      if (method === 'GET' && pathname === '/api/me/entitlements') {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, { items: commerce.listEntitlements(session.userId) })
        return
      }

      if (method === 'GET' && pathname === '/api/me/orders') {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, { items: commerce.listUserOrders(session.userId) })
        return
      }

      if (method === 'POST' && pathname === '/api/orders') {
        const session = requireUserSession(request, response)
        if (!session) return
        payments.assertAvailable()
        try {
          enforceRateLimit(orderLimiter, session.userId)
        } catch (error) {
          operations.recordSecurityEvent('order-rate-limit', session.userId, '用户下单触发限流')
          throw error
        }
        const order = commerce.createOrder(session.userId, await readJson(request))
        sendJson(response, 201, await payments.preparePayment(session.userId, order.id, clientAddress(request)))
        return
      }

      let matched = routeMatch(pathname, /^\/api\/orders\/([^/]+)$/)
      if (method === 'GET' && matched) {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, commerce.getOrder(session.userId, matched[0]))
        return
      }

      matched = routeMatch(pathname, /^\/api\/orders\/([^/]+)\/payment$/)
      if (method === 'POST' && matched) {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, await payments.preparePayment(session.userId, matched[0], clientAddress(request)))
        return
      }

      matched = routeMatch(pathname, /^\/api\/orders\/([^/]+)\/refresh$/)
      if (method === 'POST' && matched) {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, await payments.refreshOrder(session.userId, matched[0]))
        return
      }

      matched = routeMatch(pathname, /^\/api\/orders\/([^/]+)\/mock-payment$/)
      if (method === 'POST' && matched) {
        const session = requireUserSession(request, response)
        if (!session) return
        sendJson(response, 200, payments.confirmMockPayment(session.userId, matched[0]))
        return
      }

      if (method === 'POST' && pathname === '/api/evaluations') {
        metrics.evaluationRequested += 1
        const body = await readBody(request, 3 * 1024 * 1024)
        const multipart = parseMultipart(body, request.headers['content-type'])
        const audio = multipart.files.find((file) => file.name === 'audio')
        const lessonId = cleanId(multipart.fields.lessonId)
        const sentenceId = cleanId(multipart.fields.sentenceId)
        const foundSentence = findPublishedSentence(store.getPublished(), lessonId, sentenceId)
        if (!audio || !audio.data.length) throw Object.assign(new Error('没有收到录音文件'), { statusCode: 400, type: 'invalid-audio' })
        if (!foundSentence) throw Object.assign(new Error('课程句子不存在或已下线'), { statusCode: 404, type: 'content' })
        const userSession = userAuth.readSession(request.headers.authorization)
        if (!commerce.canAccessLesson(userSession && userSession.userId, foundSentence.lesson)) {
          throw Object.assign(new Error('该课程需要有效会员权益'), { statusCode: 403, type: 'entitlement-required' })
        }
        let result
        if (evaluationProvider === 'self-hosted') {
          result = await evaluateWithSelfHosted({
            audio: audio.data,
            durationMs: Number(multipart.fields.durationMs) || 0,
            referenceText: foundSentence.sentence.target
          })
        } else {
          result = scoring.createMockEvaluation({
            sentenceId,
            target: foundSentence.sentence.target,
            durationMs: Number(multipart.fields.durationMs) || 0,
            attemptNumber: 1
          })
        }
        if (userSession && multipart.fields.attemptId) {
          learningSync.recordEvaluationAttempt(userSession.userId, {
            id: multipart.fields.attemptId,
            lessonId,
            sentenceId,
            stage: multipart.fields.stage || 'imitate',
            activityDate: multipart.fields.activityDate,
            accuracy: result.accuracy,
            fluency: result.fluency,
            completeness: result.completeness,
            overall: result.overall,
            provider: result.provider,
            valid: true,
            createdAt: new Date().toISOString()
          })
        }
        metrics.evaluationSucceeded += 1
        sendJson(response, 200, result)
        return
      }

      if (method === 'POST' && pathname === '/api/admin/login') {
        const body = await readJson(request)
        const result = auth.authenticate(body.username, body.password, clientAddress(request))
        if (result.error) {
          sendJson(response, result.statusCode, { message: result.error })
          return
        }
        store.audit(result.session.username, 'login', 'session', result.session.username, '登录管理后台')
        store.save()
        sendJson(response, 200, {
          token: result.session.token,
          username: result.session.username,
          roles: result.session.roles,
          expiresAt: result.session.expiresAt
        })
        return
      }

      if (method === 'POST' && pathname === '/api/admin/logout') {
        const session = requireSession(request, response)
        if (!session) return
        store.audit(session.username, 'logout', 'session', session.username, '退出管理后台')
        store.save()
        auth.logout(request.headers.authorization)
        sendJson(response, 200, { ok: true })
        return
      }

      if (method === 'GET' && pathname === '/api/admin/catalog') {
        const session = requireSession(request, response)
        if (!session) return
        sendJson(response, 200, store.getAdminView())
        return
      }

      if (method === 'GET' && pathname === '/api/admin/metrics') {
        const session = requireSession(request, response)
        if (!session) return
        const published = store.getPublished()
        sendJson(response, 200, {
          scenes: published.scenes.filter((scene) => scene.status === 'published').length,
          lessons: published.scenes.flatMap((scene) => scene.lessons).filter((lesson) => lesson.status === 'published').length,
          sentences: published.scenes.flatMap((scene) => scene.lessons).flatMap((lesson) => lesson.sentences).length,
          users: database.connection.prepare("SELECT COUNT(*) AS count FROM users WHERE status != 'deleted'").get().count,
          evaluations: metrics
        })
        return
      }

      if (method === 'GET' && pathname === '/api/admin/audit-logs') {
        const session = requireSession(request, response, ['reviewer'])
        if (!session) return
        sendJson(response, 200, { items: store.getAuditLogs(Number(url.searchParams.get('limit')) || 100) })
        return
      }

      if (method === 'GET' && pathname === '/api/admin/users') {
        const session = requireSession(request, response, ['reviewer'])
        if (!session) return
        sendJson(response, 200, userManagement.listUsers({
          query: url.searchParams.get('query'),
          status: url.searchParams.get('status'),
          limit: url.searchParams.get('limit'),
          offset: url.searchParams.get('offset')
        }))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/users\/([^/]+)$/)
      if (method === 'GET' && matched) {
        const session = requireSession(request, response, ['reviewer'])
        if (!session) return
        sendJson(response, 200, userManagement.getUser(matched[0]))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/users\/([^/]+)\/(disable|restore)$/)
      if (method === 'POST' && matched) {
        const session = requireSession(request, response, ['superadmin'])
        if (!session) return
        const body = await readJson(request)
        sendJson(response, 200, userManagement.setStatus(
          matched[0], matched[1] === 'disable' ? 'disabled' : 'active', session.username, body.reason
        ))
        return
      }

      if (method === 'GET' && pathname === '/api/admin/deletion-requests') {
        const session = requireSession(request, response, ['superadmin'])
        if (!session) return
        sendJson(response, 200, { items: userManagement.listDeletionRequests({ status: url.searchParams.get('status') }) })
        return
      }

      if (method === 'GET' && pathname === '/api/admin/products') {
        const session = requireSession(request, response, ['reviewer'])
        if (!session) return
        sendJson(response, 200, { items: commerce.listProducts() })
        return
      }

      if (method === 'POST' && pathname === '/api/admin/products') {
        const session = requireSession(request, response, ['superadmin'])
        if (!session) return
        sendJson(response, 201, commerce.saveProduct(await readJson(request), session.username))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/products\/([^/]+)$/)
      if (method === 'PUT' && matched) {
        const session = requireSession(request, response, ['superadmin'])
        if (!session) return
        const body = await readJson(request)
        body.id = matched[0]
        sendJson(response, 200, commerce.saveProduct(body, session.username))
        return
      }

      if (method === 'GET' && pathname === '/api/admin/orders') {
        const session = requireSession(request, response, ['reviewer'])
        if (!session) return
        sendJson(response, 200, { items: commerce.listOrders({
          query: url.searchParams.get('query'),
          status: url.searchParams.get('status')
        }) })
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/orders\/([^/]+)$/)
      if (method === 'GET' && matched) {
        const session = requireSession(request, response, ['reviewer'])
        if (!session) return
        sendJson(response, 200, commerce.getAdminOrder(matched[0]))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/orders\/([^/]+)\/refund$/)
      if (method === 'POST' && matched) {
        const session = requireSession(request, response, ['superadmin'])
        if (!session) return
        const body = await readJson(request)
        sendJson(response, 202, await payments.initiateRefund(matched[0], body.reason, session.username))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/refunds\/([^/]+)\/refresh$/)
      if (method === 'POST' && matched) {
        const session = requireSession(request, response, ['superadmin'])
        if (!session) return
        sendJson(response, 200, await payments.refreshRefund(matched[0]))
        return
      }

      if (method === 'GET' && pathname === '/api/admin/reconciliations') {
        const session = requireSession(request, response, ['reviewer'])
        if (!session) return
        sendJson(response, 200, { items: payments.listReconciliations() })
        return
      }

      if (method === 'POST' && pathname === '/api/admin/jobs/run') {
        const session = requireSession(request, response, ['superadmin'])
        if (!session) return
        const body = await readJson(request)
        sendJson(response, 200, await jobs.runOnce({
          reconcile: Boolean(body.reconcile),
          reconciliationDate: body.reconciliationDate
        }))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/reconciliations\/(\d{4}-\d{2}-\d{2})$/)
      if (method === 'POST' && matched) {
        const session = requireSession(request, response, ['superadmin'])
        if (!session) return
        sendJson(response, 200, await payments.reconcile(matched[0]))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/deletion-requests\/([^/]+)\/complete$/)
      if (method === 'POST' && matched) {
        const session = requireSession(request, response, ['superadmin'])
        if (!session) return
        const body = await readJson(request)
        sendJson(response, 200, userManagement.completeDeletion(matched[0], session.username, body.note))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/scenes\/([^/]+)$/)
      if (method === 'PUT' && matched) {
        const session = requireSession(request, response, ['editor'])
        if (!session) return
        const body = await readJson(request)
        body.id = matched[0]
        sendJson(response, 200, store.saveScene(body, session.username))
        return
      }

      if (method === 'POST' && pathname === '/api/admin/scenes') {
        const session = requireSession(request, response, ['editor'])
        if (!session) return
        sendJson(response, 201, store.saveScene(await readJson(request), session.username))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/lessons\/([^/]+)$/)
      if (method === 'PUT' && matched) {
        const session = requireSession(request, response, ['editor'])
        if (!session) return
        const body = await readJson(request, 2 * 1024 * 1024)
        body.id = matched[0]
        sendJson(response, 200, store.saveLesson(body, session.username))
        return
      }

      if (method === 'POST' && pathname === '/api/admin/lessons') {
        const session = requireSession(request, response, ['editor'])
        if (!session) return
        sendJson(response, 201, store.saveLesson(await readJson(request, 2 * 1024 * 1024), session.username))
        return
      }

      matched = routeMatch(pathname, /^\/api\/admin\/lessons\/([^/]+)\/(submit|publish|unpublish)$/)
      if (method === 'POST' && matched) {
        const [lessonId, action] = matched
        const roles = action === 'submit' ? ['editor'] : ['reviewer']
        const session = requireSession(request, response, roles)
        if (!session) return
        const result = action === 'submit'
          ? store.submitLesson(lessonId, session.username)
          : action === 'publish'
            ? store.publishLesson(lessonId, session.username)
            : store.unpublishLesson(lessonId, session.username)
        sendJson(response, 200, result)
        return
      }

      if (method === 'POST' && pathname === '/api/admin/audio') {
        const session = requireSession(request, response, ['editor'])
        if (!session) return
        const multipart = parseMultipart(await readBody(request, 4 * 1024 * 1024), request.headers['content-type'])
        const file = multipart.files.find((item) => item.name === 'audio')
        const sentenceId = cleanId(multipart.fields.sentenceId)
        const kind = multipart.fields.kind === 'partner' ? 'partner' : 'target'
        if (!file || !sentenceId) throw Object.assign(new Error('音频文件和句子 ID 不能为空'), { statusCode: 400 })
        const extension = file.contentType.includes('wav') ? 'wav' : file.contentType.includes('mp4') ? 'm4a' : 'mp3'
        const filename = `${sentenceId}-${kind}.${extension}`
        fs.mkdirSync(audioDirectory, { recursive: true })
        fs.writeFileSync(path.join(audioDirectory, filename), file.data)
        store.audit(session.username, 'upload-audio', 'sentence', sentenceId, `${kind}:${filename}`)
        store.save()
        sendJson(response, 201, { assetPath: `/assets/audio/${filename}`, filename })
        return
      }

      if ((pathname === '/admin' || pathname === '/admin/') && method === 'GET') {
        if (pathname === '/admin') {
          response.writeHead(302, { Location: '/admin/' })
          response.end()
          return
        }
        if (serveStatic(response, adminDirectory, '/index.html')) return
      }
      if (method === 'GET' && pathname.startsWith('/admin/')) {
        const staticPath = pathname.slice('/admin'.length)
        if (serveStatic(response, adminDirectory, staticPath)) return
      }
      if (method === 'GET' && pathname.startsWith('/assets/audio/')) {
        const published = store.getPublished()
        if (assetAccess.requiresSignature(published, pathname) && !assetAccess.verify(pathname, url.searchParams.get('expires'), url.searchParams.get('signature'))) {
          sendJson(response, 403, { message: '音频访问链接无效或已过期', type: 'asset-access' })
          return
        }
        const staticPath = pathname.slice('/assets/audio'.length)
        if (serveStatic(response, audioDirectory, staticPath)) return
        if (serveStatic(response, bundledAudioDirectory, staticPath)) return
      }

      sendJson(response, 404, { message: '接口或页面不存在' })
    } catch (error) {
      if (pathname === '/api/evaluations') metrics.evaluationFailed += 1
      const statusCode = error.statusCode || 500
      if (statusCode >= 500) console.error('请求处理失败', error.message)
      if (pathname === '/api/payments/wechat/notify' || pathname === '/api/payments/wechat/refund-notify') {
        if (error.type === 'invalid-wechatpay-signature' || error.type === 'invalid-payment-notification') {
          operations.recordSecurityEvent('invalid-wechatpay-callback', clientAddress(request), error.type)
        }
        sendJson(response, statusCode, { code: 'FAIL', message: statusCode >= 500 ? '服务暂时不可用' : error.message })
        return
      }
      if (statusCode === 429 && error.details && error.details.retryAfter) {
        response.setHeader('Retry-After', String(error.details.retryAfter))
      }
      sendJson(response, statusCode, {
        message: statusCode >= 500 ? '服务暂时不可用' : error.message,
        type: error.type,
        details: error.details
      })
    }
  })

  server.once('close', () => {
    jobs.stop()
    database.close()
  })

  if (options.enableJobs === true || (options.enableJobs !== false && environment === 'production')) jobs.start()

  return { server, store, database, userAuth, learningSync, userManagement, commerce, payments, operations, jobs, metrics }
}

export function startServer(options = {}) {
  const environment = options.environment || process.env.NODE_ENV || 'development'
  const host = options.host || process.env.KAIKOU_HOST || '127.0.0.1'
  const port = Number(options.port || process.env.KAIKOU_PORT || 3100)
  const loopbackHosts = new Set(['127.0.0.1', 'localhost', '::1'])
  if (environment !== 'production' && !options.accounts && !process.env.KAIKOU_ADMIN_ACCOUNTS_JSON && !loopbackHosts.has(host)) {
    throw new Error('开发默认后台账号只能绑定回环地址；对外监听前请配置 KAIKOU_ADMIN_ACCOUNTS_JSON')
  }
  if (environment === 'production' && host === '127.0.0.1') {
    console.warn('生产模式当前只绑定回环地址；如需对外提供服务，请显式配置 KAIKOU_HOST。')
  }
  const application = createAppServer(options)
  return new Promise((resolve, reject) => {
    application.server.once('error', reject)
    application.server.listen(port, host, () => {
      const address = application.server.address()
      resolve(Object.assign(application, { host, port: address.port }))
    })
  })
}
