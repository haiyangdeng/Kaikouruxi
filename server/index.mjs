import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createAuth, hasRole, loadAccounts } from './lib/auth.mjs'
import { ContentStore, findLesson } from './lib/content-store.mjs'
import { parseMultipart, readBody, readJson, sendJson, sendText, serveStatic } from './lib/http-utils.mjs'
import { evaluateWithSelfHosted } from './lib/self-hosted-evaluation.mjs'
import { projectRoot, readCatalog } from '../scripts/content-utils.mjs'

const require = createRequire(import.meta.url)
const scoring = require('../miniprogram/utils/scoring')
const serverDirectory = path.dirname(fileURLToPath(import.meta.url))
const adminDirectory = path.join(projectRoot, 'admin')
const audioDirectory = path.join(projectRoot, 'miniprogram', 'assets', 'audio')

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
  return found.lesson.sentences.find((sentence) => sentence.id === sentenceId) || null
}

export function createAppServer(options = {}) {
  const storePath = options.storePath || process.env.KAIKOU_CONTENT_STORE_PATH || path.join(serverDirectory, 'data', 'runtime-store.json')
  const store = new ContentStore({ filePath: storePath, seedCatalog: options.seedCatalog || readCatalog() })
  const auth = createAuth(options.accounts || loadAccounts())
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

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    const pathname = url.pathname
    const method = request.method || 'GET'

    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('X-Frame-Options', 'DENY')
    response.setHeader('Referrer-Policy', 'no-referrer')

    try {
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(response, 200, {
          status: 'ok',
          contentVersion: store.getPublished().contentVersion,
          evaluationProvider: process.env.KAIKOU_EVALUATION_PROVIDER || 'mock',
          startedAt: metrics.startedAt
        })
        return
      }

      if (method === 'GET' && pathname === '/api/catalog') {
        sendJson(response, 200, store.getPublished())
        return
      }

      if (method === 'POST' && pathname === '/api/evaluations') {
        metrics.evaluationRequested += 1
        const body = await readBody(request, 3 * 1024 * 1024)
        const multipart = parseMultipart(body, request.headers['content-type'])
        const audio = multipart.files.find((file) => file.name === 'audio')
        const lessonId = cleanId(multipart.fields.lessonId)
        const sentenceId = cleanId(multipart.fields.sentenceId)
        const sentence = findPublishedSentence(store.getPublished(), lessonId, sentenceId)
        if (!audio || !audio.data.length) throw Object.assign(new Error('没有收到录音文件'), { statusCode: 400, type: 'invalid-audio' })
        if (!sentence) throw Object.assign(new Error('课程句子不存在或已下线'), { statusCode: 404, type: 'content' })
        let result
        if ((process.env.KAIKOU_EVALUATION_PROVIDER || 'mock') === 'self-hosted') {
          result = await evaluateWithSelfHosted({
            audio: audio.data,
            durationMs: Number(multipart.fields.durationMs) || 0,
            referenceText: sentence.target
          })
        } else {
          result = scoring.createMockEvaluation({
            sentenceId,
            target: sentence.target,
            durationMs: Number(multipart.fields.durationMs) || 0,
            attemptNumber: 1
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
        store.audit(result.session.username, 'login', 'session', result.session.token.slice(0, 8), '登录管理后台')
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
        store.audit(session.username, 'logout', 'session', session.token.slice(0, 8), '退出管理后台')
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

      let matched = routeMatch(pathname, /^\/api\/admin\/scenes\/([^/]+)$/)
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
        const staticPath = pathname.slice('/assets/audio'.length)
        if (serveStatic(response, audioDirectory, staticPath)) return
      }

      sendJson(response, 404, { message: '接口或页面不存在' })
    } catch (error) {
      if (pathname === '/api/evaluations') metrics.evaluationFailed += 1
      const statusCode = error.statusCode || 500
      if (statusCode >= 500) console.error('请求处理失败', error.message)
      sendJson(response, statusCode, {
        message: statusCode >= 500 ? '服务暂时不可用' : error.message,
        type: error.type,
        details: error.details
      })
    }
  })

  return { server, store, metrics }
}

export function startServer(options = {}) {
  const host = options.host || process.env.KAIKOU_HOST || '127.0.0.1'
  const port = Number(options.port || process.env.KAIKOU_PORT || 3100)
  if (process.env.NODE_ENV === 'production' && host === '127.0.0.1') {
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
