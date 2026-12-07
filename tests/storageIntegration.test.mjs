import test from 'node:test'
import assert from 'node:assert/strict'
import { storageHarness, base, pagePath, description, context } from './fixtures/storageHarness.mjs'

test('未传 provider 与 apiBaseUrl 时默认接入正式服自建后端，provider=local 时切到本地演示', async (t) => {
  const h = await storageHarness(t)
  h.adapter.configurePrototypeRuntime({})
  const defaults = h.store.getCollaborationContext()
  assert.equal(defaults.provider, 'rest')
  assert.equal(defaults.apiBaseUrl, h.store.DEFAULT_COLLABORATION_API_BASE_URL)
  assert.equal(defaults.codeBranch, 'main')
  assert.equal(defaults.remoteReadable, true)
  assert.equal(defaults.remoteWritable, true)

  h.adapter.configurePrototypeRuntime({ collaboration: { provider: 'local', projectId: 'demo' } })
  const localOnly = h.store.getCollaborationContext()
  assert.equal(localOnly.provider, 'local')
  assert.equal(localOnly.remoteReadable, false)
  assert.equal(localOnly.remoteWritable, false)
})

test('旧页面描述编辑基线冲突时阻止写入，并保留 pending 草稿', async (t) => {
  const h = await storageHarness(t)
  h.backend.pageDescriptions.set('home', { value: description, revision: 1 })
  h.state.currentScreen.value = 'home'
  await h.state.initializePrototype()
  h.state.setCollaborationEditing('pageDescriptions', true)
  h.state.pageDescriptionEditor.value.purpose = '我的旧版本修改'
  h.backend.pageDescriptions.set('home', { value: { ...description, purpose: '其他人已保存' }, revision: 2 })
  assert.equal(await h.state.saveCurrentPageDescription(), false)
  assert.equal(h.backend.pageDescriptions.get('home').value.purpose, '其他人已保存')
  const cache = h.store.readScopedCollaborationCache('pageDescriptions').scopes.home
  assert.equal(cache.status, 'pending')
  assert.equal(cache.baseRevision, '1')
  assert.equal(cache.value.purpose, '我的旧版本修改')
})

test('流程草稿根据编辑基线冲突，不能覆盖远端', async (t) => {
  const h = await storageHarness(t)
  h.backend.flows = { value: { version: '1.0.0', flows: [] }, revision: 1 }
  await h.state.refreshFlows()
  h.state.setCollaborationEditing('flows', true)
  h.backend.flows = { value: { version: '1.0.0', flows: [{ id: 'remote', title: '远端', rows: [] }] }, revision: 2 }
  assert.equal(await h.state.pushFlowsToRemote([{ id: 'mine', title: '草稿', rows: [] }]), false)
  assert.equal(h.backend.flows.value.flows[0].id, 'remote')
  assert.equal(h.store.readCollaborationCache('flows').status, 'pending')
  assert.equal(h.store.readCollaborationCache('flows').baseRevision, '1')
})

test('空远端不会丢失初始化种子，显式初始化才写入后端与测试用例', async (t) => {
  const h = await storageHarness(t)
  h.state.currentScreen.value = 'home'
  await h.state.initializePrototype()
  await h.cases.initializeTestCases()
  assert.equal(h.calls.some((item) => item.method !== 'GET'), false)
  assert.equal(h.state.pageDescriptions.value.length, 0)
  await h.state.initializeRemoteCollaborationData()
  assert.equal(h.backend.pageDescriptions.get('home').value.purpose, description.purpose)
  assert.equal(h.backend.testCases.get('TC-1').screenId, 'home')
  assert.equal(h.state.collaborationBootstrapStatus.value, 'success')
})

test('初始化保护已有不同正文与测试用例，不覆盖已有后端数据', async (t) => {
  const h = await storageHarness(t)
  h.backend.pageDescriptions.set('home', { value: { ...description, purpose: '受保护的远端正文' }, revision: 5 })
  h.backend.testCases.set('TC-1', { id: 'TC-1', screenId: 'home', module: '既有', steps: ['原步骤'], revision: 3 })
  await h.state.initializePrototype()
  await h.state.initializeRemoteCollaborationData()
  assert.equal(h.backend.pageDescriptions.get('home').revision, 5)
  assert.equal(h.backend.pageDescriptions.get('home').value.purpose, '受保护的远端正文')
  assert.equal(h.backend.testCases.get('TC-1').revision, 3)
})

test('轮询发出后开始编辑，响应不能覆盖未保存表单', async (t) => {
  const h = await storageHarness(t)
  h.backend.pageDescriptions.set('home', { value: description, revision: 1 })
  h.state.currentScreen.value = 'home'
  await h.state.initializePrototype()
  const gate = h.hold(pagePath)
  const pending = h.state.refreshPageDescriptions(true)
  await gate.ready
  h.state.setCollaborationEditing('pageDescriptions', true)
  h.state.pageDescriptionEditor.value.purpose = '正在输入'
  gate.release()
  await pending
  assert.equal(h.state.pageDescriptionEditor.value.purpose, '正在输入')
  assert.equal(h.state.collaborationSources.value.pageDescriptions.status, 'idle')
})

