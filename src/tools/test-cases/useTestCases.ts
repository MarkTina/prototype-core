import { computed, ref } from 'vue'
import type { CollaborationManifest, CollaborationSourceState, PrototypeTestCase } from '../../types/prototype'
import { getPrototypeProduct, getPrototypeRuntime } from '../../core/productAdapter'
import {
  CollaborationConflictError,
  loadRemoteTestCaseManifest,
  loadRemoteTestCases,
  type TestCaseOperation,
} from '../../prototype/annotationClient'
import {
  getCollaborationContext,
  readScopedCollaborationCache,
  writeScopedCollaborationCache,
} from '../../prototype/collaborationStore'
import {
  commitRestTestCaseRevisions,
  restCreateTestCase,
  restDeleteTestCase,
  restGetTestCasesManifest,
  restListTestCases,
  restUpdateTestCase,
} from '../../prototype/restApiClient'
import { buildScopedManifest, markScopedRefreshError } from '../../prototype/scopedSync'
import {
  applyTestCaseChange,
  buildTestCaseScopes,
  normalizeTestCases,
  orderTestCases,
  testCaseScopeId,
  type TestCaseScope,
} from './model'

const testCases = ref<PrototypeTestCase[]>([])
const testCaseManifest = ref<CollaborationManifest | null>(null)
const selectedScopeId = ref('')
const initialized = ref(false)
const editing = ref(false)
const sourceState = ref<CollaborationSourceState>({ source: 'local-seed', status: 'idle' })
const product = getPrototypeProduct()
const collaboration = getCollaborationContext()
const remoteSource = 'rest' as const
const remoteLabel = '自建后端'
let refreshVersion = 0

function setSource(source: CollaborationSourceState['source'], status: CollaborationSourceState['status'], message = '', syncedAt?: string) {
  sourceState.value = { source, status, ...(message ? { message } : {}), ...(syncedAt ? { syncedAt } : {}) }
}

async function loadLocalSeed() {
  try {
    const baseUrl = getPrototypeRuntime().baseUrl ?? '/'
    const response = await fetch(`${baseUrl.replace(/\/?$/, '/')}test-cases.json`, { cache: 'no-store' })
    return response.ok ? normalizeTestCases(await response.json()) : []
  } catch {
    return []
  }
}

function replaceScope(scopeId: string, value: PrototypeTestCase[]) {
  testCases.value = [
    ...testCases.value.filter((item) => testCaseScopeId(item.screenId, item.stateId) !== scopeId),
    ...value,
  ]
}

function updateLocalManifest(scopeId: string, count: number) {
  const screenId = scopeId.split('__')[0]
  const screenScopeIds = [...new Set([...Object.keys(testCaseManifest.value?.scopes ?? {}), scopeId])].filter(
    (id) => id === screenId || id.startsWith(`${screenId}__`),
  )
  testCaseManifest.value = buildScopedManifest(testCaseManifest.value, collaboration.projectId, screenId, scopeId, { count }, screenScopeIds)
}

async function initializeTestCases() {
  if (initialized.value) return
  const seed = await loadLocalSeed()
  const cache = readScopedCollaborationCache<PrototypeTestCase[]>('testCases')
  const cachedScopeIds = new Set(Object.keys(cache.scopes))
  const cached = Object.values(cache.scopes).flatMap((entry) => normalizeTestCases(entry.value))
  testCases.value = [...seed.filter((item) => !cachedScopeIds.has(testCaseScopeId(item.screenId, item.stateId))), ...cached]
  setSource(cachedScopeIds.size ? 'local-cache' : 'local-seed', 'idle', cachedScopeIds.size ? '已加载测试用例本地缓存' : '')
  const defaultScreen = product.pages[0]
  const defaultState = defaultScreen ? product.states[defaultScreen.id]?.[0]?.id : undefined
  selectedScopeId.value = defaultScreen ? testCaseScopeId(defaultScreen.id, defaultState) : ''
  initialized.value = true
  if (!collaboration.remoteReadable) {
    setSource(cachedScopeIds.size ? 'local-cache' : 'local-seed', 'idle', collaboration.unavailableReason)
    return
  }
  try {
    await refreshTestCases(false)
  } catch (error) {
    setSource(cachedScopeIds.size ? 'local-cache' : 'local-seed', 'error', error instanceof Error ? error.message : '测试用例初始化失败')
  }
}

async function selectTestCaseScope(screenId: string, stateId?: string) {
  selectedScopeId.value = testCaseScopeId(screenId, stateId)
  if (initialized.value && collaboration.remoteReadable) await refreshTestCases(false)
}

