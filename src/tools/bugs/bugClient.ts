import { getCollaborationContext } from '../../prototype/collaborationStore'
import { restCreateBugVersion, restListBugs, restListBugVersions } from '../../prototype/restApiClient'
import { defaultBugVersion, readBugVersionCatalog, type BugReportVersion } from './bugPolicy'
import type { ProductBug } from './types'

export interface BugRemotePayload<T> {
  value: T
  sha: string
  exists: boolean
  legacy: boolean
}

export const isBugRemoteEnabled = () => getCollaborationContext().remoteReadable
export const bugRemoteEnabled = getCollaborationContext().remoteReadable

export async function loadRemoteBugVersions(): Promise<BugRemotePayload<BugReportVersion[]> | null> {
  if (!isBugRemoteEnabled()) return null
  const items = await restListBugVersions()
  return {
    value: readBugVersionCatalog(items.filter((item) => item.id !== defaultBugVersion.id)),
    sha: '',
    exists: true,
    legacy: false,
  }
}

export async function createRemoteBugVersion(operatorName: string, version: BugReportVersion): Promise<BugRemotePayload<BugReportVersion[]>> {
  await restCreateBugVersion(version.name, operatorName)
  const saved = await loadRemoteBugVersions()
  if (!saved) throw new Error('Bug 版本创建后读取失败')
  return saved
}

export async function loadRemoteBugs(versionId = defaultBugVersion.id): Promise<BugRemotePayload<ProductBug[]> | null> {
  if (!isBugRemoteEnabled()) return null
  const res = await restListBugs(versionId)
  return { value: res.items, sha: '', exists: true, legacy: false }
}
