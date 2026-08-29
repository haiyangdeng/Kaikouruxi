import { startServer } from '../server/index.mjs'

const application = await startServer()
console.log(`开口入戏本地服务：http://${application.host}:${application.port}`)
console.log(`内容管理后台：http://${application.host}:${application.port}/admin/`)
console.log(`评测模式：${process.env.KAIKOU_EVALUATION_PROVIDER || 'mock（开发模拟评分）；Docker 部署使用 self-hosted'}`)
console.log('按 Ctrl+C 停止服务。')

function shutdown() {
  application.server.close(() => process.exit(0))
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
