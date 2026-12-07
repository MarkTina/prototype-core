import type {
  AnnotationManifest,
  MainFlow,
  PageDescriptionJsonSyncResult,
  PrototypeAnnotation,
  PrototypePageDescription,
  PrototypeTestCase,
} from '../types/prototype'
import type { BugReportVersion } from '../tools/bugs/bugPolicy'
import type { ProductBug, ProductBugAttachment } from '../tools/bugs/types'
import { getCollaborationContext } from './collaborationStore'
import { CollaborationConflictError } from './collaborationPolicy'

interface ApiEnvelope<T> {
  ok: boolean
  data?: T
  error?: {
    code?: string
    message?: string
    details?: Record<string, unknown>
  }
}

export interface RestInitializePayload {
  codeBranch: string
  authorName: string
  pageDescriptions: PrototypePageDescription[]
  annotations: PrototypeAnnotation[]
  testCases: PrototypeTestCase[]
  flows: { version: string; flows: MainFlow[] }
}

export interface RestInitializeResult {
  initializedAt: string
  summary: {
    pageDescriptions: { created: number; unchanged: number; protected: number }
    annotations: { created: number; unchanged: number; protected: number }
    testCases: { created: number; unchanged: number; protected: number }
    flows: 'created' | 'unchanged' | 'protected'
  }
}

const annotationRevisions = new Map<string, number>()
const testCaseRevisions = new Map<string, number>()

function branchBasePath() {
  const ctx = getCollaborationContext()
  return `${ctx.apiBaseUrl}/projects/${encodeURIComponent(ctx.projectId)}/branches/${encodeURIComponent(ctx.branchKey)}`
}

function recordKey(kind: 'ann' | 'tc', scopeOrEmpty: string, id: string) {
  const ctx = getCollaborationContext()
  return `${ctx.apiBaseUrl}|${ctx.projectId}|${ctx.branchKey}|${kind}|${scopeOrEmpty}|${id}`
}

export function parseRevisionNumber(value: string | number | null | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim())
    if (Number.isInteger(parsed) && parsed >= 0) return parsed
  }
  return null
}

async function requestRestApi<T>(
  url: string,
  options: {
    method?: string
    body?: unknown
    operatorName?: string
    expectedRevision?: number | null
    bugDeleteCode?: string
  } = {},
): Promise<T> {
  const ctx = getCollaborationContext()
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData
  const headers: Record<string, string> = {}
  if (ctx.token) headers.Authorization = `Bearer ${ctx.token}`
  if (options.operatorName?.trim()) headers['X-Operator-Name'] = encodeURIComponent(options.operatorName.trim())
  if (options.bugDeleteCode?.trim()) headers['X-Bug-Delete-Code'] = options.bugDeleteCode.trim()
  if (options.expectedRevision !== undefined && options.expectedRevision !== null) {
    headers['If-Match'] = `"${options.expectedRevision}"`
  }
  if (!isForm && options.body !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8'
  }

  const response = await fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body),
  })

  let payload: ApiEnvelope<T> | null = null
  try {
    payload = (await response.json()) as ApiEnvelope<T>
  } catch {
    payload = null
  }

  if (!response.ok || !payload?.ok) {
    const code = payload?.error?.code
    const message = payload?.error?.message || `远端协作接口请求失败（HTTP ${response.status}）`
    if (response.status === 409 && code === 'REVISION_CONFLICT') {
      throw new CollaborationConflictError(message)
    }
    throw new Error(message)
  }

  return payload.data as T
}

export async function restInitialize(payload: RestInitializePayload): Promise<RestInitializeResult> {
  return requestRestApi<RestInitializeResult>(`${branchBasePath()}/initialize`, {
    method: 'POST',
    body: payload,
    operatorName: payload.authorName,
  })
}

// --- 页面描述 ---

export async function restGetPageDescriptionManifest(): Promise<AnnotationManifest> {
  return requestRestApi<AnnotationManifest>(`${branchBasePath()}/page-descriptions/manifest`)
}

export async function restGetPageDescription(scopeId: string): Promise<{ value: PrototypePageDescription; sha: string; legacy: boolean } | null> {
  const data = await requestRestApi<{ exists: boolean; revision: number | null; value: PrototypePageDescription | null }>(
    `${branchBasePath()}/page-descriptions/${encodeURIComponent(scopeId)}`,
  )
  if (!data.exists || !data.value) return null
  return {
    value: data.value,
    sha: data.revision !== null ? String(data.revision) : '',
    legacy: false,
  }
}

