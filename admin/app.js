const state = {
  token: localStorage.getItem('kaikou.admin.token') || '',
  user: JSON.parse(localStorage.getItem('kaikou.admin.user') || 'null'),
  catalog: null,
  currentLesson: null,
  isNewLesson: false,
  search: '',
  users: [],
  currentUserDetail: null,
  products: [],
  currentProduct: null,
  orders: [],
  currentOrderDetail: null
}

const elements = Object.fromEntries([
  'loginView', 'appView', 'loginForm', 'loginError', 'username', 'password', 'currentUser', 'logoutButton',
  'metrics', 'publishedVersion', 'lessonList', 'searchInput', 'contentPanel', 'auditPanel', 'auditBody',
  'refreshAudit', 'newSceneButton', 'newLessonButton', 'emptyEditor', 'editor', 'workflowBadge', 'editorTitle',
  'lessonForm', 'lessonId', 'sceneId', 'title', 'story', 'role', 'goal', 'difficulty', 'durationMinutes',
  'accessTier', 'requiredEntitlement', 'keyChunks', 'sentenceList', 'sentenceTemplate', 'addSentenceButton', 'saveMessage', 'submitButton',
  'publishButton', 'unpublishButton', 'toast'
  , 'workspaceEyebrow', 'workspaceTitle', 'usersPanel', 'userSearch', 'userStatus', 'refreshUsers',
  'userBody', 'userDetail', 'deletionSection', 'deletionBody', 'commercePanel', 'newProductButton',
  'productBody', 'productForm', 'productId', 'productName', 'productDescription', 'productPrice',
  'productDuration', 'productEntitlement', 'productStatus', 'orderSearch', 'orderStatus', 'refreshOrders',
  'orderBody', 'orderDetail', 'reconciliationDate', 'runReconciliation', 'refreshReconciliations', 'reconciliationBody'
].map((id) => [id, document.getElementById(id)]))

function showToast(message, isError = false) {
  elements.toast.textContent = message
  elements.toast.classList.toggle('error-toast', isError)
  elements.toast.classList.add('show')
  clearTimeout(showToast.timer)
  showToast.timer = setTimeout(() => elements.toast.classList.remove('show'), 2400)
}

async function api(path, options = {}) {
  const headers = Object.assign({}, options.headers)
  if (state.token) headers.Authorization = `Bearer ${state.token}`
  if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json'
  const response = await fetch(path, Object.assign({}, options, { headers }))
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/admin/login') logout(false)
    const error = new Error(data.message || `请求失败（${response.status}）`)
    error.details = data.details
    throw error
  }
  return data
}

function can(role) {
  return state.user && (state.user.roles.includes('superadmin') || state.user.roles.includes(role))
}

function workflowLabel(status) {
  return ({ draft: '草稿', awaiting_review: '待审核', published: '已发布', offline: '已下线' })[status] || status || '草稿'
}

async function login(event) {
  event.preventDefault()
  elements.loginError.textContent = ''
  try {
    const session = await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username: elements.username.value, password: elements.password.value })
    })
    state.token = session.token
    state.user = { username: session.username, roles: session.roles }
    localStorage.setItem('kaikou.admin.token', state.token)
    localStorage.setItem('kaikou.admin.user', JSON.stringify(state.user))
    await enterApp()
  } catch (error) {
    elements.loginError.textContent = error.message
  }
}

async function logout(callServer = true) {
  if (callServer && state.token) await api('/api/admin/logout', { method: 'POST' }).catch(() => {})
  state.token = ''
  state.user = null
  localStorage.removeItem('kaikou.admin.token')
  localStorage.removeItem('kaikou.admin.user')
  elements.appView.classList.add('hidden')
  elements.loginView.classList.remove('hidden')
}

async function enterApp() {
  elements.loginView.classList.add('hidden')
  elements.appView.classList.remove('hidden')
  elements.currentUser.innerHTML = `<strong>${state.user.username}</strong><br>${state.user.roles.join(' · ')}`
  elements.newSceneButton.hidden = !can('editor')
  elements.newLessonButton.hidden = !can('editor')
  const commerceNavigation = document.querySelector('[data-panel="commerce"]')
  if (commerceNavigation) commerceNavigation.hidden = !can('reviewer')
  await loadData()
}

