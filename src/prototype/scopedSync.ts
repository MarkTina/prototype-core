import type { AnnotationManifest, CollaborationManifestScreen } from '../types/prototype'
import { readScopedCollaborationCache, writeScopedCollaborationCache } from './collaborationStore'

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