export async function restPutPageDescription(
  scopeId: string,
  authorName: string,
  value: PrototypePageDescription,
  expectedRevision?: string | number | null,
): Promise<{ value: PrototypePageDescription; sha: string; legacy: boolean; manifestEntry?: AnnotationManifest['screens'][string] }> {
  const rev = parseRevisionNumber(expectedRevision)
  const data = await requestRestApi<{
    revision: number
    value: PrototypePageDescription
    manifestEntry: AnnotationManifest['screens'][string]
  }>(`${branchBasePath()}/page-descriptions/${encodeURIComponent(scopeId)}`, {
    method: 'PUT',
    operatorName: authorName,
    expectedRevision: rev,
    body: {
      expectedRevision: rev,
      authorName,
      value,
    },
  })
  return {
    value: data.value,
    sha: String(data.revision),
    legacy: false,
    manifestEntry: data.manifestEntry,
  }
}

export async function restSyncPageDescriptions(
  scopeIds: string[],
  items: PrototypePageDescription[],
  authorName: string,
): Promise<PageDescriptionJsonSyncResult> {
  const ctx = getCollaborationContext()
  return requestRestApi<PageDescriptionJsonSyncResult>(`${branchBasePath()}/page-descriptions/sync`, {
    method: 'POST',
    operatorName: authorName,
    body: {
      codeBranch: ctx.codeBranch,
      authorName,
      scopeIds,
      items,
    },
  })
}

// --- 注释 ---

type RestAnnotation = PrototypeAnnotation & { revision?: number }

export async function restGetAnnotationsManifest(): Promise<AnnotationManifest> {
  return requestRestApi<AnnotationManifest>(`${branchBasePath()}/annotations/manifest`)
}

export async function restListAnnotations(scopeId: string): Promise<{ value: PrototypeAnnotation[]; sha: string; legacy: boolean }> {
  const data = await requestRestApi<{ scopeId: string; items: RestAnnotation[] }>(
    `${branchBasePath()}/annotations/${encodeURIComponent(scopeId)}`,
  )
  const items = (data.items ?? []).map((item) => {
    if (typeof item.revision === 'number') {
      annotationRevisions.set(recordKey('ann', scopeId, item.id), item.revision)
    }
    const { revision: _rev, ...clean } = item
    return clean as PrototypeAnnotation
  })
  const revSummary = (data.items ?? []).map((item) => `${item.id}:${item.revision ?? 0}`).join(',')
  return { value: items, sha: revSummary, legacy: false }
}

export async function restCreateAnnotation(scopeId: string, item: PrototypeAnnotation, authorName: string): Promise<PrototypeAnnotation> {
  const created = await requestRestApi<RestAnnotation>(`${branchBasePath()}/annotations/${encodeURIComponent(scopeId)}`, {
    method: 'POST',
    operatorName: authorName,
    body: {
      id: item.id,
      screenId: item.screenId,
      stateId: item.stateId ?? null,
      x: item.x,
      y: item.y,
      featureName: item.featureName,
      featureDescription: item.featureDescription,
      specialNote: item.specialNote,
      color: item.color ?? null,
      authorName,
    },
  })
  if (typeof created.revision === 'number') {
    annotationRevisions.set(recordKey('ann', scopeId, created.id), created.revision)
  }
  const { revision: _rev, ...clean } = created
  return clean as PrototypeAnnotation
}

export async function restPatchAnnotation(
  scopeId: string,
  annotationId: string,
  patch: Partial<Pick<PrototypeAnnotation, 'x' | 'y' | 'featureName' | 'featureDescription' | 'specialNote' | 'color'>>,
  authorName: string,
): Promise<PrototypeAnnotation> {
  const expectedRevision = annotationRevisions.get(recordKey('ann', scopeId, annotationId))
  if (!expectedRevision) throw new Error('注释版本基线缺失，请先刷新后重试')
  const updated = await requestRestApi<RestAnnotation>(
    `${branchBasePath()}/annotations/${encodeURIComponent(scopeId)}/${encodeURIComponent(annotationId)}`,
    {
      method: 'PATCH',
      operatorName: authorName,
      expectedRevision,
      body: {
        expectedRevision,
        ...patch,
        authorName,
      },
    },
  )
  if (typeof updated.revision === 'number') {
    annotationRevisions.set(recordKey('ann', scopeId, updated.id), updated.revision)
  }
  const { revision: _rev, ...clean } = updated
  return clean as PrototypeAnnotation
}