async function loadData(preferredLessonId) {
  const [catalogResponse, metrics] = await Promise.all([
    api('/api/admin/catalog'),
    api('/api/admin/metrics')
  ])
  state.catalog = catalogResponse.draft
  elements.publishedVersion.textContent = `线上 v${catalogResponse.publishedVersion}`
  renderMetrics(metrics)
  renderSceneOptions()
  renderLessonList()
  if (preferredLessonId) {
    const lesson = flattenLessons().find((item) => item.id === preferredLessonId)
    if (lesson) selectLesson(lesson.id)
  }
}

function renderMetrics(metrics) {
  const cards = [
    [metrics.scenes, '已发布场景'],
    [metrics.lessons, '已发布课程'],
    [metrics.sentences, '目标句'],
    [metrics.users, '小程序用户'],
    [`${metrics.evaluations.evaluationSucceeded}/${metrics.evaluations.evaluationRequested}`, '评测成功/请求']
  ]
  elements.metrics.innerHTML = cards.map(([value, label]) => `<article class="metric"><strong>${value}</strong><span>${label}</span></article>`).join('')
}

function flattenLessons() {
  if (!state.catalog) return []
  return state.catalog.scenes.flatMap((scene) => scene.lessons.map((lesson) => Object.assign({}, lesson, {
    sceneTitle: scene.title,
    sceneEmoji: scene.emoji
  })))
}

function renderSceneOptions() {
  elements.sceneId.innerHTML = state.catalog.scenes.map((scene) => `<option value="${escapeHtml(scene.id)}">${escapeHtml(scene.emoji)} ${escapeHtml(scene.title)}</option>`).join('')
}

function renderLessonList() {
  const query = state.search.toLowerCase()
  elements.lessonList.innerHTML = state.catalog.scenes.map((scene) => {
    const lessons = scene.lessons.filter((lesson) => `${lesson.title} ${scene.title}`.toLowerCase().includes(query))
    if (!lessons.length) return ''
    return `<section class="scene-group"><div class="scene-group-title">${escapeHtml(scene.emoji)} ${escapeHtml(scene.title)}</div>${lessons.map((lesson) => `
      <button class="lesson-item ${state.currentLesson && state.currentLesson.id === lesson.id ? 'active' : ''}" data-lesson-id="${escapeHtml(lesson.id)}">
        <strong>${escapeHtml(lesson.title)}</strong>
        <small><span>${escapeHtml(lesson.difficulty)} · ${lesson.sentences.length} 句</span><span>${workflowLabel(lesson.workflowStatus)}</span></small>
      </button>`).join('')}</section>`
  }).join('') || '<div class="dev-note">没有匹配课程</div>'
  document.querySelectorAll('[data-lesson-id]').forEach((button) => button.addEventListener('click', () => selectLesson(button.dataset.lessonId)))
}

function selectLesson(lessonId) {
  const lesson = flattenLessons().find((item) => item.id === lessonId)
  if (!lesson) return
  state.currentLesson = structuredClone(lesson)
  state.isNewLesson = false
  elements.emptyEditor.classList.add('hidden')
  elements.editor.classList.remove('hidden')
  fillEditor()
  renderLessonList()
}

function fillEditor() {
  const lesson = state.currentLesson
  elements.editorTitle.textContent = lesson.title || '新课程'
  elements.workflowBadge.textContent = workflowLabel(lesson.workflowStatus)
  elements.workflowBadge.className = `badge ${lesson.workflowStatus || 'draft'}`
  elements.lessonId.value = lesson.id || ''
  elements.lessonId.disabled = !state.isNewLesson
  elements.sceneId.value = lesson.sceneId || state.catalog.scenes[0].id
  elements.title.value = lesson.title || ''
  elements.story.value = lesson.story || ''
  elements.role.value = lesson.role || ''
  elements.goal.value = lesson.goal || ''
  elements.difficulty.value = lesson.difficulty || 'A2'
  elements.durationMinutes.value = lesson.durationMinutes || 6
  elements.accessTier.value = lesson.accessTier || 'free'
  elements.requiredEntitlement.value = lesson.requiredEntitlement || 'premium'
  elements.keyChunks.value = (lesson.keyChunks || []).join('\n')
  elements.sentenceList.innerHTML = ''
  ;(lesson.sentences || []).forEach((sentence) => appendSentenceEditor(sentence))
  updateButtons()
}

