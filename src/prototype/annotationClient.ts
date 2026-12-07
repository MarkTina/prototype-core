import type {
  AnnotationManifest,
  MainFlow,
  PrototypeAnnotation,
  PrototypePageDescription,
  PrototypeTestCase,
} from '../types/prototype'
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

export { CollaborationConflictError } from './collaborationPolicy'

export type AnnotationOperation = '新增' | '编辑' | '删除'
export type TestCaseOperation = '新增' | '编辑' | '删除'

export interface RemotePayload<T> {
  value: T
  sha: string
  legacy: boolean
  revisions?: Record<string, number>
}

export const loadRemoteAnnotationManifest = async (): Promise<RemotePayload<AnnotationManifest> | null> => ({
  value: await restGetAnnotationsManifest(),
  sha: '',
  legacy: false,
})

export const loadRemoteScreenAnnotations = (scopeId: string): Promise<RemotePayload<PrototypeAnnotation[]> | null> =>
  restListAnnotations(scopeId)

export const loadRemotePageDescriptionManifest = async (): Promise<RemotePayload<AnnotationManifest> | null> => ({
  value: await restGetPageDescriptionManifest(),
  sha: '',
  legacy: false,
})

export const loadRemotePageDescription = (scopeId: string): Promise<RemotePayload<PrototypePageDescription> | null> =>
  restGetPageDescription(scopeId)

export const saveRemotePageDescription = (
  scopeId: string,
  authorName: string,
  value: PrototypePageDescription,
  expectedRevision?: string | null,
) => restPutPageDescription(scopeId, authorName, value, expectedRevision)

export const loadRemoteTestCaseManifest = async (): Promise<RemotePayload<AnnotationManifest> | null> => ({
  value: await restGetTestCasesManifest(),
  sha: '',
  legacy: false,
})

export const loadRemoteTestCases = (scopeId?: string): Promise<RemotePayload<PrototypeTestCase[]> | null> =>
  restListTestCases(scopeId)

export const loadRemoteFlows = (): Promise<RemotePayload<{ version?: string; flows?: MainFlow[] }> | null> =>
  restGetFlows()

export const saveRemoteFlows = (authorName: string, flows: MainFlow[], expectedRevision?: string | null) =>
  restPutFlows(authorName, flows, expectedRevision)
