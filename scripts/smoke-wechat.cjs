const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const automator = require('miniprogram-automator')

const projectRoot = path.resolve(__dirname, '..')
const runtimeDirectory = path.join(projectRoot, '.runtime')
const cliPath = '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'

async function waitForPath(miniProgram, expectedPath, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const stack = await miniProgram.pageStack()
    const page = stack[stack.length - 1]
    if (page && page.path === expectedPath) return page
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const stack = await miniProgram.pageStack()
  const current = stack[stack.length - 1]
  throw new Error(`等待页面 ${expectedPath} 超时，当前为 ${current && current.path}`)
}

async function main() {
  fs.mkdirSync(runtimeDirectory, { recursive: true })
  const exceptions = []
  const miniProgram = await automator.launch({
    cliPath,
    projectPath: projectRoot,
    port: 9422,
    trustProject: true,
    timeout: 30000
  })

  miniProgram.on('exception', (error) => exceptions.push(String(error)))

  try {
    await miniProgram.callWxMethod('clearStorageSync')
    let page = await miniProgram.reLaunch('/pages/home/home')
    await page.waitFor(300)
    assert.equal(page.path, 'pages/home/home')
    let data = await page.data()
    assert.equal(data.scenes.length, 4)
    assert.equal(data.levelSheetVisible, true)
    console.log('✓ 首页加载')

    const recommendedLevel = await page.$('.level-option.recommended')
    assert.ok(recommendedLevel)
    await page.callMethod('chooseLevel', { currentTarget: { dataset: { level: 'A2' } } })
    await page.waitFor(250)
    data = await page.data()
    assert.equal(data.profile.level, 'A2')
    assert.equal(data.levelSheetVisible, false)
    console.log('✓ 首次水平选择')

    const heroButton = await page.$('.hero-button')
    assert.ok(heroButton)
    await page.callMethod('openLesson', { currentTarget: { dataset: { id: data.dailyLesson.id } } })
    page = await waitForPath(miniProgram, 'pages/lesson/lesson')
    assert.equal(page.path, 'pages/lesson/lesson')
    data = await page.data()
    assert.ok(data.lesson)
    console.log('✓ 课程介绍')

    const startButton = await page.$('.start-button')
    assert.ok(startButton)
    await miniProgram.screenshot({ path: path.join(runtimeDirectory, 'wechat-lesson.png') })

    if (exceptions.length) throw new Error(`小程序运行异常：${exceptions.join(' | ')}`)
    console.log('微信小程序冒烟测试通过：首页 → 水平选择 → 课程介绍')
    console.log(`测试截图：${path.join(runtimeDirectory, 'wechat-lesson.png')}`)
  } finally {
    await miniProgram.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