export async function restDeleteAnnotation(scopeId: string, annotationId: string, authorName: string): Promise<void> {
  const expectedRevision = annotationRevisions.get(recordKey('ann', scopeId, annotationId))
  const query = expectedRevision ? `?expectedRevision=${expectedRevision}` : ''
  await requestRestApi(
    `${branchBasePath()}/annotations/${encodeURIComponent(scopeId)}/${encodeURIComponent(annotationId)}${query}`,
    {
      method: 'DELETE',
      operatorName: authorName,
      expectedRevision: expectedRevision ?? null,
    },
  )
  annotationRevisions.delete(recordKey('ann', scopeId, annotationId))
}

// --- 测试用例 ---

type RestTestCase = PrototypeTestCase & { revision?: number }

export async function restGetTestCasesManifest(): Promise<AnnotationManifest> {
  return requestRestApi<AnnotationManifest>(`${branchBasePath()}/test-cases/manifest`)
}

export async function restListTestCases(
  scopeId?: string,
): Promise<{ value: PrototypeTestCase[]; sha: string; legacy: boolean; revisions: Record<string, number> }> {
  const query = scopeId ? `?scopeId=${encodeURIComponent(scopeId)}` : ''
  const data = await requestRestApi<{ items: RestTestCase[] }>(`${branchBasePath()}/test-cases${query}`)
  const revisions: Record<string, number> = {}
  const items = (data.items ?? []).map((item) => {
    if (typeof item.revision === 'number') {
      revisions[item.id] = item.revision
    }
    const { revision: _rev, ...clean } = item
    return clean as PrototypeTestCase
  })
  const revSummary = (data.items ?? []).map((item) => `${item.id}:${item.revision ?? 0}`).join(',')
  return { value: items, sha: revSummary, legacy: false, revisions }
}

/** 仅在响应未被编辑态或更新请求淘汰后，才提交服务端基线版本号。 */
export function commitRestTestCaseRevisions(revisions: Record<string, number>) {
  Object.entries(revisions).forEach(([id, rev]) => {
    testCaseRevisions.set(recordKey('tc', '', id), rev)
  })
}

export async function restCreateTestCase(item: PrototypeTestCase, authorName: string): Promise<PrototypeTestCase> {
  const created = await requestRestApi<RestTestCase>(`${branchBasePath()}/test-cases`, {
    method: 'POST',
    operatorName: authorName,
    body: {
      id: item.id,
      screenId: item.screenId,
      stateId: item.stateId ?? null,
      module: item.module,
      testItem: item.testItem,
      testPoint: item.testPoint,
      preconditions: item.preconditions,
      steps: item.steps,
      expectedResult: item.expectedResult,
      actualResult: item.actualResult,
      authorName,
    },
  })
  if (typeof created.revision === 'number') {
    testCaseRevisions.set(recordKey('tc', '', created.id), created.revision)
  }
  const { revision: _rev, ...clean } = created
  return clean as PrototypeTestCase
}

export async function restUpdateTestCase(item: PrototypeTestCase, authorName: string): Promise<PrototypeTestCase> {
  const expectedRevision = testCaseRevisions.get(recordKey('tc', '', item.id))
  if (!expectedRevision) throw new Error('测试用例版本基线缺失，请先刷新后重试')
  const updated = await requestRestApi<RestTestCase>(`${branchBasePath()}/test-cases/${encodeURIComponent(item.id)}`, {
    method: 'PUT',
    operatorName: authorName,
    expectedRevision,
    body: {
      expectedRevision,
      id: item.id,
      screenId: item.screenId,
      stateId: item.stateId ?? null,
      module: item.module,
      testItem: item.testItem,
      testPoint: item.testPoint,
      preconditions: item.preconditions,
      steps: item.steps,
      expectedResult: item.expectedResult,
      actualResult: item.actualResult,
      authorName,
    },
  })
  if (typeof updated.revision === 'number') {
    testCaseRevisions.set(recordKey('tc', '', updated.id), updated.revision)
  }
  const { revision: _rev, ...clean } = updated
  return clean as PrototypeTestCase
}

export async function restDeleteTestCase(id: string, authorName: string): Promise<void> {
  const expectedRevision = testCaseRevisions.get(recordKey('tc', '', id))
  const query = expectedRevision ? `?expectedRevision=${expectedRevision}` : ''
  await requestRestApi(`${branchBasePath()}/test-cases/${encodeURIComponent(id)}${query}`, {
    method: 'DELETE',
    operatorName: authorName,
    expectedRevision: expectedRevision ?? null,
  })
  testCaseRevisions.delete(recordKey('tc', '', id))
}

