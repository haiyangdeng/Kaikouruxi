# 「开口入戏」二期技术设计

| 项目 | 内容 |
| --- | --- |
| 版本 | v2.0-draft |
| 状态 | 执行基线 |
| 对应 PRD | PRD-v2 |
| 更新时间 | 2026-08-29 |

## 1. 架构决策

二期继续使用一个 Node API、一个管理后台和一个微信小程序。Vosk 识别进程因运行时不同继续作为内部 Worker；不新增业务微服务。

生产环境当前为单应用实例、Docker 持久卷和 192MB 应用内存限制。业务数据库采用 SQLite WAL：它提供本期所需事务和唯一约束，不需要单独维护数据库进程。数据库文件位于 `/data/kaikou.sqlite`，应用启动时按序执行迁移。未来出现多应用实例或持续写入瓶颈时，再通过仓储接口迁移 PostgreSQL。

```text
微信小程序 ─────── HTTPS ─────── Node API ───── SQLite /data/kaikou.sqlite
   │                                  │
   │ wx.login                         ├── 微信登录 code2Session
   │ requestPayment                   ├── 微信支付 API v3
   │                                  └── Vosk speech-worker（内网）
   │
管理后台 ───────── HTTPS ─────────────┘
```

## 2. 模块边界

```text
server/
├── db/             数据库连接、迁移、事务和仓储
├── auth/           管理员认证、微信用户认证和会话
├── learning/       进度、练习、收藏、设置和同步
├── users/          用户状态、隐私同意和删除流程
├── commerce/       商品、订单、权益和退款
├── payments/       mock 与 wechat-v3 支付适配器
├── jobs/           查单补偿、对账、清理和备份
└── ops/            健康检查、备份、清理、安全事件和告警
```

HTTP 路由可以继续集中注册，但领域规则必须位于模块内并可独立测试，不能写进页面或路由分支。

## 3. 数据库

### 3.1 运行参数

- `journal_mode=WAL`
- `foreign_keys=ON`
- `busy_timeout=5000`
- `synchronous=FULL`（支付和权益事务）
- 所有时间以 UTC ISO 字符串或 Unix 毫秒保存，接口返回 ISO 8601。
- 金额使用整数分，禁止浮点数。

### 3.2 核心表

| 表 | 关键字段与约束 |
| --- | --- |
| schema_migrations | version PK、applied_at |
| app_documents | key PK、version、payload_json、updated_at；承接现有内容状态 |
| admin_audit_logs | id PK、actor、action、object_type、object_id、summary、created_at |
| users | id PK、wechat_id_hash UNIQUE、wechat_id_ciphertext、status、created_at、last_active_at、deleted_at |
| user_sessions | id PK、user_id FK、token_hash UNIQUE、expires_at、revoked_at |
| user_profiles | user_id PK/FK、level、auto_play、playback_rate、updated_at |
| user_consents | id PK、user_id FK、type、document_version、state、occurred_at |
| lesson_progress | user_id + lesson_id PK、阶段、位置、完成/角色对话状态、时间戳 |
| attempts | id PK、user_id FK、lesson_id、sentence_id、stage、各维分数、provider、created_at |
| progress_sentences | user_id + lesson_id + sentence_id + kind PK；记录 attempted/skipped 集合 |
| favorites | user_id + sentence_id PK、active、updated_at |
| daily_activities | user_id + activity_date PK、valid_attempts、completed_lessons |
| sync_operations | user_id + operation_id PK、processed_at；同步幂等 |
| products | id PK、name、price_cents、duration_days、entitlement_code、status、timestamps |
| orders | id PK、out_trade_no UNIQUE、user_id FK、商品快照、金额、status、timestamps |
| payment_transactions | id PK、order_id FK、provider_transaction_id UNIQUE、状态、原始通知 ID、timestamps |
| entitlements | id PK、user_id FK、code、source_order_id UNIQUE、starts_at、ends_at、status |
| refunds | id PK、out_refund_no UNIQUE、order_id FK、金额、status、provider_refund_id、timestamps |
| payment_notifications | notification_id PK、event_type、processed_at、result |
| reconciliation_runs | id PK、date UNIQUE、provider_total、local_total、difference_count、status |
| data_deletion_requests | id PK、user_id FK、status、requested_at、processed_at、note |

### 3.3 内容状态迁移

首次启动数据库时：