function updateButtons() {
  const status = state.currentLesson.workflowStatus
  elements.lessonForm.querySelectorAll('input, textarea, select, button').forEach((element) => {
    if (element.id === 'submitButton' || element.id === 'publishButton' || element.id === 'unpublishButton') return
    element.disabled = !can('editor')
  })
  elements.submitButton.hidden = !can('editor') || state.isNewLesson || status === 'awaiting_review'
  elements.publishButton.hidden = !can('reviewer') || status !== 'awaiting_review'
  elements.unpublishButton.hidden = !can('reviewer') || status === 'offline' || state.isNewLesson
}

function appendSentenceEditor(sentence = {}) {
  const fragment = elements.sentenceTemplate.content.cloneNode(true)
  const section = fragment.querySelector('.sentence-editor')
  section.querySelector('strong').textContent = `目标句 ${elements.sentenceList.children.length + 1}`
  section.querySelectorAll('[data-field]').forEach((input) => { input.value = sentence[input.dataset.field] || '' })
  section.querySelector('.remove-sentence').addEventListener('click', () => {
    if (elements.sentenceList.children.length <= 5) return showToast('每节课至少保留 5 个目标句', true)
    section.remove()
    renumberSentences()
  })
  section.querySelectorAll('input[type=file]').forEach((input) => input.addEventListener('change', () => uploadAudio(section, input)))
  elements.sentenceList.appendChild(fragment)
}

function renumberSentences() {
  elements.sentenceList.querySelectorAll('.sentence-editor').forEach((section, index) => {
    section.querySelector('strong').textContent = `目标句 ${index + 1}`
  })
}

async function uploadAudio(section, input) {
  const file = input.files[0]
  const sentenceId = section.querySelector('[data-field=id]').value
  if (!file || !sentenceId) return showToast('请先填写句子 ID', true)
  const form = new FormData()
  form.append('audio', file)
  form.append('sentenceId', sentenceId)
  form.append('kind', input.dataset.audioKind)
  try {
    const response = await api('/api/admin/audio', { method: 'POST', body: form })
    const targetField = input.dataset.audioKind === 'partner' ? 'partnerAudio' : 'audioNormal'
    section.querySelector(`[data-field=${targetField}]`).value = response.assetPath
    showToast('音频上传完成，保存草稿后生效')
  } catch (error) {
    showToast(error.message, true)
  }
}

function collectLesson() {
  return {
    id: elements.lessonId.value.trim(),
    sceneId: elements.sceneId.value,
    title: elements.title.value.trim(),
    story: elements.story.value.trim(),
    role: elements.role.value.trim(),
    goal: elements.goal.value.trim(),
    difficulty: elements.difficulty.value,
    durationMinutes: Number(elements.durationMinutes.value),
    accessTier: elements.accessTier.value,
    requiredEntitlement: elements.requiredEntitlement.value.trim() || 'premium',
    keyChunks: elements.keyChunks.value.split('\n').map((item) => item.trim()).filter(Boolean),
    status: state.currentLesson.status || 'published',
    contentVersion: state.currentLesson.contentVersion || 0,
    sentences: Array.from(elements.sentenceList.querySelectorAll('.sentence-editor')).map((section) => {
      const sentence = {}
      section.querySelectorAll('[data-field]').forEach((input) => { sentence[input.dataset.field] = input.value.trim() })
      sentence.audioSlow = sentence.audioNormal
      sentence.alternatives = []
      return sentence
    })
  }
}

async function saveLesson(event) {
  event.preventDefault()
  if (!can('editor')) return
  const lesson = collectLesson()
  try {
    const path = state.isNewLesson ? '/api/admin/lessons' : `/api/admin/lessons/${encodeURIComponent(lesson.id)}`
    await api(path, { method: state.isNewLesson ? 'POST' : 'PUT', body: JSON.stringify(lesson) })
    showToast('草稿已保存，线上内容没有变化')
    await loadData(lesson.id)
  } catch (error) {
    showToast(error.details ? `${error.message}：${error.details[0]}` : error.message, true)
  }
}

async function transition(action) {
  if (!state.currentLesson) return
  try {
    await api(`/api/admin/lessons/${encodeURIComponent(state.currentLesson.id)}/${action}`, { method: 'POST' })
    showToast(action === 'submit' ? '已提交审核' : action === 'publish' ? '新版本已发布' : '课程已下线')
    await loadData(state.currentLesson.id)
  } catch (error) {
    showToast(error.details ? `${error.message}：${error.details[0]}` : error.message, true)
  }
}