// --- 流程编排 ---

export async function restGetFlows(): Promise<{ value: { version?: string; flows?: MainFlow[] }; sha: string; legacy: boolean } | null> {
  const data = await requestRestApi<{ exists: boolean; revision: number | null; version: string; flows: MainFlow[] }>(
    `${branchBasePath()}/flows`,
  )
  if (!data.exists) return null
  return {
    value: { version: data.version, flows: data.flows ?? [] },
    sha: data.revision !== null ? String(data.revision) : '',
    legacy: false,
  }
}

export async function restPutFlows(
  authorName: string,
  flows: MainFlow[],
  expectedRevision?: string | number | null,
): Promise<{ value: { version?: string; flows?: MainFlow[] }; sha: string; legacy: boolean }> {
  const rev = parseRevisionNumber(expectedRevision)
  const data = await requestRestApi<{ revision: number; version: string; flows: MainFlow[] }>(`${branchBasePath()}/flows`, {
    method: 'PUT',
    operatorName: authorName,
    expectedRevision: rev,
    body: {
      expectedRevision: rev,
      authorName,
      version: '1.0.0',
      flows,
    },
  })
  return {
    value: { version: data.version, flows: data.flows ?? [] },
    sha: String(data.revision),
    legacy: false,
  }
}

// --- Bug 版本与工单 ---

type RestBugVersion = BugReportVersion & {
  unresolvedCount?: number
  totalCount?: number
  createdBy?: string
  createdAt?: string
}

export async function restListBugVersions(): Promise<BugReportVersion[]> {
  const data = await requestRestApi<{ items: RestBugVersion[] }>(
    `${branchBasePath()}/bug-versions`,
  )
  return (data.items ?? []).map((item) => ({
    id: item.id,
    name: item.name,
  }))
}

export async function restCreateBugVersion(name: string, authorName: string): Promise<BugReportVersion> {
  const created = await requestRestApi<RestBugVersion>(`${branchBasePath()}/bug-versions`, {
    method: 'POST',
    operatorName: authorName,
    body: { name, authorName },
  })
  return {
    id: created.id,
    name: created.name,
  }
}

export async function restListBugs(versionId: string): Promise<{ items: ProductBug[]; version: BugReportVersion }> {
  const data = await requestRestApi<{ version: BugReportVersion; items: ProductBug[] }>(
    `${branchBasePath()}/bug-versions/${encodeURIComponent(versionId)}/bugs?all=true`,
  )
  return {
    version: data.version,
    items: data.items ?? [],
  }
}

export async function restCreateBug(
  versionId: string,
  payload: {
    title: string
    type: ProductBug['type']
    severity: ProductBug['severity']
    sourceSide: ProductBug['sourceSide']
    sourceSideVersion?: string
    ownerRoles: ProductBug['ownerRoles']
    description: string
    reporterName: string
    attachments: ProductBugAttachment[]
  },
): Promise<ProductBug> {
  return requestRestApi<ProductBug>(`${branchBasePath()}/bug-versions/${encodeURIComponent(versionId)}/bugs`, {
    method: 'POST',
    operatorName: payload.reporterName,
    body: {
      title: payload.title,
      type: payload.type,
      severity: payload.severity,
      sourceSide: payload.sourceSide,
      sourceSideVersion: payload.sourceSideVersion || null,
      ownerRole: payload.ownerRoles[0],
      ownerRoles: payload.ownerRoles,
      status: '待处理',
      description: payload.description,
      reporterName: payload.reporterName,
      fixerName: null,
      attachments: payload.attachments,
    },
  })
}

