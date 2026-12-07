import type { CollaborationCacheEntry, CollaborationCacheSnapshot, CollaborationCacheStatus, CollaborationDataKind, ScopedCollaborationCacheSnapshot } from '../types/prototype'
import { collaborationBranchKey, collaborationCacheKey, upsertScopedCache, withoutScopedCache } from './collaborationPolicy'
import { getPrototypeRuntime } from '../core/productAdapter'

const CACHE_SCHEMA_VERSION = 3 as const
const sessionCache = new Map<string, string | null>()
type FileCacheKind = CollaborationDataKind | 'bugs' | 'bug-versions' | `bugs:${string}`

function storage() {
  if (typeof window === 'undefined') return null
  return window.localStorage
}

function readStored(key: string) {
  if (sessionCache.has(key)) return sessionCache.get(key) ?? null
  try {
    return storage()?.getItem(key) ?? null
  } catch {
    return null
  }
}

function readParsedStorage<T>(key: string): T | null {
  try {
    return JSON.parse(readStored(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

function writeStored<T extends { persistence?: 'persistent' | 'session' }>(key: string, value: T) {
  value.persistence = 'persistent'
  try {
    const target = storage()
    if (!target) throw new Error('浏览器存储不可用')
    target.setItem(key, JSON.stringify(value))
    sessionCache.delete(key)
  } catch {
    value.persistence = 'session'
    sessionCache.set(key, JSON.stringify(value))
    console.warn('⚠️ [协作缓存] 浏览器存储不可用，修改仅保留在本次会话，刷新后可能丢失')
  }
  return value
}

function resolveBaseRevision(
  status: CollaborationCacheStatus,
  revision: string | null,
  baseRevision?: string | null,
  previous?: { status?: CollaborationCacheStatus; baseRevision?: string | null; revision?: string | null },
) {
  if (status !== 'pending') return revision
  if (baseRevision !== undefined) return baseRevision
  if (previous?.status === 'pending') return previous.baseRevision !== undefined ? previous.baseRevision : previous.revision ?? null
  return revision
}

export interface CollaborationContext {
  provider: string
  apiBaseUrl: string
  owner: string
  repo: string
  remoteBranch: string
  projectId: string
  codeBranch: string
  branchKey: string
  token: string
  remoteReadable: boolean
  remoteWritable: boolean
  unavailableReason: string
}

export function getCollaborationContext(): CollaborationContext {
  const config = getPrototypeRuntime().collaboration ?? {}
  const provider = config.provider?.trim() ?? ''
  const apiBaseUrl = (config.apiBaseUrl?.trim() || '/api/v1').replace(/\/+$/, '')
  const owner = config.owner?.trim() ?? ''
  const repo = config.repo?.trim() ?? ''
  const token = config.token?.trim() ?? ''
  const codeBranch = config.codeBranch?.trim() ?? ''
  const isRest = provider === 'rest'
  const missingConnection = isRest ? false : (provider !== 'gitee' || !owner || !repo || !token)
  const missingBranch = !codeBranch
  return {
    provider,
    apiBaseUrl,
    owner,
    repo,
    token,
    remoteBranch: config.remoteBranch?.trim() || 'master',
    projectId: config.projectId?.trim() || 'prototype-core',
    codeBranch,
    branchKey: codeBranch ? collaborationBranchKey(codeBranch) : 'unknown',
    remoteReadable: !missingConnection && !missingBranch,
    remoteWritable: !missingConnection && !missingBranch,
    unavailableReason: missingBranch ? '无法识别代码分支，当前无法推送' : missingConnection ? 'Gitee 未配置，当前无法推送' : '',
  }
}

export function collaborationContextStorageKey(kind: string) {
  const context = getCollaborationContext()
  const namespace = context.provider === 'rest'
    ? [context.provider, context.apiBaseUrl, 'rest', context.projectId, context.branchKey]
    : [context.provider || 'local', context.owner || 'none', context.repo || 'none', context.remoteBranch, context.projectId, context.branchKey]
  return collaborationCacheKey(namespace, kind)
}

export function readCollaborationCache<T>(kind: FileCacheKind): CollaborationCacheSnapshot<T> | null {
  const value = readParsedStorage<CollaborationCacheSnapshot<T>>(collaborationContextStorageKey(kind))
  return value?.schemaVersion === CACHE_SCHEMA_VERSION && 'value' in value ? value : null
}

export function writeCollaborationCache<T>(
  kind: FileCacheKind,
  value: T,
  revision: string | null,
  lastRemoteSyncAt: string | null,
  status: CollaborationCacheStatus = lastRemoteSyncAt ? 'synced' : 'pending',
  error?: string,
  baseRevision?: string | null,
) {
  const previous = readCollaborationCache<T>(kind)
  const snapshot: CollaborationCacheSnapshot<T> = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    value,
    revision,
    cachedAt: new Date().toISOString(),
    lastRemoteSyncAt,
    status,
    baseRevision: resolveBaseRevision(status, revision, baseRevision, previous ?? undefined),
    ...(error ? { error } : {}),
  }
  return writeStored(collaborationContextStorageKey(kind), snapshot)
}

export function migrateFileCollaborationCache<T>(kind: 'flows' | 'bugs'): CollaborationCacheSnapshot<T> | null {
  const current = readCollaborationCache<T>(kind)
  if (current) return current
  const legacy = readParsedStorage<unknown>(collaborationContextStorageKey(kind))
  const value = kind === 'bugs' && Array.isArray(legacy)
    ? legacy as T
    : legacy && typeof legacy === 'object' && (legacy as { schemaVersion?: number }).schemaVersion === 2
      ? (legacy as { value: T }).value
      : null
  return value === null ? null : writeCollaborationCache(kind, value, null, null, 'stale')
}

export function readLegacyCollaborationCache<T>(kind: CollaborationDataKind | 'bugs') {
  const value = readParsedStorage<{ schemaVersion?: number; value?: T; revision?: string | null; lastRemoteSyncAt?: string | null }>(collaborationContextStorageKey(kind))
  return value?.schemaVersion === 2 && 'value' in value ? value : null
}

export function readScopedCollaborationCache<T>(kind: 'annotations' | 'pageDescriptions' | 'testCases'): ScopedCollaborationCacheSnapshot<T> {
  const value = readParsedStorage<ScopedCollaborationCacheSnapshot<T>>(collaborationContextStorageKey(kind))
  if (value?.schemaVersion === CACHE_SCHEMA_VERSION && value.scopes && !('value' in value)) {
    Object.values(value.scopes).forEach((entry) => { entry.persistence = value.persistence ?? 'persistent' })
    return value
  }
  return { schemaVersion: CACHE_SCHEMA_VERSION, scopes: {} }
}

export function replaceScopedCollaborationCache<T>(kind: 'annotations' | 'pageDescriptions' | 'testCases', scopes: Record<string, CollaborationCacheEntry<T>>) {
  const snapshot: ScopedCollaborationCacheSnapshot<T> = { schemaVersion: CACHE_SCHEMA_VERSION, scopes }
  writeStored(collaborationContextStorageKey(kind), snapshot)
  return snapshot
}

export function writeScopedCollaborationCache<T>(
  kind: 'annotations' | 'pageDescriptions' | 'testCases',
  scopeId: string,
  value: T,
  revision: string | null,
  lastRemoteSyncAt: string | null,
  status: CollaborationCacheStatus = lastRemoteSyncAt ? 'synced' : 'pending',
  error?: string,
  baseRevision?: string | null,
) {
  const key = collaborationContextStorageKey(kind)
  const snapshot = readScopedCollaborationCache<T>(kind)
  const next = upsertScopedCache(snapshot, scopeId, {
    value,
    revision,
    cachedAt: new Date().toISOString(),
    lastRemoteSyncAt,
    status,
    baseRevision: resolveBaseRevision(status, revision, baseRevision, snapshot.scopes[scopeId]),
    ...(error ? { error } : {}),
  })
  writeStored(key, next)
  next.scopes[scopeId].persistence = next.persistence
  if (sessionCache.has(key)) sessionCache.set(key, JSON.stringify(next))
  return next.scopes[scopeId]
}

export function removeScopedCollaborationCache(kind: 'annotations' | 'pageDescriptions' | 'testCases', scopeId: string) {
  const snapshot = withoutScopedCache(readScopedCollaborationCache(kind), scopeId)
  writeStored(collaborationContextStorageKey(kind), snapshot)
}
