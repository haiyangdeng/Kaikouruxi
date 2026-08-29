import fs from 'node:fs'
import path from 'node:path'
import { createBundledCatalog, enrichCatalog, projectRoot, readCatalog } from './content-utils.mjs'

const targetPath = path.join(projectRoot, 'miniprogram', 'data', 'catalog.js')
const catalog = enrichCatalog(readCatalog())
const bundledCatalog = createBundledCatalog(catalog)

const banner = '// 此文件由 npm run sync:content 生成，请编辑 content/catalog.json。\n'
const output = `${banner}module.exports = ${JSON.stringify(bundledCatalog, null, 2)}\n`

fs.writeFileSync(targetPath, output)
console.log(`已同步 ${catalog.scenes.length} 个场景到 ${path.relative(projectRoot, targetPath)}`)