export async function restUpdateBug(
  versionId: string,
  bugUid: string,
  payload: {
    expectedRevision: number
    id?: string
    title: string
    type: ProductBug['type']
    severity: ProductBug['severity']
    sourceSide: ProductBug['sourceSide']
    sourceSideVersion?: string
    ownerRoles: ProductBug['ownerRoles']
    description: string
    reporterName: string
    fixerName?: string
    attachments: ProductBugAttachment[]
  },
  operatorName: string,
): Promise<ProductBug> {
  return requestRestApi<ProductBug>(
    `${branchBasePath()}/bug-versions/${encodeURIComponent(versionId)}/bugs/${encodeURIComponent(bugUid)}`,
    {
      method: 'PUT',
      operatorName,
      expectedRevision: payload.expectedRevision,
      body: {
        expectedRevision: payload.expectedRevision,
        id: payload.id ?? null,
        title: payload.title,
        type: payload.type,
        severity: payload.severity,
        sourceSide: payload.sourceSide,
        sourceSideVersion: payload.sourceSideVersion || null,
        ownerRole: payload.ownerRoles[0],
        ownerRoles: payload.ownerRoles,
        description: payload.description,
        reporterName: payload.reporterName,
        fixerName: payload.fixerName || null,
        attachments: payload.attachments,
      },
    },
  )
}

export async function restChangeBugStatus(
  versionId: string,
  bugUid: string,
  payload: {
    expectedRevision: number
    toStatus: ProductBug['status']
    operatorName: string
    fixerName?: string
    note?: string
    attachments: ProductBugAttachment[]
  },
): Promise<ProductBug> {
  return requestRestApi<ProductBug>(
    `${branchBasePath()}/bug-versions/${encodeURIComponent(versionId)}/bugs/${encodeURIComponent(bugUid)}/status`,
    {
      method: 'POST',
      operatorName: payload.operatorName,
      expectedRevision: payload.expectedRevision,
      body: {
        expectedRevision: payload.expectedRevision,
        toStatus: payload.toStatus,
        operatorName: payload.operatorName,
        fixerName: payload.fixerName || null,
        note: payload.note || null,
        attachments: payload.attachments,
      },
    },
  )
}

export async function restDeleteBug(
  versionId: string,
  bugUid: string,
  expectedRevision: number | undefined,
  operatorName: string,
  deleteCode: string,
): Promise<void> {
  const query = expectedRevision ? `?expectedRevision=${expectedRevision}` : ''
  await requestRestApi(
    `${branchBasePath()}/bug-versions/${encodeURIComponent(versionId)}/bugs/${encodeURIComponent(bugUid)}${query}`,
    {
      method: 'DELETE',
      operatorName,
      expectedRevision: expectedRevision ?? null,
      bugDeleteCode: deleteCode,
    },
  )
}

// --- 图片附件上传（优先预签名直传，未配置 OSS 时自动走后端本地上传代理） ---

interface PresignResponse {
  uploadUrl: string
  method: string
  fields: Record<string, string>
  objectKey: string
  url: string
}

interface LocalUploadResponse {
  objectKey: string
  url: string
}

export async function restUploadImage(fileName: string, file: Blob, purpose: 'bug' | 'bug-history' = 'bug'): Promise<{ objectKey: string; url: string }> {
  const ctx = getCollaborationContext()
  let presign: PresignResponse | null = null
  try {
    presign = await requestRestApi<PresignResponse>(`${ctx.apiBaseUrl}/uploads/presign`, {
      method: 'POST',
      body: {
        projectId: ctx.projectId,
        branchKey: ctx.branchKey,
        purpose,
        fileName: fileName || 'image.png',
        mimeType: file.type || 'image/png',
        size: file.size,
      },
    })
  } catch (error) {
    const msg = error instanceof Error ? error.message : ''
    if (!msg.includes('未配置 OSS')) throw error
  }

  if (presign) {
    const ossForm = new FormData()
    Object.entries(presign.fields ?? {}).forEach(([k, v]) => ossForm.set(k, v))
    ossForm.set('file', file, fileName || 'image.png')
    const ossRes = await fetch(presign.uploadUrl, { method: presign.method || 'POST', body: ossForm })
    if (!ossRes.ok) throw new Error(`OSS 预签名直传失败：HTTP ${ossRes.status}`)
    return { objectKey: presign.objectKey, url: presign.url }
  }

  // 后端未开启 OSS 预签名时，走 /api/v1/uploads 本地磁盘存储
  const form = new FormData()
  form.set('projectId', ctx.projectId)
  form.set('branchKey', ctx.branchKey)
  form.set('file', file, fileName || 'image.png')
  const uploaded = await requestRestApi<LocalUploadResponse>(`${ctx.apiBaseUrl}/uploads`, {
    method: 'POST',
    body: form,
  })
  const normalizedUrl = ctx.apiBaseUrl.startsWith('/')
    ? `${ctx.apiBaseUrl}/uploads/${uploaded.objectKey}`
    : uploaded.url
  return { objectKey: uploaded.objectKey, url: normalizedUrl }
}
