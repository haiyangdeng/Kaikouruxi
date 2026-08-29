import { spawnSync } from 'node:child_process'
import { projectRoot } from './content-utils.mjs'

const cli = '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'
const result = spawnSync(cli, ['open', '--project', projectRoot, '--lang', 'zh'], {
  encoding: 'utf8',
  stdio: 'inherit'
})

process.exitCode = result.status === null ? 1 : result.status