test('旧页面的缺失响应不能清除新页面缓存', async (t) => {
  const h = await storageHarness(t)
  h.state.currentScreen.value = 'home'
  await h.state.initializePrototype()
  h.backend.pageDescriptions.set('other', { value: { ...description, screenId: 'other', purpose: '新页面' }, revision: 1 })
  const gate = h.hold(pagePath)
  const pending = h.state.refreshPageDescriptions()
  await gate.ready
  h.state.currentScreen.value = 'other'
  await h.state.refreshPageDescriptions()
  gate.release()
  await pending
  assert.equal(h.store.readScopedCollaborationCache('pageDescriptions').scopes.other.value.purpose, '新页面')
  assert.equal(h.state.currentPageDescription.value.purpose, '新页面')
})

test('存储配额失败保留会话草稿，远端同步仍返回成功', async (t) => {
  const h = await storageHarness(t)
  h.storage.setItem = () => { throw new Error('QuotaExceededError') }
  const result = await h.state.syncPageDescriptionsFromJson()
  assert.deepEqual(result.syncedScopes, ['home'])
  const cache = h.store.readScopedCollaborationCache('pageDescriptions').scopes.home
  assert.equal(cache.status, 'synced')
  assert.equal(cache.persistence, 'session')
  assert.equal(cache.value.purpose, description.purpose)
})

test('流程 pending 状态按项目隔离，不串扰其他项目缓存', async (t) => {
  const h = await storageHarness(t)
  h.store.writeCollaborationCache('flows', [{ id: 'draft-a' }], '1', null, 'pending')
  h.adapter.configurePrototypeRuntime({ collaboration: { ...context, projectId: 'second-project' } })
  h.backend.flows = { value: { version: '1.0.0', flows: [{ id: 'remote-b' }] }, revision: 2 }
  await h.state.refreshFlows()
  assert.equal(h.state.mainFlows.value[0].id, 'remote-b')
  h.adapter.configurePrototypeRuntime({ collaboration: context })
  assert.equal(h.store.readCollaborationCache('flows').value[0].id, 'draft-a')
  assert.equal(h.store.readCollaborationCache('flows').status, 'pending')
})

test('测试用例轮询返回前开始编辑，保存带旧基线被后端 409 拒绝', async (t) => {
  const h = await storageHarness(t)
  h.backend.testCases.set('TC-1', { id: 'TC-1', screenId: 'home', module: '模块', testItem: '旧值', testPoint: '要点', preconditions: '无', steps: ['步骤'], expectedResult: '结果', actualResult: '未执行', revision: 1 })
  await h.cases.initializeTestCases()
  h.backend.testCases.set('TC-1', { id: 'TC-1', screenId: 'home', module: '模块', testItem: '他人新值', testPoint: '要点', preconditions: '无', steps: ['步骤'], expectedResult: '结果', actualResult: '未执行', revision: 2 })
  const gate = h.hold(`${base}/test-cases`)
  const pending = h.cases.refreshTestCases(true)
  await gate.ready
  h.cases.setTestCaseEditing(true)
  gate.release()
  await pending
  const old = h.cases.testCases.value[0]
  assert.equal(old.testItem, '旧值')
  assert.equal(await h.cases.saveTestCase('编辑', { ...old, testItem: '我的修改' }), false)
  assert.equal(h.backend.testCases.get('TC-1').testItem, '他人新值')
})

test('Bug 提报版本独立编号、切换取消旧请求、导出失败不降级缓存，且写入走 REST 接口', async (t) => {
  const h = await storageHarness(t)
  const initialBug = {
    uid: 'uid-v1-1',
    id: 'BUG-001',
    title: 'V1 原始问题',
    type: '功能异常',
    severity: 'P2',
    sourceSide: 'Web端',
    ownerRoles: ['前端开发'],
    status: '待处理',
    description: '问题描述',
    reporterName: '测试者',
    revision: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    history: [],
  }
  h.backend.bugsByVersion.set('v1', [initialBug])
  await h.bugs.initializeBugs()
  assert.equal(h.bugs.activeBugVersion.value.name, 'V1')
  assert.equal(h.bugs.unresolvedBugCount.value, 1)

  await h.bugs.createBugVersion(' 2.1 ', '测试者')
  const version = h.bugs.activeBugVersion.value
  assert.equal(version.name, '2.1')
  assert.equal(h.bugs.unresolvedBugCount.value, 0)
  const created = await h.bugs.createBugRecord({
    title: '新版 REST 问题',
    type: '功能异常',
    severity: 'P1',
    sourceSide: 'Web端',
    ownerRoles: ['前端开发'],
    description: '复现步骤',
    reporterName: '测试者',
    attachments: [],
  }, (items) => items)
  assert.ok(created)
  assert.equal(created.id, 'BUG-001')
  assert.equal(h.bugs.bugs.value[0].title, '新版 REST 问题')

  // 慢请求在切换版本后返回不得覆盖当前版本列表
  const gate = h.hold(`${base}/bug-versions/${version.id}/bugs`)
  const slowRefresh = h.bugs.refreshBugs()
  await gate.ready
  await h.bugs.selectBugVersion('v1')
  gate.release()
  await slowRefresh
  assert.deepEqual(h.bugs.bugs.value.map((b) => b.title), ['V1 原始问题'])

  h.controls.failReadPath = `${base}/bug-versions/v1/bugs`
  await assert.rejects(h.bugs.loadLatestBugsForExport(), /自建后端读取失败/)
})
