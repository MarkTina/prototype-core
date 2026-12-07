import type { AnnotationManifest, CollaborationDataKind, MainFlow, PrototypeAnnotation, PrototypePageDescription, PrototypeTestCase } from '../types/prototype'
import { getCollaborationContext, readCollaborationCache, readScopedCollaborationCache } from './collaborationStore'
import { createSerialQueue, remoteInitializationDecision, jsonValuesEqual } from './collaborationPolicy'
import { CollaborationConflictError, readGiteeJson, writeGiteeJson, validateCollaborationManifest } from './giteeContents.mjs'
import {
  restGetAnnotationsManifest,
  restGetFlows,
  restGetPageDescription,
  restGetPageDescriptionManifest,
  restGetTestCasesManifest,
  restListAnnotations,
  restListTestCases,
  restPutFlows,
  restPutPageDescription,
} from './restApiClient'
export { CollaborationConflictError } from './giteeContents.mjs'

export interface RemotePayload<T> {
  value: T
  sha: string
  legacy: boolean
}

export type AnnotationOperation = '新增' | '编辑' | '删除' | '同步索引'
export type PageDescriptionOperation = '保存' | '同步索引'
export type TestCaseOperation = '新增' | '编辑' | '删除'
export type RemoteInitializationResult = 'created' | 'unchanged' | 'protected'

const enqueue = createSerialQueue()
export const annotationRemoteEnabled = getCollaborationContext().remoteReadable

function kindPath(kind: CollaborationDataKind) {
  if (kind === 'pageDescriptions') return 'page-descriptions'
  if (kind === 'testCases') return 'test-cases'
  return kind
}

function dataPath(kind: CollaborationDataKind, scopeId?: string) {
  const context = getCollaborationContext()
  const base = `projects/${context.projectId}/branches/${context.branchKey}`
  return kind === 'flows' ? `${base}/flows.json` : `${base}/${kindPath(kind)}/${scopeId ?? 'manifest'}.json`
}

function legacyPath(kind: CollaborationDataKind, scopeId?: string) {
  const { projectId } = getCollaborationContext()
  if (kind === 'flows' || kind === 'testCases') return null
  if (kind === 'annotations') return scopeId ? `projects/${projectId}/annotations/${scopeId}.json` : `projects/${projectId}/manifest.json`
  return scopeId ? `projects/${projectId}/page-descriptions/${scopeId}.json` : `projects/${projectId}/page-descriptions/manifest.json`
}

function initializationMarkerPath() {
  const { projectId, branchKey } = getCollaborationContext()
  return `projects/${projectId}/branches/${branchKey}/initialization.json`
}

async function requestGiteeFile(path: string): Promise<RemotePayload<unknown> | null> {
  const context = getCollaborationContext()
  if (!context.remoteReadable) return null
  const file = await readGiteeJson(context, path)
  return file ? { ...file, legacy: false } : null
}

async function loadRemote<T>(kind: CollaborationDataKind, scopeId?: string): Promise<RemotePayload<T> | null> {
  const current = await requestGiteeFile(dataPath(kind, scopeId))
  if (current) {
    validateRemoteShape(kind, scopeId, current.value)
    return current as RemotePayload<T>
  }
  if (getCollaborationContext().codeBranch !== 'main') return null
  const fallbackPath = legacyPath(kind, scopeId)
  if (!fallbackPath) return null
  const legacy = await requestGiteeFile(fallbackPath)
  if (legacy) validateRemoteShape(kind, scopeId, legacy.value)
  return legacy ? { ...legacy, legacy: true } as RemotePayload<T> : null
}

function validateRemoteShape(kind: CollaborationDataKind, scopeId: string | undefined, value: unknown) {
  if ((kind === 'annotations' || kind === 'testCases') && scopeId) {
    if (!Array.isArray(value)) throw new Error('Gitee 协作正文格式无效，预期为数组')
  } else if (kind !== 'flows' && !scopeId) {
    validateCollaborationManifest(value)
  }
}

async function writeAndVerifyJson<T>(path: string, value: T, sha: string | null, message: string, errorMessage: string): Promise<RemotePayload<T>> {
  const context = getCollaborationContext()
  if (context.remoteWritable) await writeGiteeJson(context, path, value, sha, message)
  const saved = await requestGiteeFile(path)
  if (!saved || !jsonValuesEqual(saved.value, value)) throw new Error(errorMessage)
  return saved as RemotePayload<T>
}

function commitMessage(scopeId: string, authorName: string, operation: string, kind: CollaborationDataKind) {
  const label = kind === 'annotations' ? 'annotations' : kind === 'pageDescriptions' ? 'page description' : kind === 'testCases' ? 'test cases' : 'flows'
  return [`docs: update ${scopeId} ${label}`, '', `提交人：${authorName}`, `范围：${scopeId}`, `操作：${operation}`].join('\n')
}

