const test = require('node:test')
const assert = require('node:assert/strict')

test('小程序内置目录移除会员课程内容', async () => {
  const { createBundledCatalog } = await import('../scripts/content-utils.mjs')
  const source = {
    scenes: [{
      lessons: [
        { id: 'free', accessTier: 'free', keyChunks: ['free'], sentences: [{ id: 'free-1' }] },
        { id: 'paid', accessTier: 'premium', keyChunks: ['secret'], sentences: [{ id: 'paid-1', target: 'secret' }] }
      ]
    }]
  }
  const bundled = createBundledCatalog(source)
  assert.equal(bundled.scenes[0].lessons[0].sentences.length, 1)
  assert.equal(bundled.scenes[0].lessons[1].locked, true)
  assert.equal(bundled.scenes[0].lessons[1].sentenceCount, 1)
  assert.deepEqual(bundled.scenes[0].lessons[1].sentences, [])
  assert.deepEqual(bundled.scenes[0].lessons[1].keyChunks, [])
  assert.equal(source.scenes[0].lessons[1].sentences.length, 1)
})

test('会员音频使用可过期且不可伪造的短时签名', async () => {
  const { createAssetAccess } = await import('../server/lib/asset-access.mjs')
  const now = Date.parse('2026-08-30T10:00:00.000Z')
  const access = createAssetAccess({
    environment: 'test',
    secret: 'asset-test-secret-that-is-at-least-thirty-two-bytes',
    ttlSeconds: 600
  })
  const catalog = {
    scenes: [{ lessons: [{
      accessTier: 'premium',
      locked: false,
      sentences: [{ audioNormal: '/assets/audio/paid-target.m4a' }]
    }] }]
  }
  const signed = access.signPremiumCatalog(catalog, now)
  const url = new URL(signed.scenes[0].lessons[0].sentences[0].audioNormal, 'https://api.example.test')
  assert.equal(access.requiresSignature(catalog, url.pathname), true)
  assert.equal(access.requiresSignature(catalog, '/assets/audio/unpublished-file.m4a'), true)
  assert.equal(access.verify(url.pathname, url.searchParams.get('expires'), url.searchParams.get('signature'), now), true)
  assert.equal(access.verify(url.pathname, url.searchParams.get('expires'), 'forged', now), false)
  assert.equal(access.verify(url.pathname, url.searchParams.get('expires'), url.searchParams.get('signature'), now + 601000), false)
})

test('生产环境拒绝缺失的音频签名密钥', async () => {
  const { createAssetAccess } = await import('../server/lib/asset-access.mjs')
  assert.throws(() => createAssetAccess({ environment: 'production' }), /KAIKOU_ASSET_SIGNING_KEY/)
})
