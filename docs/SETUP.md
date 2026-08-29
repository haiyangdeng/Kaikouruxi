# 「开口入戏」环境接入与验收

本文区分本地内测环境和正式发布环境。当前仓库不需要语音云账号；正式评分由服务器自托管，真机预览和上线仍需完成微信与域名配置。

## 1. 本地内测

要求：Node.js 22+、微信开发者工具。

```bash
npm install
npm run check
npm test
npm run dev
```

管理后台：<http://127.0.0.1:3100/admin/>

另开终端执行：

```bash
npm run open:wechat
npm run test:wechat
```

小程序默认使用包内课程快照和明确标注的“开发模拟评分”。API 未启动时课程浏览仍可工作。

## 2. 微信小程序配置

1. 在微信开发者工具登录开发者账号。
2. 核对 `project.config.json` 中配置的是当前项目的正式 AppID。
3. 如果开发者工具遗留了不可用的本地代理，先在“设置 → 代理”中关闭或改正。
4. 在微信公众平台配置已备案的 HTTPS 请求域名；正式环境不能使用 `127.0.0.1` 或 HTTP。
5. 复制 `miniprogram/config.example.js` 为 `miniprogram/config.local.js`，修改为正式 API 地址并设置 `evaluationMode: 'remote'`。
6. 在公众平台补齐录音权限对应的隐私保护指引，完成真机授权拒绝、系统打断、弱网和超时测试。

`config.local.js` 只能包含前端可公开的配置。

## 3. 自托管口语评分配置

正式模式由两个内部服务组成：Node API 接收录音，`speech-worker` 使用 Vosk 小型英文模型离线转写。Node 根据目标词匹配、完整度、语速和停顿生成解释性分数。它不调用第三方语音 API、不产生按次费用，也不等同于专业音素评分。

生产服务器执行：

```bash
./scripts/deploy-self-hosted-evaluation.sh
```

本地部署脚本通过 SSH 上传代码，然后在服务器调用 `configure-self-hosted-evaluation.sh`。它会设置 `KAIKOU_EVALUATION_PROVIDER=self-hosted`，删除旧腾讯云变量并构建两个服务。识别模型约 40MB，仅存在服务端镜像中。

不使用脚本时，至少设置：

```bash
KAIKOU_EVALUATION_PROVIDER=self-hosted
```

`speech-worker` 不暴露公网端口，录音在内存中完成转写后释放。上线前仍需收集获得同意的真人测试样本，用来校准规则阈值和文案。

### 一键部署

macOS 可在 Finder 中双击项目根目录的 `一键部署.command`。它只会在终端中提示一次服务器密码，然后完成代码上传、容器构建和重启；不需要安装宝塔。

命令行等价方式：

```bash
./scripts/deploy-self-hosted-evaluation.sh
```

## 4. 可视化管理后台

为 `admin.kaikouruxi.top` 添加一条指向 `121.199.75.201` 的 A 记录。ICP备案生效且部署完成后，浏览器直接访问：

```text
https://admin.kaikouruxi.top/admin/
```

Caddy 自动申请 HTTPS 证书，并且只向该域名开放 `/admin/*` 和 `/api/admin/*`。后台要求生产账号登录、连续失败会暂时限制来源 IP，页面禁止搜索引擎索引和缓存。不要使用本地开发账号；生产账号由服务器 `.env` 中的 `KAIKOU_ADMIN_ACCOUNTS_JSON` 提供。

## 5. 管理后台生产配置

本地账号仅在非生产环境使用。生产环境设置 `NODE_ENV=production` 后，必须提供 `KAIKOU_ADMIN_ACCOUNTS_JSON`，否则服务会拒绝启动。账号至少应拆分为编辑和审核两种角色，密码使用 scrypt 哈希，不存明文。

生成单个密码哈希的示例：

```bash
node -e "const c=require('node:crypto');const s=c.randomBytes(16).toString('hex');console.log(s+':'+c.scryptSync(process.argv[1],s,64).toString('hex'))" '替换为强密码'
```

完整变量模板见仓库根目录 `.env.example`。Node 不会自动加载该文件；部署时应由云平台密钥管理或进程管理器注入。

## 6. 发布前验收清单

- 正式 AppID 下预览、真机录音、播放和微信审核均通过。
- API 使用 HTTPS，域名白名单、证书、限流、日志和告警已配置。
- 真实评测失败时只显示无评分降级，不伪装为成功。
- 开发 TTS 音频已替换为具有商业使用权的音频，并留存授权记录。
- 内容库和音频迁移至带备份的数据库与对象存储。
- 隐私保护指引、录音处理与删除策略、客服入口已就绪；未使用第三方语音处理时不要在共享清单中虚构服务商。
- 管理后台只允许受控网络访问，并验证编辑不可自行发布、审核可发布/下线。
