import { getCollaborationContext } from '../../prototype/collaborationStore'
import { restUploadImage } from '../../prototype/restApiClient'

const OSS_PREVIEW_PROCESS = 'x-oss-process=image/resize,w_240/quality,q_75'

export function ossUploadEnabled() {
  return getCollaborationContext().remoteWritable
}

export function ossPreviewUrl(url: string) {
  if (!url) return url
  if (url.includes('/api/v1/uploads/')) {
    return /[?&]w=\d+/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}w=240`
  }
  if (!/^https?:\/\//i.test(url)) return url
  return `${url}${url.includes('?') ? '&' : '?'}${OSS_PREVIEW_PROCESS}`
}

export async function uploadImageToOss(_objectKey: string, file: Blob, fileName = 'image.png', purpose: 'bug' | 'bug-history' = 'bug') {
  return restUploadImage(fileName, file, purpose)
}
