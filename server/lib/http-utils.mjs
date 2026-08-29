import fs from 'node:fs'
import path from 'node:path'

export function sendJson(response, statusCode, payload) {
  const body = JSON.stringify(payload)
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  })
  response.end(body)
}

export function sendText(response, statusCode, body, contentType = 'text/plain; charset=utf-8') {
  response.writeHead(statusCode, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body)
  })
  response.end(body)
}

export function readBody(request, maximumBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    request.on('data', (chunk) => {
      total += chunk.length
      if (total > maximumBytes) {
        reject(Object.assign(new Error('请求内容过大'), { statusCode: 413 }))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks)))
    request.on('error', reject)
  })
}

export async function readJson(request, maximumBytes) {
  const body = await readBody(request, maximumBytes)
  if (!body.length) return {}
  try {
    return JSON.parse(body.toString('utf8'))
  } catch (error) {
    throw Object.assign(new Error('请求 JSON 无效'), { statusCode: 400 })
  }
}

export function parseMultipart(buffer, contentType) {
  const boundaryMatch = String(contentType || '').match(/boundary=(?:"([^"]+)"|([^;]+))/i)
  if (!boundaryMatch) throw Object.assign(new Error('缺少 multipart boundary'), { statusCode: 400 })
  const boundary = Buffer.from(`--${boundaryMatch[1] || boundaryMatch[2]}`)
  const fields = {}
  const files = []
  let cursor = 0

  while (cursor < buffer.length) {
    const boundaryStart = buffer.indexOf(boundary, cursor)
    if (boundaryStart < 0) break
    let partStart = boundaryStart + boundary.length
    if (buffer.slice(partStart, partStart + 2).equals(Buffer.from('--'))) break
    if (buffer.slice(partStart, partStart + 2).equals(Buffer.from('\r\n'))) partStart += 2
    const headerEnd = buffer.indexOf(Buffer.from('\r\n\r\n'), partStart)
    if (headerEnd < 0) break
    const nextBoundary = buffer.indexOf(boundary, headerEnd + 4)
    if (nextBoundary < 0) break
    const headerText = buffer.slice(partStart, headerEnd).toString('utf8')
    let dataEnd = nextBoundary
    if (buffer.slice(dataEnd - 2, dataEnd).equals(Buffer.from('\r\n'))) dataEnd -= 2
    const data = buffer.slice(headerEnd + 4, dataEnd)
    const disposition = headerText.match(/content-disposition:\s*form-data;\s*name="([^"]+)"(?:;\s*filename="([^"]*)")?/i)
    if (disposition) {
      const name = disposition[1]
      const filename = disposition[2]
      if (filename !== undefined) {
        const type = (headerText.match(/content-type:\s*([^\r\n]+)/i) || [])[1] || 'application/octet-stream'
        files.push({ name, filename, contentType: type.trim(), data })
      } else {
        fields[name] = data.toString('utf8')
      }
    }
    cursor = nextBoundary
  }
  return { fields, files }
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4'
}

export function serveStatic(response, root, requestPath) {
  const decoded = decodeURIComponent(requestPath)
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
  const resolved = path.resolve(root, relative)
  if (!resolved.startsWith(path.resolve(root) + path.sep) && resolved !== path.resolve(root)) return false
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return false
  const body = fs.readFileSync(resolved)
  response.writeHead(200, {
    'Content-Type': mimeTypes[path.extname(resolved).toLowerCase()] || 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': 'no-cache'
  })
  response.end(body)
  return true
}