1. 若存在旧 `runtime-store.json`，校验后导入 `app_documents.content-store`。
2. 若旧文件不存在，从 `content/catalog.json` 构造初始发布与草稿状态。
3. 数据库事务提交后，将旧文件重命名为带时间戳的 `.migrated` 备份。
4. 导入失败时回滚数据库，不修改旧文件。

内容后台继续通过 `ContentStore` 接口工作，底层持久化从文件替换为数据库文档事务，降低一次性重写风险。

## 4. 用户认证

### 4.1 正式流程

1. 小程序调用 `wx.login` 获取一次性 code。
2. `POST /api/auth/wechat` 将 code 发送给 API。
3. API 调用微信 `code2Session`，取得 OpenID。
4. 使用 `HMAC-SHA256(identity_lookup_key, openid)` 查找用户。
5. OpenID 使用 AES-256-GCM 加密后保存，用于后续 JSAPI 支付 payer 字段。
6. 生成随机会话令牌，只在数据库保存 SHA-256 摘要。
7. 返回令牌、到期时间、用户摘要和同步游标。

`session_key` 只在本次服务端请求内使用，不保存、不返回前端。

### 4.2 本地测试流程

非生产环境可启用 `mock` 登录适配器，用稳定的 `developerUserId` 生成隔离用户。生产环境禁止启动 mock 登录。

### 4.3 会话

- 默认有效期 30 天；过期后通过 `wx.login` 自动建立新会话。
- 客户端只保存在微信安全本地存储，不写日志。
- 禁用或删除用户时撤销其全部会话。
- 管理员会话与小程序用户会话使用不同鉴权中间件。

## 5. 学习同步

### 5.1 API

```text
POST /api/auth/wechat
POST /api/auth/logout
GET  /api/me
POST /api/me/sync
POST /api/me/deletion-requests
```

同步请求包含客户端 ID、操作批次 ID、上次游标和规范化操作列表。服务端在一个事务中：

1. 以 `(user_id, operation_id)` 去重整个批次。
2. 对尝试记录使用客户端 UUID 去重。
3. 对收藏和设置使用 `updated_at` 最后写入优先。
4. 对 attempted/skipped 句子集合做并集。
5. 完课状态只允许从未完成变为完成。
6. 返回新游标和受影响记录的服务端快照。

客户端收到成功响应后才能删除待同步操作。一期数据迁移使用相同协议，因此可以安全重试。

## 6. 用户后台

```text
GET  /api/admin/users
GET  /api/admin/users/:id
POST /api/admin/users/:id/disable
POST /api/admin/users/:id/restore
GET  /api/admin/deletion-requests
POST /api/admin/deletion-requests/:id/complete
```

- 列表只返回运营所需聚合字段，不返回 OpenID 密文、令牌或识别全文。
- 用户详情不提供原始录音入口。
- 禁用、恢复和删除处理必须写审计日志。
- 删除处理事务中删除学习表、撤销会话、清空身份字段；订单和退款按账务要求去标识化保留。

## 7. 商品、订单与权益

### 7.1 API

```text
GET  /api/products
GET  /api/me/entitlements
POST /api/orders
GET  /api/orders/:id
POST /api/orders/:id/refresh

GET  /api/admin/products
POST /api/admin/products
PUT  /api/admin/products/:id
GET  /api/admin/orders
GET  /api/admin/orders/:id
POST /api/admin/orders/:id/refunds
```

### 7.2 下单

- 客户端只提交 `productId`；服务端读取商品并保存名称、价格、期限和权益代码快照。
- 商户订单号由服务端生成并唯一约束。
- 同一用户和商品的短时间重复点击使用幂等键返回原待支付订单。
- 下单接口不接受客户端金额。

### 7.3 权益发放

订单确认支付成功后，在同一数据库事务内：

1. 将订单从 pending 原子更新为 paid。
2. 插入唯一支付交易记录。
3. 读取用户同代码的当前有效权益结束时间。
4. 创建以订单为唯一来源的新权益区间。
5. 写审计日志和业务事件。

`source_order_id` 唯一约束与订单状态条件更新共同保证重复通知不会重复发放。

## 8. 微信支付适配器

统一接口：

```text
createOrder(order, payerOpenId)
queryOrder(outTradeNo)
verifyAndDecryptNotification(headers, body)
createRefund(order, refund)
queryRefund(outRefundNo)
downloadBill(date)
```