function newLesson() {
  if (!can('editor')) return
  const id = window.prompt('课程 ID（小写字母、数字和连字符）')
  if (!id || !/^[a-z0-9-]+$/.test(id)) return
  state.currentLesson = {
    id,
    sceneId: state.catalog.scenes[0].id,
    title: '', story: '', role: '', goal: '', difficulty: 'A2', durationMinutes: 6,
    keyChunks: [], workflowStatus: 'draft', status: 'published', contentVersion: 0,
    sentences: Array.from({ length: 5 }, (_, index) => ({ id: `${id}-${String(index + 1).padStart(2, '0')}` }))
  }
  state.isNewLesson = true
  elements.emptyEditor.classList.add('hidden')
  elements.editor.classList.remove('hidden')
  fillEditor()
}

async function newScene() {
  if (!can('editor')) return
  const id = window.prompt('场景 ID（小写字母、数字和连字符）')
  if (!id || !/^[a-z0-9-]+$/.test(id)) return
  const title = window.prompt('场景中文标题')
  if (!title) return
  const emoji = window.prompt('场景图标（一个 Emoji）', '🎬') || '🎬'
  try {
    await api('/api/admin/scenes', {
      method: 'POST',
      body: JSON.stringify({ id, title, emoji, subtitle: '', status: 'draft' })
    })
    showToast('场景草稿已创建')
    await loadData()
  } catch (error) {
    showToast(error.message, true)
  }
}

async function showAudit() {
  document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.panel === 'audit'))
  elements.contentPanel.classList.add('hidden')
  elements.usersPanel.classList.add('hidden')
  elements.commercePanel.classList.add('hidden')
  elements.auditPanel.classList.remove('hidden')
  elements.workspaceEyebrow.textContent = 'AUDIT TRAIL'
  elements.workspaceTitle.textContent = '操作日志'
  elements.newSceneButton.classList.add('hidden')
  elements.newLessonButton.classList.add('hidden')
  try {
    const response = await api('/api/admin/audit-logs')
    elements.auditBody.innerHTML = response.items.map((item) => `<tr><td>${new Date(item.createdAt).toLocaleString()}</td><td>${escapeHtml(item.actor)}</td><td>${escapeHtml(item.action)}</td><td>${escapeHtml(item.objectType)} · ${escapeHtml(item.objectId)}</td><td>${escapeHtml(item.summary)}</td></tr>`).join('')
  } catch (error) {
    elements.auditBody.innerHTML = `<tr><td colspan="5">${escapeHtml(error.message)}</td></tr>`
  }
}

function showContent() {
  document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.panel === 'content'))
  elements.contentPanel.classList.remove('hidden')
  elements.usersPanel.classList.add('hidden')
  elements.commercePanel.classList.add('hidden')
  elements.auditPanel.classList.add('hidden')
  elements.workspaceEyebrow.textContent = 'CONTENT STUDIO'
  elements.workspaceTitle.textContent = '课程内容'
  elements.newSceneButton.classList.toggle('hidden', !can('editor'))
  elements.newLessonButton.classList.toggle('hidden', !can('editor'))
}

function userStatusLabel(status) {
  return ({ active: '正常', disabled: '已禁用', deleted: '已删除' })[status] || status
}

function formatDate(value) {
  return value ? new Date(value).toLocaleString() : '—'
}

