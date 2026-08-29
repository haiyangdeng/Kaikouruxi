# 二期部署与开通手册

本文面向一人维护，目标是先安全上线免费服务，再在主体、微信支付和客服准备完成后打开付费，不要求新增常驻人员。

## 1. 上线顺序

1. 先以 `KAIKOU_PAYMENT_PROVIDER=disabled` 部署。登录、同步、免费课程和后台均可使用，购买接口会明确返回“支付未配置”。
2. 完成小程序认证主体、微信支付商户号、经营者信息、隐私指引、客服和退款规则。
3. 在正式环境做一笔最小金额实付、主动查单、全额退款和次日对账。
4. 验收全部通过后，把正式会员商品从 `draft` 切为 `active`。

## 2. 服务器文件

- 数据库：`/data/kaikou.sqlite`
- 本机备份：`/data/backups/`
- 后台上传音频：`/data/audio/`（与小程序源码目录分离）
- 微信支付商户私钥：建议 `/data/secrets/apiclient_key.pem`，权限 `0600`
- 微信支付公钥：建议 `/data/secrets/wechatpay_public_key.pem`
- 所有密钥只放服务器 `.env` 或密钥文件，不进入 Git、镜像和小程序包。

## 3. 必需配置

复制 [.env.example](../.env.example)，至少配置：

```text
NODE_ENV=production
KAIKOU_DATABASE_PATH=/data/kaikou.sqlite
KAIKOU_BACKUP_DIRECTORY=/data/backups
KAIKOU_AUDIO_DIRECTORY=/data/audio
KAIKOU_WECHAT_LOGIN_PROVIDER=wechat
KAIKOU_WECHAT_APP_ID=...
KAIKOU_WECHAT_APP_SECRET=...
KAIKOU_USER_IDENTITY_LOOKUP_KEY=...
KAIKOU_USER_IDENTITY_ENCRYPTION_KEY=...
KAIKOU_ASSET_SIGNING_KEY=...
KAIKOU_ADMIN_ACCOUNTS_JSON=...
KAIKOU_ALERT_WEBHOOK_URL=https://...
KAIKOU_PAYMENT_PROVIDER=disabled
```

生成身份密钥：

```bash
node -e "const c=require('node:crypto');console.log('lookup='+c.randomBytes(32).toString('base64url'));console.log('encryption='+c.randomBytes(32).toString('base64'));console.log('asset='+c.randomBytes(32).toString('base64url'))"
```

生成后台密码哈希（每个账号分别执行）：

```bash
node -e "const c=require('node:crypto');const s=c.randomBytes(16).toString('hex');console.log(s+':'+c.scryptSync(process.argv[1],s,64).toString('hex'))" '替换为强密码'
```

至少保留编辑、审核两个分权账号；超级管理员只用于商品、退款、删除申请和对账。

## 4. 开通微信支付

正式支付使用普通商户 JSAPI/小程序支付：

```text
KAIKOU_PAYMENT_PROVIDER=wechat-v3
KAIKOU_WECHAT_PAY_MCH_ID=...
KAIKOU_WECHAT_PAY_CERT_SERIAL=...
KAIKOU_WECHAT_PAY_PRIVATE_KEY_PATH=/data/secrets/apiclient_key.pem
KAIKOU_WECHAT_PAY_PUBLIC_KEY_ID=PUB_KEY_ID_...
KAIKOU_WECHAT_PAY_PUBLIC_KEY_PATH=/data/secrets/wechatpay_public_key.pem
KAIKOU_WECHAT_PAY_API_V3_KEY=32字节密钥
KAIKOU_WECHAT_PAY_NOTIFY_URL=https://api.kaikouruxi.top/api/payments/wechat/notify
KAIKOU_WECHAT_PAY_REFUND_NOTIFY_URL=https://api.kaikouruxi.top/api/payments/wechat/refund-notify
```

代码遵循当前微信支付官方流程：小程序支付完成后由服务端回调或主动查单确认，不相信前端成功回调；退款申请受理后仍以退款通知或查询结果为准。[小程序支付开发指引](https://pay.wechatpay.cn/doc/v3/merchant/4012791911)、[退款申请文档](https://pay.wechatpay.cn/doc/v3/merchant/4012791903)。

明确执行：

```bash
chmod 600 /data/secrets/apiclient_key.pem
npm run check:production
docker compose config
docker compose up -d --build
```

选择 `wechat-v3` 后配置不完整会拒绝启动，避免误回退模拟支付。未准备好时应显式保持 `disabled`。

## 5. 网关与小程序配置

`deploy/Caddyfile` 已开放小程序所需的认证、学习、商品、订单、支付回调、评测和音频路径；后台域名仍只开放 `/admin/*` 与 `/api/admin/*`。

生产版 `miniprogram/config.local.js`：

```js
module.exports = {
  apiBaseUrl: 'https://api.kaikouruxi.top',
  contentSource: 'remote-first',
  allowBundledFallback: false,
  evaluationMode: 'remote',
  authMode: 'wechat',
  isDevelopment: false,
  operatorName: '认证主体全称',
  agreementEffectiveDate: 'YYYY-MM-DD'
}
```

把 API 域名加入小程序 request/uploadFile/downloadFile 合法域名；支付回调域名必须公网 HTTPS 可达。

发布小程序前必须执行 `npm run sync:content`。脚本只把免费课程完整写入内置目录，会员课程仅保留锁定状态和简介，不写入目标句与核心表达；会员音频应通过后台上传并由服务端短时签名访问。已经随旧版本免费发布过的内容无法从用户设备远程收回，如需转为付费，应先发布不再内置该内容的新小程序版本，确认覆盖率后再切换访问级别；更稳妥的做法是新增会员课程，不把旧免费课程直接改为付费。

## 6. 发布前验收

```bash
npm run check
npm test
npm run check:production
curl --fail https://api.kaikouruxi.top/api/health
```

健康检查必须是 `status=ok` 且 `issues=[]`。然后依次验证：

- 新微信账号登录，两台设备同步同一学习进度。
- 免费课程无需会员；会员课程匿名与无权益账号无法获取句子、无法评测。
- 真实支付只发放一次权益；取消支付后可从订单继续。
- 后台全额退款后订单、退款、权益一致。
- 次日 10 点后对账为 `matched`；若为 `difference`，不自动改账。
- 告警 Webhook 实际收到一条测试消息；异机备份可下载并恢复到新文件。

没有正式商户凭据时，禁止把模拟支付结果当作上线验收。

## 7. 回滚

1. 后台先把会员商品改为 `inactive`。
2. 若支付异常，把 `KAIKOU_PAYMENT_PROVIDER` 改为 `disabled` 并重启；已支付订单、权益和退款数据不删除。
3. 回滚应用镜像时不得回滚数据库文件。数据库迁移只向前执行。
4. 数据损坏时按 [运维手册](OPERATIONS-v2.md) 从备份恢复到新路径，校验后再切换环境变量。