async function saveRemote<T>(kind: 'pageDescriptions' | 'flows', value: T, scopeId: string, authorName: string, operation: string, expectedRevision?: string | null) {
  return enqueue(`${kind}:${scopeId}`, async () => {
    const path = dataPath(kind, scopeId || undefined)
    const current = await requestGiteeFile(path)
    const existing = current ?? await loadRemote<T>(kind, scopeId || undefined)
    const cached = kind === 'flows' ? readCollaborationCache(kind) : readScopedCollaborationCache(kind).scopes[scopeId]
    const baseline = expectedRevision !== undefined ? expectedRevision : cached?.baseRevision !== undefined ? cached.baseRevision : cached?.revision ?? null
    // 内容相同可恢复索引；有差异时必须核对编辑基线，不能用最新 SHA 替旧草稿解锁。
    if (existing && jsonValuesEqual(existing.value, value)) return existing as RemotePayload<T>
    if ((existing?.sha ?? null) !== baseline) throw new CollaborationConflictError()
    return writeAndVerifyJson(path, value, current?.sha ?? null, commitMessage(scopeId || 'all', authorName, operation, kind), 'Gitee 写入后精确回读不一致')
  })
}

export function ensureRemoteData(kind: CollaborationDataKind, scopeId: string | undefined, value: unknown, authorName: string): Promise<RemoteInitializationResult> {
  return enqueue(`${kind}:${scopeId ?? 'root'}:initialize`, async () => {
    const path = dataPath(kind, scopeId)
    const current = await requestGiteeFile(path)
    const existing = current ?? await loadRemote(kind, scopeId)
    // 旧目录也是可读真值，初始化不能用种子隐式迁移并覆盖它。
    if (existing) {
      validateRemoteShape(kind, scopeId, existing.value)
      return remoteInitializationDecision(existing.value, value)
    }
    await writeAndVerifyJson(path, value, null, commitMessage(scopeId ?? 'all', authorName, '初始化', kind), 'Gitee 初始化后精确回读不一致')
    return 'created'
  })
}

export async function hasRemoteInitializationMarker() {
  return Boolean(await requestGiteeFile(initializationMarkerPath()))
}

export function ensureRemoteInitializationMarker(value: unknown, authorName: string) {
  return enqueue('initialization:marker', async () => {
    const path = initializationMarkerPath()
    const current = await requestGiteeFile(path)
    if (current) return remoteInitializationDecision(current.value, value)
    await writeAndVerifyJson(path, value, null, commitMessage('all', authorName, '初始化完成', 'flows'), 'Gitee 初始化标记回读不一致')
    return 'created' as const
  })
}

async function saveManifest(kind: 'annotations' | 'pageDescriptions' | 'testCases', manifest: AnnotationManifest, authorName: string, scopeId: string) {
  return enqueue(`${kind}:manifest`, async () => {
    const path = dataPath(kind)
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const current = await requestGiteeFile(path)
      const legacy = !current && getCollaborationContext().codeBranch === 'main' ? await loadRemote<AnnotationManifest>(kind) : null
      const remoteManifest = (current ?? legacy)?.value as AnnotationManifest | undefined
      if (remoteManifest !== undefined) validateRemoteShape(kind, undefined, remoteManifest)
      const screenId = scopeId.split('__')[0] as keyof AnnotationManifest['screens']
      const scopes = { ...(remoteManifest?.scopes ?? {}), [scopeId]: manifest.scopes?.[scopeId] ?? { count: 0, updatedAt: new Date().toISOString() } }
      const count = Object.entries(scopes).reduce((sum, [id, entry]) => sum + (id === screenId || id.startsWith(`${screenId}__`) ? entry.count : 0), 0)
      const next: AnnotationManifest = {
        ...(remoteManifest ?? manifest),
        projectId: manifest.projectId,
        updatedAt: new Date().toISOString(),
        scopes,
        screens: { ...(remoteManifest?.screens ?? {}), [screenId]: { count, updatedAt: new Date().toISOString() } },
      }
      const oldEntry = remoteManifest?.scopes?.[scopeId]
      if (oldEntry && jsonValuesEqual({ ...oldEntry, updatedAt: '' }, { ...scopes[scopeId], updatedAt: '' }) && remoteManifest?.screens[screenId]?.count === count) {
        return (current ?? legacy) as RemotePayload<AnnotationManifest>
      }
      try {
        return await writeAndVerifyJson(path, next, current?.sha ?? null, commitMessage(scopeId, authorName, '同步索引', kind), 'Gitee 索引写入后精确回读不一致')
      } catch (error) {
        if (!(error instanceof CollaborationConflictError) || attempt === 1) throw error
      }
    }
    return null
  })
}