async function refreshTestCases(fromPolling = false) {
  if (!initialized.value || !collaboration.remoteReadable || !selectedScopeId.value) return
  if (editing.value) {
    setSource(sourceState.value.source, 'idle', '检测到未保存编辑，已暂缓轮询覆盖')
    return
  }
  setSource(sourceState.value.source, 'syncing')
  const scopeId = selectedScopeId.value
  const version = ++refreshVersion
  const mayApply = () => version === refreshVersion && scopeId === selectedScopeId.value && !editing.value
  try {
    const [manifest, remote] = await Promise.all([loadRemoteTestCaseManifest(), loadRemoteTestCases(scopeId)])
    if (!mayApply()) return
    testCaseManifest.value = manifest?.value ?? null
    const cached = readScopedCollaborationCache<PrototypeTestCase[]>('testCases').scopes[scopeId]
    if (!remote && !manifest?.value.scopes?.[scopeId]) {
      if (cached?.status === 'pending') {
        setSource('local-cache', 'idle', `${remoteLabel} 当前 Scope 不存在，本地缓存待推送`)
        return
      }
      writeScopedCollaborationCache('testCases', scopeId, [], null, new Date().toISOString(), 'synced')
      replaceScope(scopeId, [])
      setSource(remoteSource, 'success', '', new Date().toISOString())
      return
    }
    if (!remote) throw new Error(`${remoteLabel} 测试用例数据不存在：${scopeId}`)
    const [screenId, stateId] = scopeId.split('__')
    const canonical = normalizeTestCases(remote.value).map((item) => ({ ...item, screenId, stateId }))
    const syncedAt = new Date().toISOString()
    if (cached?.status === 'pending') {
      setSource('local-cache', 'idle', `已读取 ${remoteLabel}，本地缓存仍有待推送修改`, syncedAt)
      return
    }
    writeScopedCollaborationCache('testCases', scopeId, canonical, remote.sha, syncedAt, 'synced')
    if (remote.revisions) commitRestTestCaseRevisions(remote.revisions)
    replaceScope(scopeId, canonical)
    setSource(remoteSource, 'success', '', syncedAt)
  } catch (error) {
    if (!mayApply()) return
    const { cached, message } = markScopedRefreshError<PrototypeTestCase[]>('testCases', scopeId, error, '测试用例同步失败')
    setSource(cached ? 'local-cache' : sourceState.value.source, 'error', message)
  }
}

async function saveTestCase(operation: TestCaseOperation, target: PrototypeTestCase) {
  const scopeId = testCaseScopeId(target.screenId, target.stateId)
  const author = target.authorName?.trim() || '未署名'
  refreshVersion += 1
  if (!collaboration.remoteWritable) {
    const next = applyTestCaseChange(testCases.value.filter((item) => testCaseScopeId(item.screenId, item.stateId) === scopeId), operation, target)
    replaceScope(scopeId, next)
    const cached = readScopedCollaborationCache<PrototypeTestCase[]>('testCases').scopes[scopeId]
    const entry = writeScopedCollaborationCache('testCases', scopeId, next, cached?.revision ?? null, cached?.lastRemoteSyncAt ?? null, 'pending')
    updateLocalManifest(scopeId, next.length)
    setSource('local-cache', 'success', entry.persistence === 'session' ? '浏览器存储不可用，草稿仅在本次会话保留，刷新后可能丢失' : `${collaboration.unavailableReason || '自建后端当前不可写'}，修改尚未同步`)
    return true
  }
  setSource(sourceState.value.source, 'syncing')
  try {
    if (operation === '新增') await restCreateTestCase(target, author)
    else if (operation === '编辑') await restUpdateTestCase(target, author)
    else await restDeleteTestCase(target.id, author)
    const [latest, manifest] = await Promise.all([restListTestCases(scopeId), restGetTestCasesManifest()])
    const canonical = normalizeTestCases(latest.value).map((item) => ({ ...item, screenId: target.screenId, stateId: target.stateId }))
    const syncedAt = new Date().toISOString()
    replaceScope(scopeId, canonical)
    testCaseManifest.value = manifest
    writeScopedCollaborationCache('testCases', scopeId, canonical, latest.sha, syncedAt, 'synced')
    commitRestTestCaseRevisions(latest.revisions)
    refreshVersion += 1
    setSource('rest', 'success', '', syncedAt)
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : '测试用例保存失败'
    setSource(sourceState.value.source, error instanceof CollaborationConflictError ? 'conflict' : 'error', message)
    return false
  }
}

async function loadAllTestCasesForExport() {
  if (!collaboration.remoteReadable) return orderTestCases(testCases.value, scopes('zh'))
  const [manifest, remoteAll] = await Promise.all([restGetTestCasesManifest(), restListTestCases()])
  testCaseManifest.value = manifest
  const normalized = normalizeTestCases(remoteAll.value)
  return orderTestCases(normalized, buildTestCaseScopes(product.pages, product.states, product.copy.zh, normalized))
}

function scopes(lang: 'zh' | 'en'): TestCaseScope[] {
  return buildTestCaseScopes(product.pages, product.states, product.copy[lang], testCases.value)
}

export function useTestCases() {
  return {
    testCases,
    testCaseManifest,
    selectedScopeId,
    initialized,
    sourceState,
    selectedScopeCases: computed(() => testCases.value.filter((item) => testCaseScopeId(item.screenId, item.stateId) === selectedScopeId.value)),
    scopes,
    initializeTestCases,
    selectTestCaseScope,
    refreshTestCases,
    saveTestCase,
    loadAllTestCasesForExport,
    setTestCaseEditing(value: boolean) {
      if (editing.value !== value) refreshVersion += 1
      editing.value = value
      if (value && sourceState.value.status === 'syncing') setSource(sourceState.value.source, 'idle', '正在编辑，已暂缓远端刷新')
    },
  }
}