async function loadUsers() {
  const query = encodeURIComponent(elements.userSearch.value.trim())
  const status = encodeURIComponent(elements.userStatus.value)
  try {
    const response = await api(`/api/admin/users?query=${query}&status=${status}`)
    state.users = response.items
    elements.userBody.innerHTML = response.items.map((user) => `
      <tr class="user-row" data-user-id="${escapeHtml(user.id)}">
        <td><strong>${escapeHtml(user.id.slice(0, 8))}</strong><small>${escapeHtml(user.id)}</small></td>
        <td><span class="status-dot ${escapeHtml(user.status)}"></span>${userStatusLabel(user.status)}</td>
        <td>${escapeHtml(user.level)}</td><td>${user.validAttempts}</td><td>${user.completedLessons}</td>
        <td>${escapeHtml(formatDate(user.lastActiveAt))}</td>
      </tr>`).join('') || '<tr><td colspan="6">没有匹配用户</td></tr>'
    document.querySelectorAll('[data-user-id]').forEach((row) => row.addEventListener('click', () => selectUser(row.dataset.userId)))
    if (can('superadmin')) await loadDeletionRequests()
  } catch (error) {
    elements.userBody.innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`
  }
}

async function loadMetrics() {
  renderMetrics(await api('/api/admin/metrics'))
}

async function selectUser(userId) {
  try {
    state.currentUserDetail = await api(`/api/admin/users/${encodeURIComponent(userId)}`)
    renderUserDetail()
  } catch (error) {
    elements.userDetail.innerHTML = `<div class="empty-detail">${escapeHtml(error.message)}</div>`
  }
}

function renderUserDetail() {
  const user = state.currentUserDetail
  if (!user) return
  const action = user.status === 'active' ? 'disable' : user.status === 'disabled' ? 'restore' : ''
  const actionLabel = action === 'disable' ? '禁用用户' : '恢复用户'
  elements.userDetail.innerHTML = `
    <div class="detail-head"><div><span class="badge ${escapeHtml(user.status)}">${userStatusLabel(user.status)}</span><h3>${escapeHtml(user.id.slice(0, 8))}</h3></div>
      ${action && can('superadmin') ? `<button class="${action === 'disable' ? 'danger-outline' : 'secondary'}" data-user-action="${action}">${actionLabel}</button>` : ''}</div>
    <dl class="detail-grid">
      <div><dt>完整用户 ID</dt><dd>${escapeHtml(user.id)}</dd></div>
      <div><dt>当前水平</dt><dd>${escapeHtml(user.level)}</dd></div>
      <div><dt>有效开口</dt><dd>${user.validAttempts}</dd></div>
      <div><dt>完成课程</dt><dd>${user.completedLessons}</dd></div>
      <div><dt>首次访问</dt><dd>${escapeHtml(formatDate(user.createdAt))}</dd></div>
      <div><dt>最近活跃</dt><dd>${escapeHtml(formatDate(user.lastActiveAt))}</dd></div>
      <div class="wide"><dt>当前权益</dt><dd>${user.activeEntitlement ? `${escapeHtml(user.activeEntitlement.code)} · 至 ${escapeHtml(formatDate(user.activeEntitlement.endsAt))}` : '免费用户'}</dd></div>
    </dl>
    <h4>最近练习</h4>
    <div class="detail-list">${user.recentAttempts.map((attempt) => `<div><span>${escapeHtml(attempt.sentenceId)}</span><strong>${attempt.overall === null ? '—' : attempt.overall}</strong><small>${escapeHtml(formatDate(attempt.createdAt))}</small></div>`).join('') || '<p>暂无练习</p>'}</div>
    <h4>隐私同意记录</h4>
    <div class="detail-list">${user.consents.map((consent) => `<div><span>${escapeHtml(consent.type)} · ${escapeHtml(consent.documentVersion)}</span><strong>${escapeHtml(consent.state)}</strong><small>${escapeHtml(formatDate(consent.occurredAt))}</small></div>`).join('') || '<p>暂无记录</p>'}</div>`
  const actionButton = elements.userDetail.querySelector('[data-user-action]')
  if (actionButton) actionButton.addEventListener('click', () => changeUserStatus(user.id, actionButton.dataset.userAction))
}

async function changeUserStatus(userId, action) {
  const reason = window.prompt(action === 'disable' ? '请输入禁用原因' : '请输入恢复原因')
  if (!reason) return
  try {
    await api(`/api/admin/users/${encodeURIComponent(userId)}/${action}`, {
      method: 'POST', body: JSON.stringify({ reason })
    })
    showToast(action === 'disable' ? '用户已禁用' : '用户已恢复')
    await loadUsers()
    await selectUser(userId)
  } catch (error) {
    showToast(error.message, true)
  }
}

async function loadDeletionRequests() {
  elements.deletionSection.classList.remove('hidden')
  const response = await api('/api/admin/deletion-requests')
  elements.deletionBody.innerHTML = response.items.map((request) => `
    <tr><td>${escapeHtml(formatDate(request.requestedAt))}</td><td>${escapeHtml(request.userId)}</td><td>${escapeHtml(request.status)}</td>
    <td><button class="danger-outline" data-complete-deletion="${escapeHtml(request.id)}">完成删除</button></td></tr>`).join('') || '<tr><td colspan="4">没有待处理申请</td></tr>'
  document.querySelectorAll('[data-complete-deletion]').forEach((button) => button.addEventListener('click', () => completeDeletion(button.dataset.completeDeletion)))
}

async function completeDeletion(requestId) {
  if (!window.confirm('将永久删除该用户的学习数据并撤销全部会话，确认继续？')) return
  const note = window.prompt('请输入处理说明')
  if (!note) return
  try {
    await api(`/api/admin/deletion-requests/${encodeURIComponent(requestId)}/complete`, {
      method: 'POST', body: JSON.stringify({ note })
    })
    showToast('删除申请已完成')
    state.currentUserDetail = null
    elements.userDetail.innerHTML = '<div class="empty-detail">选择用户查看学习与权益摘要</div>'
    await loadUsers()
  } catch (error) {
    showToast(error.message, true)
  }
}

async function showUsers() {
  document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.panel === 'users'))
  elements.contentPanel.classList.add('hidden')
  elements.auditPanel.classList.add('hidden')
  elements.commercePanel.classList.add('hidden')
  elements.usersPanel.classList.remove('hidden')
  elements.newSceneButton.classList.add('hidden')
  elements.newLessonButton.classList.add('hidden')
  elements.workspaceEyebrow.textContent = 'USER OPERATIONS'
  elements.workspaceTitle.textContent = '用户管理'
  elements.deletionSection.classList.toggle('hidden', !can('superadmin'))
  await Promise.all([loadUsers(), loadMetrics()])
}

function money(cents) {
  return `¥${(Number(cents || 0) / 100).toFixed(2)}`
}

function productStatusLabel(status) {
  return ({ draft: '草稿', active: '在售', inactive: '已下架' })[status] || status
}

function orderStatusLabel(status) {
  return ({
    pending: '待支付', paid: '已支付', closed: '已关闭', payment_error: '支付异常',
    refunding: '退款中', refunded: '已退款'
  })[status] || status
}

async function loadProducts() {
  const response = await api('/api/admin/products')
  state.products = response.items
  elements.productBody.innerHTML = response.items.map((product) => `
    <tr class="product-row" data-product-id="${escapeHtml(product.id)}">
      <td><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.id)}</small></td>
      <td>${money(product.priceCents)}</td><td>${product.durationDays} 天</td>
      <td><span class="badge product-${escapeHtml(product.status)}">${productStatusLabel(product.status)}</span></td>
    </tr>`).join('') || '<tr><td colspan="4">暂无商品</td></tr>'
  document.querySelectorAll('[data-product-id]').forEach((row) => row.addEventListener('click', () => selectProduct(row.dataset.productId)))
  if (!state.currentProduct && response.items.length) selectProduct(response.items[0].id)
}

function selectProduct(productId) {
  const product = state.products.find((item) => item.id === productId)
  if (!product) return
  state.currentProduct = product
  elements.productId.value = product.id
  elements.productId.disabled = true
  elements.productName.value = product.name
  elements.productDescription.value = product.description
  elements.productPrice.value = (product.priceCents / 100).toFixed(2)
  elements.productDuration.value = product.durationDays
  elements.productEntitlement.value = product.entitlementCode
  elements.productStatus.value = product.status
  setProductFormPermission()
}

function newProduct() {
  if (!can('superadmin')) return
  state.currentProduct = null
  elements.productForm.reset()
  elements.productId.disabled = false
  elements.productEntitlement.value = 'premium'
  elements.productStatus.value = 'draft'
  setProductFormPermission()
  elements.productId.focus()
}

function setProductFormPermission() {
  const writable = can('superadmin')
  elements.productForm.querySelectorAll('input, textarea, select').forEach((field) => {
    field.disabled = !writable || (field.id === 'productId' && Boolean(state.currentProduct))
  })
  elements.productForm.querySelector('button[type="submit"]').classList.toggle('hidden', !writable)
  elements.newProductButton.classList.toggle('hidden', !writable)
}

async function saveProduct(event) {
  event.preventDefault()
  if (!can('superadmin')) return
  const product = {
    id: elements.productId.value.trim(),
    name: elements.productName.value.trim(),
    description: elements.productDescription.value.trim(),
    priceCents: Math.round(Number(elements.productPrice.value) * 100),
    durationDays: Number(elements.productDuration.value),
    entitlementCode: elements.productEntitlement.value.trim(),
    status: elements.productStatus.value
  }
  try {
    const existing = Boolean(state.currentProduct)
    const saved = await api(existing ? `/api/admin/products/${encodeURIComponent(product.id)}` : '/api/admin/products', {
      method: existing ? 'PUT' : 'POST', body: JSON.stringify(product)
    })
    showToast(existing ? '商品已更新；已有订单价格不变' : '商品已创建')
    state.currentProduct = saved
    await loadProducts()
    selectProduct(saved.id)
  } catch (error) {
    showToast(error.message, true)
  }
}

async function loadOrders() {
  const query = encodeURIComponent(elements.orderSearch.value.trim())
  const status = encodeURIComponent(elements.orderStatus.value)
  try {
    const response = await api(`/api/admin/orders?query=${query}&status=${status}`)
    state.orders = response.items
    elements.orderBody.innerHTML = response.items.map((order) => `
      <tr class="order-row" data-order-id="${escapeHtml(order.id)}">
        <td><strong>${escapeHtml(order.outTradeNo)}</strong></td>
        <td>${escapeHtml(order.userId ? order.userId.slice(0, 8) : '已去标识')}</td>
        <td>${escapeHtml(order.productName)}</td><td>${money(order.priceCents)}</td>
        <td><span class="badge order-${escapeHtml(order.status)}">${orderStatusLabel(order.status)}</span></td>
        <td>${escapeHtml(formatDate(order.createdAt))}</td>
      </tr>`).join('') || '<tr><td colspan="6">没有匹配订单</td></tr>'
    document.querySelectorAll('[data-order-id]').forEach((row) => row.addEventListener('click', () => selectOrder(row.dataset.orderId)))
  } catch (error) {
    elements.orderBody.innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`
  }
}

