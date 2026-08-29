import crypto from 'node:crypto'

const API_BASE_URL = 'https://api.mch.weixin.qq.com'

function paymentError(message, statusCode = 502, type = 'wechat-pay', details) {
  return Object.assign(new Error(message), { statusCode, type, details })
}

function required(value, name) {
  const normalized = String(value || '').trim()
  if (!normalized) throw new Error(`微信支付缺少配置：${name}`)
  return normalized
}

function headerValue(headers, name) {
  if (headers && typeof headers.get === 'function') return headers.get(name) || ''
  const key = Object.keys(headers || {}).find((item) => item.toLowerCase() === name.toLowerCase())
  const value = key ? headers[key] : ''
  return Array.isArray(value) ? value[0] : String(value || '')
}

function randomNonce() {
  return crypto.randomBytes(16).toString('hex')
}

function signature(privateKey, message) {
  return crypto.sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64')
}

export function verifyWechatpaySignature(options) {
  const timestamp = String(options.timestamp || '')
  const nonce = String(options.nonce || '')
  const body = Buffer.isBuffer(options.body) ? options.body.toString('utf8') : String(options.body || '')
  const encoded = String(options.signature || '')
  if (!timestamp || !nonce || !encoded || encoded.startsWith('WECHATPAY/SIGNTEST/')) return false
  return crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${timestamp}\n${nonce}\n${body}\n`),
    options.publicKey,
    Buffer.from(encoded, 'base64')
  )
}

export function decryptWechatpayResource(resource, apiV3Key) {
  if (!resource || resource.algorithm !== 'AEAD_AES_256_GCM') {
    throw paymentError('微信支付通知加密算法不受支持', 400, 'invalid-payment-notification')
  }
  const key = Buffer.from(String(apiV3Key || ''), 'utf8')
  if (key.length !== 32) throw new Error('微信支付 APIv3 密钥必须是 32 字节')
  const encrypted = Buffer.from(String(resource.ciphertext || ''), 'base64')
  if (encrypted.length < 17) throw paymentError('微信支付通知密文无效', 400, 'invalid-payment-notification')
  const tag = encrypted.subarray(encrypted.length - 16)
  const ciphertext = encrypted.subarray(0, encrypted.length - 16)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(String(resource.nonce || ''), 'utf8'))
  decipher.setAuthTag(tag)
  decipher.setAAD(Buffer.from(String(resource.associated_data || ''), 'utf8'))
  try {
    return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'))
  } catch (error) {
    throw paymentError('微信支付通知解密失败', 400, 'invalid-payment-notification')
  }
}

function cleanBillField(value) {
  return String(value || '').trim().replace(/^`/, '').replace(/`$/, '')
}

function parseCsvLine(line) {
  const values = []
  let current = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (character === ',' && !quoted) {
      values.push(cleanBillField(current))
      current = ''
    } else {
      current += character
    }
  }
  values.push(cleanBillField(current))
  return values
}

export function parseWechatTradeBill(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)
  const headerIndex = lines.findIndex((line) => line.includes('商户订单号') && line.includes('微信支付订单号'))
  if (headerIndex < 0) throw paymentError('微信支付账单缺少交易表头', 502, 'invalid-trade-bill')
  const headers = parseCsvLine(lines[headerIndex])
  const indexes = {
    outTradeNo: headers.indexOf('商户订单号'),
    transactionId: headers.indexOf('微信支付订单号'),
    state: headers.indexOf('交易状态'),
    amount: headers.indexOf('订单金额')
  }
  if (Object.values(indexes).some((index) => index < 0)) {
    throw paymentError('微信支付账单字段不完整', 502, 'invalid-trade-bill')
  }
  const rows = []
  for (const line of lines.slice(headerIndex + 1)) {
    if (line.startsWith('总交易单数') || line.startsWith('总交易额')) break
    const fields = parseCsvLine(line)
    const outTradeNo = fields[indexes.outTradeNo]
    if (!outTradeNo) continue
    const amountCents = Math.round(Number(fields[indexes.amount]) * 100)
    if (!Number.isSafeInteger(amountCents)) continue
    rows.push({
      outTradeNo,
      transactionId: fields[indexes.transactionId],
      state: fields[indexes.state],
      amountCents
    })
  }
  return rows
}

export class WechatPayAdapter {
  constructor(options = {}) {
    this.kind = 'wechat'
    this.appId = required(options.appId, 'KAIKOU_WECHAT_APP_ID')
    this.merchantId = required(options.merchantId, 'KAIKOU_WECHAT_PAY_MCH_ID')
    this.merchantSerial = required(options.merchantSerial, 'KAIKOU_WECHAT_PAY_CERT_SERIAL')
    this.privateKey = required(options.privateKey, 'KAIKOU_WECHAT_PAY_PRIVATE_KEY_PATH')
    this.platformPublicKeyId = required(options.platformPublicKeyId, 'KAIKOU_WECHAT_PAY_PUBLIC_KEY_ID')
    this.platformPublicKey = required(options.platformPublicKey, 'KAIKOU_WECHAT_PAY_PUBLIC_KEY_PATH')
    this.apiV3Key = required(options.apiV3Key, 'KAIKOU_WECHAT_PAY_API_V3_KEY')
    this.paymentNotifyUrl = required(options.paymentNotifyUrl, 'KAIKOU_WECHAT_PAY_NOTIFY_URL')
    this.refundNotifyUrl = required(options.refundNotifyUrl, 'KAIKOU_WECHAT_PAY_REFUND_NOTIFY_URL')
    this.fetch = options.fetch || globalThis.fetch
    this.baseUrl = options.baseUrl || API_BASE_URL
    if (Buffer.byteLength(this.apiV3Key) !== 32) throw new Error('微信支付 APIv3 密钥必须是 32 字节')
    if (typeof this.fetch !== 'function') throw new Error('当前运行环境不支持微信支付网络请求')
  }

  authorization(method, requestTarget, body = '') {
    const timestamp = String(Math.floor(Date.now() / 1000))
    const nonce = randomNonce()
    const signed = signature(this.privateKey, `${method}\n${requestTarget}\n${timestamp}\n${nonce}\n${body}\n`)
    return `WECHATPAY2-SHA256-RSA2048 mchid="${this.merchantId}",nonce_str="${nonce}",signature="${signed}",timestamp="${timestamp}",serial_no="${this.merchantSerial}"`
  }

  verifyResponse(headers, body) {
    const serial = headerValue(headers, 'Wechatpay-Serial')
    if (serial !== this.platformPublicKeyId) {
      throw paymentError('微信支付应答公钥标识不匹配', 502, 'invalid-wechatpay-signature')
    }
    const valid = verifyWechatpaySignature({
      timestamp: headerValue(headers, 'Wechatpay-Timestamp'),
      nonce: headerValue(headers, 'Wechatpay-Nonce'),
      signature: headerValue(headers, 'Wechatpay-Signature'),
      body,
      publicKey: this.platformPublicKey
    })
    if (!valid) throw paymentError('微信支付应答验签失败', 502, 'invalid-wechatpay-signature')
  }

  async request(method, requestTarget, payload, options = {}) {
    const body = payload === undefined ? '' : JSON.stringify(payload)
    const response = await this.fetch(new URL(requestTarget, this.baseUrl), {
      method,
      headers: {
        Accept: options.accept || 'application/json',
        Authorization: this.authorization(method, requestTarget, body),
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body || undefined
    })
    const rawBody = Buffer.from(await response.arrayBuffer())
    if (options.verifyResponse !== false) this.verifyResponse(response.headers, rawBody)
    if (!response.ok) {
      let details
      try {
        const parsed = JSON.parse(rawBody.toString('utf8'))
        details = { code: parsed.code, message: parsed.message }
      } catch (error) {
        details = { status: response.status }
      }
      throw paymentError('微信支付接口请求失败', 502, 'wechat-pay-response', details)
    }
    if (options.text) return rawBody.toString('utf8')
    if (!rawBody.length) return {}
    try {
      return JSON.parse(rawBody.toString('utf8'))
    } catch (error) {
      throw paymentError('微信支付应答 JSON 无效', 502, 'invalid-wechatpay-response')
    }
  }

  async createPayment({ order, openId, clientIp }) {
    const sceneInfo = clientIp && clientIp !== 'unknown' ? { payer_client_ip: clientIp.replace(/^::ffff:/, '') } : undefined
    const result = await this.request('POST', '/v3/pay/transactions/jsapi', {
      appid: this.appId,
      mchid: this.merchantId,
      description: order.productName.slice(0, 127),
      out_trade_no: order.outTradeNo,
      notify_url: this.paymentNotifyUrl,
      amount: { total: order.priceCents, currency: 'CNY' },
      payer: { openid: openId },
      attach: order.id,
      ...(sceneInfo ? { scene_info: sceneInfo } : {})
    })
    if (!result.prepay_id) throw paymentError('微信支付未返回预支付标识')
    return { prepayId: result.prepay_id }
  }

  buildPaymentParameters(prepayId) {
    const timeStamp = String(Math.floor(Date.now() / 1000))
    const nonceStr = randomNonce()
    const packageValue = `prepay_id=${prepayId}`
    return {
      timeStamp,
      nonceStr,
      package: packageValue,
      signType: 'RSA',
      paySign: signature(this.privateKey, `${this.appId}\n${timeStamp}\n${nonceStr}\n${packageValue}\n`)
    }
  }

  queryOrder(outTradeNo) {
    const encoded = encodeURIComponent(outTradeNo)
    return this.request('GET', `/v3/pay/transactions/out-trade-no/${encoded}?mchid=${encodeURIComponent(this.merchantId)}`)
  }

  closeOrder(outTradeNo) {
    return this.request('POST', `/v3/pay/transactions/out-trade-no/${encodeURIComponent(outTradeNo)}/close`, {
      mchid: this.merchantId
    })
  }

  createRefund({ refund, order }) {
    return this.request('POST', '/v3/refund/domestic/refunds', {
      out_trade_no: order.outTradeNo,
      out_refund_no: refund.outRefundNo,
      reason: refund.reason || '管理员退款',
      notify_url: this.refundNotifyUrl,
      amount: {
        refund: refund.amountCents,
        total: order.priceCents,
        currency: 'CNY'
      }
    })
  }

  queryRefund(outRefundNo) {
    return this.request('GET', `/v3/refund/domestic/refunds/${encodeURIComponent(outRefundNo)}`)
  }

  verifyNotification(rawBody, headers) {
    const timestamp = headerValue(headers, 'Wechatpay-Timestamp')
    const timestampNumber = Number(timestamp)
    if (!Number.isSafeInteger(timestampNumber) || Math.abs(Date.now() / 1000 - timestampNumber) > 300) {
      throw paymentError('微信支付通知时间戳无效', 401, 'invalid-wechatpay-signature')
    }
    const serial = headerValue(headers, 'Wechatpay-Serial')
    if (serial !== this.platformPublicKeyId) {
      throw paymentError('微信支付通知公钥标识不匹配', 401, 'invalid-wechatpay-signature')
    }
    if (!verifyWechatpaySignature({
      timestamp,
      nonce: headerValue(headers, 'Wechatpay-Nonce'),
      signature: headerValue(headers, 'Wechatpay-Signature'),
      body: rawBody,
      publicKey: this.platformPublicKey
    })) {
      throw paymentError('微信支付通知验签失败', 401, 'invalid-wechatpay-signature')
    }
    let envelope
    try {
      envelope = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody))
    } catch (error) {
      throw paymentError('微信支付通知 JSON 无效', 400, 'invalid-payment-notification')
    }
    return { envelope, resource: decryptWechatpayResource(envelope.resource, this.apiV3Key) }
  }

  async getTradeBill(reconciliationDate) {
    const query = new URLSearchParams({ bill_date: reconciliationDate, bill_type: 'ALL' })
    const metadata = await this.request('GET', `/v3/bill/tradebill?${query}`)
    if (!metadata.download_url) throw paymentError('微信支付未返回账单下载地址')
    const url = new URL(metadata.download_url)
    const requestTarget = `${url.pathname}${url.search}`
    const text = await this.request('GET', requestTarget, undefined, { text: true, verifyResponse: false, accept: 'text/plain' })
    const hashAlgorithm = String(metadata.hash_type || '').toLowerCase().replace('-', '')
    if (!['sha1', 'sha256'].includes(hashAlgorithm)) throw paymentError('微信支付账单哈希算法不受支持')
    const actualHash = crypto.createHash(hashAlgorithm).update(text).digest('hex')
    if (actualHash.toLowerCase() !== String(metadata.hash_value || '').toLowerCase()) {
      throw paymentError('微信支付账单完整性校验失败')
    }
    return parseWechatTradeBill(text)
  }
}

export function createWechatPayAdapter(options) {
  return new WechatPayAdapter(options)
}
