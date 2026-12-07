import type { AnnotationManifest, CollaborationManifestScreen } from '../types/prototype'
import type { RemotePayload } from './annotationClient'
import { jsonValuesEqual } from './collaborationPolicy'
import { readScopedCollaborationCache, writeScopedCollaborationCache } from './collaborationStore'
import { CollaborationConflictError } from './giteeContents.mjs'

export type ScopedKind = 'annotations' | 'pageDescriptions' | 'testCases'

/** 更新指定 scope 的本地 manifest 快照并重算所属页面汇总计数。 */
export function buildScopedManifest(
  existing: AnnotationManifest | null,
  projectId: string,
  screenId: string,
  scopeId: string,
  entry: Omit<CollaborationManifestScreen, 'updatedAt'> & { updatedAt?: string },
  scopeIdsForScreen: string[],
): AnnotationManifest {
  const now = entry.updatedAt ?? new Date().toISOString()
  const base: AnnotationManifest = existing ?? { projectId, updatedAt: now, scopes: {}, screens: {} }
  const scopes: Record<string, CollaborationManifestScreen> = {
    ...(base.scopes ?? {}),
    [scopeId]: { ...entry, updatedAt: now },
  }
  const total = scopeIdsForScreen.reduce((sum, id) => sum + (scopes[id]?.count ?? 0), 0)
  return {
    ...base,
    scopes,
    screens: { ...base.screens, [screenId]: { count: total, updatedAt: now } },
    updatedAt: now,
  }
}

export interface VerifyScopeManifestOptions<TRemote, TCached> {
  kind: ScopedKind
  scopeId: string
  saved: RemotePayload<TRemote>
  canonical: TCached
  previousLastSyncAt: string | null
  manifest: AnnotationManifest
  saveManifest: (manifest: AnnotationManifest) => Promise<RemotePayload<AnnotationManifest> | null>
  reloadScope: () => Promise<RemotePayload<TRemote> | null>
  missingManifestError: string
  conflictError: string
  onBeforeManifest?: () => void
}

/** 正文写入后同步 manifest，并再次回读正文验证未被并发覆盖。 */
export async function syncAndVerifyScopeManifest<TRemote, TCached>(
  options: VerifyScopeManifestOptions<TRemote, TCached>,
): Promise<{ manifest: AnnotationManifest; syncedAt: string }> {
  const { kind, scopeId, saved, canonical, previousLastSyncAt, manifest, saveManifest, reloadScope, missingManifestError, conflictError, onBeforeManifest } = options
  // 正文已保存而索引未完成时先保留 pending，并用 saved.sha 更新重试基线。
  writeScopedCollaborationCache(kind, scopeId, canonical, saved.sha, previousLastSyncAt, 'pending', undefined, saved.sha)
  onBeforeManifest?.()
  const savedManifest = await saveManifest(manifest)
  if (!savedManifest) throw new Error(missingManifestError)
  const verified = await reloadScope()
  if (!verified || verified.sha !== saved.sha || !jsonValuesEqual(verified.value, saved.value)) {
    throw new CollaborationConflictError(conflictError)
  }
  const syncedAt = new Date().toISOString()
  writeScopedCollaborationCache(kind, scopeId, canonical, saved.sha, syncedAt, 'synced')
  return { manifest: savedManifest.value, syncedAt }
}

/** 统一 scoped 协作实体失败时的本地缓存降级写入。 */
export function markScopedRefreshError<T>(kind: ScopedKind, scopeId: string, error: unknown, fallbackMessage: string) {
  const cached = readScopedCollaborationCache<T>(kind).scopes[scopeId]
  const message = error instanceof Error ? error.message : fallbackMessage
  if (cached) {
    writeScopedCollaborationCache(
      kind,
      scopeId,
      cached.value,
      cached.revision,
      cached.lastRemoteSyncAt,
      cached.status === 'pending' ? 'pending' : 'stale',
      message,
    )
  }
  return { cached, message }
}