async function selectOrder(orderId) {
  try {
    state.currentOrderDetail = await api(`/api/admin/orders/${encodeURIComponent(orderId)}`)
    renderOrderDetail()
  } catch (error) {
    elements.orderDetail.innerHTML = `<div class="empty-detail">${escapeHtml(error.message)}</div>`
  }
}

function renderOrderDetail() {
  const order = state.currentOrderDetail
  if (!order) return
  elements.orderDetail.innerHTML = `
    <div class="detail-head"><div><span class="badge order-${escapeHtml(order.status)}">${orderStatusLabel(order.status)}</span><h3>${escapeHtml(order.productName)}</h3></div>
      ${order.status === 'paid' && can('superadmin') ? '<button class="danger-outline" data-refund-order>全额退款</button>' : ''}</div>
    <dl class="detail-grid">
      <div class="wide"><dt>商户订单号</dt><dd>${escapeHtml(order.outTradeNo)}</dd></div>
      <div><dt>金额</dt><dd>${money(order.priceCents)}</dd></div><div><dt>期限</dt><dd>${order.durationDays} 天</dd></div>
      <div class="wide"><dt>用户 ID</dt><dd>${escapeHtml(order.userId || '已去标识')}</dd></div>
      <div><dt>创建时间</dt><dd>${escapeHtml(formatDate(order.createdAt))}</dd></div><div><dt>支付时间</dt><dd>${escapeHtml(formatDate(order.paidAt))}</dd></div>
      <div class="wide"><dt>权益</dt><dd>${order.entitlement ? `${escapeHtml(order.entitlement.code)} · ${escapeHtml(order.entitlement.status)} · 至 ${escapeHtml(formatDate(order.entitlement.endsAt))}` : '未发放'}</dd></div>
    </dl>
    <h4>支付交易</h4>
    <div class="detail-list">${order.paymentTransactions.map((item) => `<div><span>${escapeHtml(item.providerTransactionId)}</span><strong>${money(item.amountCents)}</strong><small>${escapeHtml(formatDate(item.paidAt))}</small></div>`).join('') || '<p>暂无支付交易</p>'}</div>
    <h4>退款记录</h4>
    <div class="detail-list">${order.refunds.map((item) => `<div><span>${escapeHtml(item.outRefundNo)}</span><strong>${escapeHtml(item.status)}</strong><small>${escapeHtml(item.reason)} · ${escapeHtml(formatDate(item.createdAt))}</small></div>`).join('') || '<p>暂无退款</p>'}</div>`
  const button = elements.orderDetail.querySelector('[data-refund-order]')
  if (button) button.addEventListener('click', () => refundOrder(order.id))
}

