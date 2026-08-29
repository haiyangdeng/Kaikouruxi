# 开口入戏

一款使用原创“美剧式”日常场景训练英语口语的微信小程序。仓库同时包含原生微信小程序、自托管 API/内容管理后台、离线英文识别服务和首批样课。

## 当前开发状态

- 可离线浏览课程并保存本地学习进度。
- 可录音、试听、重复练习，并通过自托管英文识别与本地规则获得反馈。
- 包含模仿跟读、提示复述、固定脚本角色对话和课程结算。
- 本地 API 与管理后台支持草稿、审核、发布、下线和审计。
- 二期支持微信用户会话、跨设备学习同步、用户管理与删除申请。
- 支持固定期限非自动续费会员、商品/订单/权益、微信支付 v3、全额退款和每日对账。
- 内置查单补偿、数据库租约、完整性备份、异机上传和 Webhook 告警，按一人维护设计。
- 正式评分不调用按次收费的云语音服务；页面明确说明它不是专业音素测评。

## 本地启动

要求：Node.js 22+、微信开发者工具。

```bash
npm run check
npm test
npm run dev
```

管理后台启动后访问：<http://127.0.0.1:3100/admin/>

本地开发账号：

| 账号 | 密码 | 权限 |
| --- | --- | --- |
| admin | local-admin-only | 超级管理员 |
| editor | local-editor-only | 编辑、提交审核 |
| reviewer | local-reviewer-only | 审核、发布、下线 |

这些账号只在绑定 `127.0.0.1` 且非生产环境时启用。生产模式未配置安全账号时，服务会拒绝启动。

生产环境备案和 DNS 生效后，管理后台固定入口为 <https://admin.kaikouruxi.top/admin/>。部署可直接双击项目根目录的 `一键部署.command`，无需安装宝塔。

打开小程序：

```bash
npm run open:wechat
```

`project.config.json` 已配置项目自己的小程序 AppID，可以进行开发者工具登录、预览和真机联调。正式口语评分由 Docker Compose 中的 `speech-worker` 提供。

## 配置

复制 `miniprogram/config.example.js` 为 `miniprogram/config.local.js` 可以切换 API 和评测模式。`isDevelopment: false` 时会强制使用 HTTPS API、微信登录、远程评分并关闭内置内容回退；录音只上传到自己的 API。上线前仍须填写真实的 `operatorName`。

## 内容与开发音频

`content/catalog.json` 是种子内容来源。修改后执行：

```bash
npm run sync:content
npm run generate:audio
```

音频生成脚本使用 macOS 系统语音，仅用于本地交互验证；公开发布前必须替换为确认具有商业使用权的真人配音或 TTS 音频。

## 文档

- [产品需求文档](docs/PRD-v1.md)
- [技术设计](docs/TECHNICAL-DESIGN-v1.md)
- [二期产品需求文档](docs/PRD-v2.md)
- [二期技术设计](docs/TECHNICAL-DESIGN-v2.md)
- [二期部署与开通手册](docs/DEPLOYMENT-v2.md)
- [一人运维手册](docs/OPERATIONS-v2.md)
- [二期上线清单](docs/GO-LIVE-CHECKLIST-v2.md)
- [隐私保护指引填写底稿](docs/PRIVACY-NOTICE-DRAFT.md)
- [环境接入与发布前验收](docs/SETUP.md)
