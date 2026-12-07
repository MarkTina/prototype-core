import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import assert from 'node:assert/strict'

export const apiBaseUrl = 'http://127.0.0.1:8080/api/v1'
export const base = '/api/v1/projects/example/branches/main'
export const pagePath = `${base}/page-descriptions/home`
export const manifestPath = `${base}/page-descriptions/manifest`
export const description = { screenId: 'home', purpose: '静态种子', structure: '', features: '', flowPosition: '', interactionRules: '', stateCriteria: '', edgeCases: '', acceptanceCriteria: '', developmentNotes: '', highlighted: false }
export const context = { provider: 'rest', apiBaseUrl, projectId: 'example', codeBranch: 'main', token: 'test-token' }

function parseIfMatch(headers) {
  const raw = headers?.['If-Match'] ?? headers?.['if-match']
  if (!raw) return null
  const clean = String(raw).replace(/"/g, '').trim()
  return clean ? Number(clean) : null
}

function bugUidFor(bug) {
  return bug.uid || `${bug.id}:${bug.createdAt}`
}

export async function storageHarness(t) {
  const local = new Map()
  const storage = { getItem: (key) => local.get(key) ?? null, setItem: (key, value) => local.set(key, value), removeItem: (key) => local.delete(key) }
  const previousWindow = globalThis.window
  globalThis.window = { localStorage: storage }
  t.after(() => { globalThis.window = previousWindow })

  // 内存态自建后端数据库（按 projectId/branchKey 隔离）。
  const state = {
    pageDescriptions: new Map(), // key -> { value, revision }
    annotations: new Map(),      // scopeId -> items[]
    testCases: new Map(),        // id -> item
    flows: { value: { version: '1.0.0', flows: [] }, revision: 0 },
    bugVersions: [],
    bugsByVersion: new Map([['v1', []]]),
  }
  const calls = []
  const controls = { failReadPath: '', gates: new Map() }
  const seeds = {
    descriptions: [description],
    annotations: [],
    flows: [],
    testCases: [{ id: 'TC-1', screenId: 'home', module: '模块', steps: ['步骤'] }],
  }

  function pageDescriptionManifest() {
    const scopes = {}
    const screens = {}
    for (const [scopeId, entry] of state.pageDescriptions.entries()) {
      const value = entry.value
      const updatedAt = value.updatedAt || '2026-01-01T00:00:00.000Z'
      scopes[scopeId] = value.highlighted
        ? { count: 1, updatedAt, highlighted: true, highlightColor: value.highlightColor || '#ef4444' }
        : { count: 1, updatedAt }
      const screenId = value.screenId
      screens[screenId] = { count: (screens[screenId]?.count ?? 0) + 1, updatedAt }
    }
    return { projectId: 'example', updatedAt: new Date().toISOString(), scopes, screens }
  }

  function annotationManifest() {
    const scopes = {}
    const screens = {}
    for (const [scopeId, items] of state.annotations.entries()) {
      if (!items.length) continue
      const updatedAt = new Date().toISOString()
      scopes[scopeId] = { count: items.length, updatedAt }
      const screenId = scopeId.split('__')[0]
      screens[screenId] = { count: (screens[screenId]?.count ?? 0) + items.length, updatedAt }
    }
    return { projectId: 'example', updatedAt: new Date().toISOString(), scopes, screens }
  }

  function testCaseManifest() {
    const scopes = {}
    const screens = {}
    for (const item of state.testCases.values()) {
      const scopeId = item.stateId ? `${item.screenId}__${item.stateId}` : item.screenId
      const updatedAt = item.updatedAt || new Date().toISOString()
      scopes[scopeId] = { count: (scopes[scopeId]?.count ?? 0) + 1, updatedAt }
      screens[item.screenId] = { count: (screens[item.screenId]?.count ?? 0) + 1, updatedAt }
    }
    return { projectId: 'example', updatedAt: new Date().toISOString(), scopes, screens }
  }

  function nextVersionBugId(versionId) {
    const items = state.bugsByVersion.get(versionId) ?? []
    const max = items.reduce((m, item) => {
      const match = String(item.id || '').match(/^BUG-(\d+)$/i)
      return match ? Math.max(m, Number(match[1])) : m
    }, 0)
    return `BUG-${String(max + 1).padStart(3, '0')}`
  }

  async function maybeGate(pathname) {
    const gate = controls.gates.get(pathname)
    if (!gate) return
    if (gate.skip > 0) {
      gate.skip -= 1
      return
    }
    controls.gates.delete(pathname)
    gate.reached()
    await gate.wait
  }

  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const text = String(input)
    if (text.startsWith('/')) {
      if (text.endsWith('page-descriptions.json')) return Response.json(seeds.descriptions)
      if (text.endsWith('annotations.json')) return Response.json(seeds.annotations)
      if (text.endsWith('test-cases.json')) return Response.json(seeds.testCases)
      return Response.json({ flows: seeds.flows })
    }
    const url = new URL(text)
    assert.equal(url.origin, 'http://127.0.0.1:8080', '测试禁止访问真实服务')
    const pathname = url.pathname
    const method = (options.method ?? 'GET').toUpperCase()
    const body = options.body ? JSON.parse(String(options.body)) : null
    calls.push({ pathname, method, body, headers: options.headers ?? {} })

    if (method === 'GET') {
      await maybeGate(pathname)
      if (pathname === controls.failReadPath) {
        return Response.json({ ok: false, error: { code: 'READ_ERROR', message: '自建后端读取失败' } }, { status: 500 })
      }
    }

    const prefixMatch = pathname.match(/^\/api\/v1\/projects\/([^/]+)\/branches\/([^/]+)(\/.*)$/)
    if (!prefixMatch) return Response.json({ ok: false, error: { code: 'NOT_FOUND', message: '路由不存在' } }, { status: 404 })
    const route = prefixMatch[3]

    if (route === '/initialize' && method === 'POST') {
      const summary = {
        pageDescriptions: { created: 0, unchanged: 0, protected: 0 },
        annotations: { created: 0, unchanged: 0, protected: 0 },
        testCases: { created: 0, unchanged: 0, protected: 0 },
        flows: 'unchanged',
      }
      for (const item of body.pageDescriptions ?? []) {
        const scopeId = item.stateId ? `${item.screenId}__${item.stateId}` : item.screenId
        const existing = state.pageDescriptions.get(scopeId)
        if (!existing) {
          state.pageDescriptions.set(scopeId, { value: item, revision: 1 })
          summary.pageDescriptions.created += 1
        } else if (existing.value.purpose === item.purpose) {
          summary.pageDescriptions.unchanged += 1
        } else {
          summary.pageDescriptions.protected += 1
        }
      }
      for (const item of body.testCases ?? []) {
        if (!state.testCases.has(item.id)) {
          state.testCases.set(item.id, { ...item, revision: 1 })
          summary.testCases.created += 1
        } else {
          summary.testCases.unchanged += 1
        }
      }
      return Response.json({ ok: true, data: { initializedAt: new Date().toISOString(), summary } })
    }

    if (route === '/page-descriptions/manifest' && method === 'GET') {
      return Response.json({ ok: true, data: pageDescriptionManifest() })
    }
    if (route === '/page-descriptions/sync' && method === 'POST') {
      const syncedScopes = []
      for (const item of body.items ?? []) {
        const scopeId = item.stateId ? `${item.screenId}__${item.stateId}` : item.screenId
        const prev = state.pageDescriptions.get(scopeId)?.revision ?? 0
        state.pageDescriptions.set(scopeId, { value: item, revision: prev + 1 })
        syncedScopes.push(scopeId)
      }
      return Response.json({ ok: true, data: { syncedScopes, skippedScopes: [], failedScopes: [], total: syncedScopes.length } })
    }
    const pdMatch = route.match(/^\/page-descriptions\/([^/]+)$/)
    if (pdMatch) {
      const scopeId = decodeURIComponent(pdMatch[1])
      if (method === 'GET') {
        const current = state.pageDescriptions.get(scopeId)
        return Response.json({ ok: true, data: current ? { exists: true, revision: current.revision, value: current.value } : { exists: false, revision: null, value: null } })
      }
      if (method === 'PUT') {
        const current = state.pageDescriptions.get(scopeId)
        const expected = body.expectedRevision ?? parseIfMatch(options.headers)
        if (current && expected !== current.revision) {
          return Response.json({ ok: false, error: { code: 'REVISION_CONFLICT', message: '页面描述已被其他协作者更新，请刷新后重试' } }, { status: 409 })
        }
        const nextRev = (current?.revision ?? 0) + 1
        state.pageDescriptions.set(scopeId, { value: body.value, revision: nextRev })
        return Response.json({ ok: true, data: { revision: nextRev, value: body.value, manifestEntry: pageDescriptionManifest().scopes[scopeId] } })
      }
    }

    if (route === '/annotations/manifest' && method === 'GET') {
      return Response.json({ ok: true, data: annotationManifest() })
    }
    const annListMatch = route.match(/^\/annotations\/([^/]+)$/)
    if (annListMatch) {
      const scopeId = decodeURIComponent(annListMatch[1])
      if (method === 'GET') {
        return Response.json({ ok: true, data: { scopeId, items: state.annotations.get(scopeId) ?? [] } })
      }
      if (method === 'POST') {
        const items = [...(state.annotations.get(scopeId) ?? []), { ...body, revision: 1 }]
        state.annotations.set(scopeId, items)
        return Response.json({ ok: true, data: items[items.length - 1] }, { status: 201 })
      }
    }

    if (route === '/flows') {
      if (method === 'GET') {
        return Response.json({ ok: true, data: { exists: state.flows.revision > 0, revision: state.flows.revision, version: '1.0.0', flows: state.flows.value.flows } })
      }
      if (method === 'PUT') {
        const expected = body.expectedRevision ?? parseIfMatch(options.headers)
        if (state.flows.revision > 0 && expected !== state.flows.revision) {
          return Response.json({ ok: false, error: { code: 'REVISION_CONFLICT', message: '流程已被其他协作者修改，请刷新后处理草稿' } }, { status: 409 })
        }
        const nextRev = state.flows.revision + 1
        state.flows = { value: { version: '1.0.0', flows: body.flows ?? [] }, revision: nextRev }
        return Response.json({ ok: true, data: { revision: nextRev, version: '1.0.0', flows: state.flows.value.flows } })
      }
    }

    if (route === '/test-cases/manifest' && method === 'GET') {
      return Response.json({ ok: true, data: testCaseManifest() })
    }
    if (route === '/test-cases' && method === 'GET') {
      const scopeId = url.searchParams.get('scopeId')
      const all = [...state.testCases.values()]
      const items = scopeId ? all.filter((item) => (item.stateId ? `${item.screenId}__${item.stateId}` : item.screenId) === scopeId) : all
      return Response.json({ ok: true, data: { items } })
    }
    if (route === '/test-cases' && method === 'POST') {
      const item = { ...body, revision: 1 }
      state.testCases.set(item.id, item)
      return Response.json({ ok: true, data: item }, { status: 201 })
    }
    const tcMatch = route.match(/^\/test-cases\/([^/]+)$/)
    if (tcMatch) {
      const id = decodeURIComponent(tcMatch[1])
      if (method === 'PUT') {
        const current = state.testCases.get(id)
        const expected = body.expectedRevision ?? parseIfMatch(options.headers)
        if (current && expected !== null && expected !== current.revision) {
          return Response.json({ ok: false, error: { code: 'REVISION_CONFLICT', message: '该测试用例已被其他协作者修改，请刷新后处理草稿' } }, { status: 409 })
        }
        const updated = { ...body, revision: (current?.revision ?? 0) + 1 }
        state.testCases.set(id, updated)
        return Response.json({ ok: true, data: updated })
      }
    }

    if (route === '/bug-versions') {
      if (method === 'GET') {
        return Response.json({ ok: true, data: { items: state.bugVersions } })
      }
      if (method === 'POST') {
        const name = String(body.name || '').trim()
        if (name.toLowerCase() === 'v1' || state.bugVersions.some((v) => v.name.toLowerCase() === name.toLowerCase())) {
          return Response.json({ ok: false, error: { code: 'VERSION_EXISTS', message: '提报版本名称已存在' } }, { status: 409 })
        }
        const created = { id: crypto.randomUUID().replace(/-/g, ''), name }
        state.bugVersions.push(created)
        state.bugsByVersion.set(created.id, [])
        return Response.json({ ok: true, data: created }, { status: 201 })
      }
    }

    const bugsListMatch = route.match(/^\/bug-versions\/([^/]+)\/bugs$/)
    if (bugsListMatch) {
      const versionId = decodeURIComponent(bugsListMatch[1])
      if (method === 'GET') {
        const items = state.bugsByVersion.get(versionId) ?? []
        const version = versionId === 'v1' ? { id: 'v1', name: 'V1' } : (state.bugVersions.find((v) => v.id === versionId) ?? { id: versionId, name: versionId })
        return Response.json({ ok: true, data: { version, items } })
      }
      if (method === 'POST') {
        const current = state.bugsByVersion.get(versionId) ?? []
        const now = new Date().toISOString()
        const created = {
          ...body,
          uid: `uid-${current.length + 1}-${Date.now()}`,
          id: nextVersionBugId(versionId),
          status: '待处理',
          revision: 1,
          createdAt: now,
          updatedAt: now,
          history: [],
        }
        state.bugsByVersion.set(versionId, [created, ...current])
        return Response.json({ ok: true, data: created }, { status: 201 })
      }
    }

    const bugStatusMatch = route.match(/^\/bug-versions\/([^/]+)\/bugs\/([^/]+)\/status$/)
    if (bugStatusMatch && method === 'POST') {
      const versionId = decodeURIComponent(bugStatusMatch[1])
      const bugUid = decodeURIComponent(bugStatusMatch[2])
      const list = state.bugsByVersion.get(versionId) ?? []
      const idx = list.findIndex((b) => bugUidFor(b) === bugUid)
      if (idx < 0) return Response.json({ ok: false, error: { code: 'NOT_FOUND', message: 'Bug 不存在' } }, { status: 404 })
      const target = list[idx]
      const expected = body.expectedRevision ?? parseIfMatch(options.headers)
      if (expected !== target.revision) {
        return Response.json({ ok: false, error: { code: 'REVISION_CONFLICT', message: 'Bug 状态冲突' } }, { status: 409 })
      }
      const next = { ...target, status: body.toStatus, fixerName: body.fixerName || target.fixerName, revision: target.revision + 1 }
      list[idx] = next
      return Response.json({ ok: true, data: next })
    }

    const bugItemMatch = route.match(/^\/bug-versions\/([^/]+)\/bugs\/([^/]+)$/)
    if (bugItemMatch) {
      const versionId = decodeURIComponent(bugItemMatch[1])
      const bugUid = decodeURIComponent(bugItemMatch[2])
      const list = state.bugsByVersion.get(versionId) ?? []
      const idx = list.findIndex((b) => bugUidFor(b) === bugUid)
      if (idx < 0) return Response.json({ ok: false, error: { code: 'NOT_FOUND', message: 'Bug 不存在' } }, { status: 404 })
      const target = list[idx]
      if (method === 'PUT') {
        const expected = body.expectedRevision ?? parseIfMatch(options.headers)
        if (expected !== target.revision) {
          return Response.json({ ok: false, error: { code: 'REVISION_CONFLICT', message: 'Bug 已被更新，请刷新' } }, { status: 409 })
        }
        const next = { ...target, ...body, revision: target.revision + 1 }
        list[idx] = next
        return Response.json({ ok: true, data: next })
      }
      if (method === 'DELETE') {
        list.splice(idx, 1)
        return Response.json({ ok: true, data: { deleted: true } })
      }
    }

    return Response.json({ ok: false, error: { code: 'NOT_FOUND', message: `未处理的 Mock 接口：${method} ${route}` } }, { status: 404 })
  })

  const server = await createServer({ configFile: false, plugins: [vue()], server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  t.after(() => server.close())
  const adapter = await server.ssrLoadModule('/src/core/productAdapter.ts')
  adapter.configurePrototypeRuntime({ collaboration: context })
  adapter.configurePrototypeProduct({
    pages: ['home', 'other'].map((id) => ({ id, platform: 'mobile', code: id, title: id, subtitle: '', icon: {} })),
    states: {},
    copy: { zh: {}, en: {} },
    flows: { version: '1.0.0', flows: [] },
  })
  const client = await server.ssrLoadModule('/src/prototype/annotationClient.ts')
  const store = await server.ssrLoadModule('/src/prototype/collaborationStore.ts')
  const prototype = await server.ssrLoadModule('/src/prototype/usePrototype.ts')
  const stateApi = { ...prototype.usePrototypeContext(), ...prototype.useFlowEditorContext() }
  const cases = (await server.ssrLoadModule('/src/tools/test-cases/useTestCases.ts')).useTestCases()
  const bugs = (await server.ssrLoadModule('/src/tools/bugs/useProductBugs.ts')).useProductBugs()

  function hold(pathname, skip = 0) {
    let reached
    let release
    const ready = new Promise((resolve) => { reached = resolve })
    const wait = new Promise((resolve) => { release = resolve })
    controls.gates.set(pathname, { reached, wait, skip })
    return { ready, release }
  }

  return { local, storage, backend: state, calls, controls, seeds, client, store, state: stateApi, cases, bugs, adapter, hold }
}