async function refundOrder(orderId) {
  if (!window.confirm('将向用户发起整单全额退款，并在退款成功后撤回该订单权益。确认继续？')) return
  const reason = window.prompt('请输入退款原因（必填，将写入审计记录）')
  if (!reason) return
  try {
    const refund = await api(`/api/admin/orders/${encodeURIComponent(orderId)}/refund`, {
      method: 'POST', body: JSON.stringify({ reason })
    })
    showToast(refund.status === 'succeeded' ? '退款成功，权益已撤回' : '退款已受理，等待支付平台确认')
    await Promise.all([loadOrders(), selectOrder(orderId)])
  } catch (error) {
    showToast(error.message, true)
  }
}

async function loadReconciliations() {
  try {
    const response = await api('/api/admin/reconciliations')
    elements.reconciliationBody.innerHTML = response.items.map((item) => `
      <tr><td>${escapeHtml(item.reconciliationDate)}</td><td>${money(item.providerTotalCents)}</td>
      <td>${money(item.localTotalCents)}</td><td>${item.differenceCount}</td>
      <td><span class="badge reconciliation-${escapeHtml(item.status)}">${escapeHtml(item.status)}</span></td>
      <td>${escapeHtml(formatDate(item.completedAt))}</td></tr>`).join('') || '<tr><td colspan="6">暂无对账记录</td></tr>'
  } catch (error) {
    elements.reconciliationBody.innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`
  }
}

async function runReconciliation() {
  const date = elements.reconciliationDate.value
  if (!date || !can('superadmin')) return
  elements.runReconciliation.disabled = true
  try {
    const result = await api(`/api/admin/reconciliations/${encodeURIComponent(date)}`, { method: 'POST' })
    showToast(result.status === 'matched' ? '对账一致' : `发现 ${result.differenceCount} 项差异，请人工核查`)
    await loadReconciliations()
  } catch (error) {
    showToast(error.message, true)
  } finally {
    elements.runReconciliation.disabled = false
  }
}

async function showCommerce() {
  document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.panel === 'commerce'))
  elements.contentPanel.classList.add('hidden')
  elements.usersPanel.classList.add('hidden')
  elements.auditPanel.classList.add('hidden')
  elements.commercePanel.classList.remove('hidden')
  elements.newSceneButton.classList.add('hidden')
  elements.newLessonButton.classList.add('hidden')
  elements.workspaceEyebrow.textContent = 'BUSINESS OPERATIONS'
  elements.workspaceTitle.textContent = '经营管理'
  elements.runReconciliation.classList.toggle('hidden', !can('superadmin'))
  setProductFormPermission()
  await Promise.all([loadProducts(), loadOrders(), loadReconciliations(), loadMetrics()])
}

function escapeHtml(value) {
  return String(value === undefined ? '' : value)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;')
}

elements.loginForm.addEventListener('submit', login)
elements.logoutButton.addEventListener('click', () => logout(true))
elements.searchInput.addEventListener('input', (event) => { state.search = event.target.value; renderLessonList() })
elements.lessonForm.addEventListener('submit', saveLesson)
elements.addSentenceButton.addEventListener('click', () => {
  if (elements.sentenceList.children.length >= 7) return showToast('每节课最多 7 个目标句', true)
  appendSentenceEditor()
})
elements.submitButton.addEventListener('click', () => transition('submit'))
elements.publishButton.addEventListener('click', () => transition('publish'))
elements.unpublishButton.addEventListener('click', () => {
  if (window.confirm('下线后新用户将无法进入，历史记录仍会保留。确认下线？')) transition('unpublish')
})
elements.newLessonButton.addEventListener('click', newLesson)
elements.newSceneButton.addEventListener('click', newScene)
elements.refreshAudit.addEventListener('click', showAudit)
elements.refreshUsers.addEventListener('click', () => Promise.all([loadUsers(), loadMetrics()]))
elements.newProductButton.addEventListener('click', newProduct)
elements.productForm.addEventListener('submit', saveProduct)
elements.refreshOrders.addEventListener('click', loadOrders)
elements.orderStatus.addEventListener('change', loadOrders)
elements.orderSearch.addEventListener('input', () => {
  clearTimeout(loadOrders.timer)
  loadOrders.timer = setTimeout(loadOrders, 300)
})
elements.runReconciliation.addEventListener('click', runReconciliation)
elements.refreshReconciliations.addEventListener('click', loadReconciliations)
elements.reconciliationDate.value = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date(Date.now() - 24 * 60 * 60 * 1000))
elements.userStatus.addEventListener('change', loadUsers)
elements.userSearch.addEventListener('input', () => {
  clearTimeout(loadUsers.timer)
  loadUsers.timer = setTimeout(loadUsers, 300)
})
document.querySelectorAll('.nav-item').forEach((item) => item.addEventListener('click', () => {
  if (item.dataset.panel === 'audit') showAudit()
  else if (item.dataset.panel === 'users') showUsers()
  else if (item.dataset.panel === 'commerce') showCommerce()
  else showContent()
}))

if (state.token && state.user) enterApp().catch(() => logout(false))