实现两个适配器：

- `mock`：自动化测试和无商户密钥开发。
- `wechat-v3`：正式 API v3，使用 RSA-SHA256 请求签名、微信支付公钥验签和 AES-256-GCM 通知解密。

支付通知处理顺序：先读取原始请求体、验签、解密、校验 AppID/商户号/金额，再开启数据库事务。未知订单或金额不符只记录安全事件，不变更订单与权益。

小程序 `requestPayment` 的成功回调只触发 `GET /api/orders/:id` 或 refresh，不直接改变订单。

## 9. 定时任务

单实例进程内使用带数据库租约的定时任务，避免重启重复执行：

- 每 5 分钟查询超过 2 分钟仍为 pending 的订单，最多补偿至订单关闭。
- 每 5 分钟查询 refunding 退款。
- 每日执行前一日对账。
- 每日生成数据库一致性备份并上传到异机目标；每月按运维清单人工恢复到新文件验证。
- 清理过期会话和超过保留期的幂等记录。

任务失败写结构化日志并触发配置的 Webhook 告警。没有配置告警目标时，生产健康检查显示 degraded。

## 10. 部署与配置

新增服务端配置均通过环境变量注入：

```text
KAIKOU_DATABASE_PATH=/data/kaikou.sqlite
KAIKOU_WECHAT_APP_ID=
KAIKOU_WECHAT_APP_SECRET=
KAIKOU_USER_IDENTITY_LOOKUP_KEY=
KAIKOU_USER_IDENTITY_ENCRYPTION_KEY=
KAIKOU_ASSET_SIGNING_KEY=
KAIKOU_USER_SESSION_TTL_DAYS=30
KAIKOU_AUDIO_DIRECTORY=/data/audio
KAIKOU_PAYMENT_PROVIDER=disabled|mock|wechat-v3
KAIKOU_WECHAT_PAY_MCH_ID=
KAIKOU_WECHAT_PAY_API_V3_KEY=
KAIKOU_WECHAT_PAY_PRIVATE_KEY_PATH=
KAIKOU_WECHAT_PAY_CERT_SERIAL=
KAIKOU_WECHAT_PAY_PUBLIC_KEY_PATH=
KAIKOU_WECHAT_PAY_PUBLIC_KEY_ID=
KAIKOU_WECHAT_PAY_NOTIFY_URL=
KAIKOU_WECHAT_PAY_REFUND_NOTIFY_URL=
KAIKOU_ALERT_WEBHOOK_URL=
KAIKOU_ALERT_WEBHOOK_TOKEN=
KAIKOU_BACKUP_DIRECTORY=/data/backups
KAIKOU_BACKUP_UPLOAD_URL=
KAIKOU_BACKUP_UPLOAD_TOKEN=
```

生产环境缺少身份加密密钥时拒绝启动。未开通付费时显式使用 `disabled`，免费课程仍可用；一旦选择 `wechat-v3`，支付配置不完整会拒绝启动，避免带着半套支付配置运行。

## 11. 测试策略

1. 数据库迁移：空库、旧 JSON、重复启动、损坏输入和回滚。
2. 认证：微信成功/失败、令牌过期、撤销、禁用用户和生产禁用 mock。
3. 同步：重复批次、离线冲突、收藏取消、完课单向状态和一期迁移。
4. 权限：用户不能调用后台接口；编辑不能退款；后台不能获得身份密文。
5. 商业：价格快照、重复下单、状态机非法跳转、权益顺延。
6. 支付：签名、通知解密、金额不符、未知订单、重复通知和查单补偿。
7. 退款：重复申请、通知丢失、权益撤回和已过期权益。
8. 对账：一致、微信多单、本地多单和金额差异。
9. 小程序：登录、离线练习、重连同步、购买取消、支付成功和订单恢复。
10. 灰度：一期本地数据保留；生产远程内容不可用时显示可重试错误，不用可能过期的内置目录绕过访问级别。

## 12. 实施顺序

1. 文档、数据库和旧内容迁移。
2. 用户身份、会话和学习同步。
3. 后台用户管理。
4. 商品、订单和权益。
5. 微信支付、退款、补偿和对账。
6. 小程序与后台页面。
7. 安全、迁移、真机实付和灰度发布。

任何阶段不得用前端状态代替服务端事实，也不得为了演示在生产环境自动回退到模拟登录、模拟支付或模拟评分。
