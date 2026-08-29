const state = {
  token: localStorage.getItem('kaikou.admin.token') || '',
  user: JSON.parse(localStorage.getItem('kaikou.admin.user') || 'null'),
  catalog: null,
  currentLesson: null,
  isNewLesson: false,
  search: ''
}

const elements = Object.fromEntries([
  'loginView', 'appView', 'loginForm', 'loginError', 'username', 'password', 'currentUser', 'logoutButton',
  'metrics', 'publishedVersion', 'lessonList', 'searchInput', 'contentPanel', 'auditPanel', 'auditBody',
  'refreshAudit', 'newSceneButton', 'newLessonButton', 'emptyEditor', 'editor', 'workflowBadge', 'editorTitle',
  'lessonForm', 'lessonId', 'sceneId', 'title', 'story', 'role', 'goal', 'difficulty', 'durationMinutes',
  'keyChunks', 'sentenceList', 'sentenceTemplate', 'addSentenceButton', 'saveMessage', 'submitButton',
  'publishButton', 'unpublishButton', 'toast'
].map((id) => [id, document.getElementById(id)]))

function showToast(message, isError = false) {
  elements.toast.textContent = message
  elements.toast.style.background = isError ? '#9e4337' : '#20352f'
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
  elements.auditPanel.classList.remove('hidden')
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
  elements.auditPanel.classList.add('hidden')
  elements.newSceneButton.classList.toggle('hidden', !can('editor'))
  elements.newLessonButton.classList.toggle('hidden', !can('editor'))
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
document.querySelectorAll('.nav-item').forEach((item) => item.addEventListener('click', () => item.dataset.panel === 'audit' ? showAudit() : showContent()))

if (state.token && state.user) enterApp().catch(() => logout(false))