async function updateRemoteScopedArray<T extends { id: string }>(
  kind: 'annotations' | 'testCases',
  scopeId: string,
  authorName: string,
  operation: string,
  transform: (remoteValue: T[]) => T[],
  mismatchError: string,
  expected?: T[],
) {
  return enqueue(`${kind}:${scopeId}`, async () => {
    const path = dataPath(kind, scopeId)
    const current = await requestGiteeFile(path)
    const legacy = !current && kind === 'annotations' && getCollaborationContext().codeBranch === 'main' ? await loadRemoteScreenAnnotations(scopeId) : null
    const remoteValue = (current ?? legacy)?.value
    if (remoteValue !== undefined) validateRemoteShape(kind, scopeId, remoteValue)
    if (expected) {
      const desired = transform(expected)
      const ids = new Set([...expected, ...desired].map((item) => item.id))
      for (const id of ids) {
        const before = expected.find((item) => item.id === id)
        const after = desired.find((item) => item.id === id)
        const remote = Array.isArray(remoteValue) ? remoteValue.find((item) => item.id === id) : undefined
        if (!jsonValuesEqual(before, after) && !jsonValuesEqual(remote, after) && !jsonValuesEqual(remote, before)) {
          throw new CollaborationConflictError('该注释已被其他协作者修改，请刷新后处理草稿')
        }
      }
    }
    const next = transform(Array.isArray(remoteValue) ? (remoteValue as T[]) : [])
    return writeAndVerifyJson(path, next, current?.sha ?? null, commitMessage(scopeId, authorName, operation, kind), mismatchError)
  })
}

const isRestMode = () => getCollaborationContext().provider === 'rest'

export const loadRemoteAnnotationManifest = async (): Promise<RemotePayload<AnnotationManifest> | null> =>
  isRestMode() ? { value: await restGetAnnotationsManifest(), sha: '', legacy: false } : loadRemote<AnnotationManifest>('annotations')
export const loadRemoteScreenAnnotations = (scopeId: string) =>
  isRestMode() ? restListAnnotations(scopeId) : loadRemote<PrototypeAnnotation[]>('annotations', scopeId)
export const updateRemoteScreenAnnotations = (scopeId: string, authorName: string, operation: AnnotationOperation, transform: (remoteValue: PrototypeAnnotation[]) => PrototypeAnnotation[], expected?: PrototypeAnnotation[]) =>
  updateRemoteScopedArray('annotations', scopeId, authorName, operation, transform, '注释写入后精确回读不一致', expected)
export const saveRemoteAnnotationManifest = async (manifest: AnnotationManifest, authorName: string, scopeId: string): Promise<RemotePayload<AnnotationManifest> | null> =>
  isRestMode() ? { value: await restGetAnnotationsManifest(), sha: '', legacy: false } : saveManifest('annotations', manifest, authorName, scopeId)

export const loadRemotePageDescriptionManifest = async (): Promise<RemotePayload<AnnotationManifest> | null> =>
  isRestMode() ? { value: await restGetPageDescriptionManifest(), sha: '', legacy: false } : loadRemote<AnnotationManifest>('pageDescriptions')
export const loadRemotePageDescription = (scopeId: string) =>
  isRestMode() ? restGetPageDescription(scopeId) : loadRemote<PrototypePageDescription>('pageDescriptions', scopeId)
export const saveRemotePageDescription = (scopeId: string, authorName: string, value: PrototypePageDescription, expectedRevision?: string | null) =>
  isRestMode() ? restPutPageDescription(scopeId, authorName, value, expectedRevision) : saveRemote('pageDescriptions', value, scopeId, authorName, '保存', expectedRevision)
export const saveRemotePageDescriptionManifest = async (manifest: AnnotationManifest, authorName: string, scopeId: string): Promise<RemotePayload<AnnotationManifest> | null> =>
  isRestMode() ? { value: await restGetPageDescriptionManifest(), sha: '', legacy: false } : saveManifest('pageDescriptions', manifest, authorName, scopeId)

export const loadRemoteTestCaseManifest = async (): Promise<RemotePayload<AnnotationManifest> | null> =>
  isRestMode() ? { value: await restGetTestCasesManifest(), sha: '', legacy: false } : loadRemote<AnnotationManifest>('testCases')
export const loadRemoteTestCases = (scopeId?: string) =>
  isRestMode() ? restListTestCases(scopeId) : loadRemote<PrototypeTestCase[]>('testCases', scopeId)
export const updateRemoteTestCases = (scopeId: string, authorName: string, operation: TestCaseOperation, transform: (remoteValue: PrototypeTestCase[]) => PrototypeTestCase[]) =>
  updateRemoteScopedArray('testCases', scopeId, authorName, operation, transform, '测试用例写入后精确回读不一致')
export const saveRemoteTestCaseManifest = async (manifest: AnnotationManifest, authorName: string, scopeId: string): Promise<RemotePayload<AnnotationManifest> | null> =>
  isRestMode() ? { value: await restGetTestCasesManifest(), sha: '', legacy: false } : saveManifest('testCases', manifest, authorName, scopeId)

export const loadRemoteFlows = () =>
  isRestMode() ? restGetFlows() : loadRemote<{ version?: string; flows?: MainFlow[] }>('flows')
export const saveRemoteFlows = (authorName: string, flows: MainFlow[], expectedRevision?: string | null) =>
  isRestMode() ? restPutFlows(authorName, flows, expectedRevision) : saveRemote('flows', { version: '1.0.0', flows }, '', authorName, '保存', expectedRevision)
