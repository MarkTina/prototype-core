import { ref, type Ref } from 'vue'
import { ossUploadEnabled, uploadImageToOss } from './ossClient'
import type { ProductBugAttachment } from './types'

export const MAX_PENDING_IMAGES = 10

export interface PendingBugImage {
  id: string
  name: string
  file: Blob
  previewUrl: string
  mimeType: string
  size: number
  originalSize: number
  status: 'ready' | 'uploading' | 'uploaded' | 'error'
  error?: string
  uploadedAttachment?: ProductBugAttachment
}

export function formatFileSize(value: number) {
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)}MB`
  return `${Math.max(1, Math.round(value / 1024))}KB`
}

function imageObjectKey(scopeId: string, image: PendingBugImage) {
  const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
  const stem = (image.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'image').slice(0, 48)
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(image.name)
  const ext = extMatch ? extMatch[1].toLowerCase()
    : image.mimeType === 'image/jpeg' ? 'jpg'
      : image.mimeType === 'image/webp' ? 'webp'
        : 'png'
  return `bugs/${scopeId}/${timestamp}-${image.id}-${stem}.${ext}`
}

export function useImageUploadQueue(options: {
  maxCount?: number
  existingCount?: () => number
  isLocked?: () => boolean
  requireOssBeforeAdd?: boolean
  ossDisabledMessage?: string
  overLimitMessage: string
  onRemoveUploaded?: (attachment: ProductBugAttachment) => void
  onPreparingChange?: (delta: number) => void
}) {
  const maxCount = options.maxCount ?? MAX_PENDING_IMAGES
  const images = ref<PendingBugImage[]>([]) as Ref<PendingBugImage[]>
  const notice = ref('')
  const ossReady = ossUploadEnabled()

  async function addFiles(files: File[]) {
    if (options.isLocked?.()) return
    options.onPreparingChange?.(1)
    try {
      notice.value = ''
      if (options.requireOssBeforeAdd && !ossReady) {
        notice.value = options.ossDisabledMessage ?? '未配置图片上传服务'
        return
      }
      const imageFiles = files.filter((file) => file.type.startsWith('image/'))
      if (!imageFiles.length) return
      const existing = options.existingCount?.() ?? 0
      const available = maxCount - images.value.length - existing
      if (available <= 0) {
        notice.value = options.overLimitMessage
        return
      }
      for (const file of imageFiles.slice(0, available)) {
        if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
          notice.value = '仅支持 png、jpg、jpeg、webp 图片'
          continue
        }
        const previewUrl = URL.createObjectURL(file)
        if (images.value.length + (options.existingCount?.() ?? 0) >= maxCount) {
          URL.revokeObjectURL(previewUrl)
          notice.value = `已达到 ${maxCount} 张图片上限`
          break
        }
        const uid = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`
        images.value = [
          ...images.value,
          {
            id: `pending-image-${uid}`,
            name: file.name || `clipboard-${Date.now()}.png`,
            file,
            previewUrl,
            mimeType: file.type === 'image/jpg' ? 'image/jpeg' : file.type,
            size: file.size,
            originalSize: file.size,
            status: 'ready',
          },
        ]
      }
      if (imageFiles.length > available) notice.value = `已达到 ${maxCount} 张图片上限`
    } finally {
      options.onPreparingChange?.(-1)
    }
  }

  function handleInput(event: Event) {
    const input = event.target as HTMLInputElement
    void addFiles(Array.from(input.files ?? []))
    input.value = ''
  }

  function handlePaste(event: ClipboardEvent) {
    const files = Array.from(event.clipboardData?.items ?? [])
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file))
    if (!files.length) return
    event.preventDefault()
    void addFiles(files)
  }

  function remove(id: string) {
    if (options.isLocked?.()) return
    const target = images.value.find((item) => item.id === id)
    if (target) URL.revokeObjectURL(target.previewUrl)
    if (target?.uploadedAttachment) options.onRemoveUploaded?.(target.uploadedAttachment)
    images.value = images.value.filter((item) => item.id !== id)
  }

  function clear(clearNotice = false) {
    images.value.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    images.value = []
    if (clearNotice) notice.value = ''
  }

  async function uploadAll(scopeId: string, uploaderName: string, purpose: 'bug' | 'bug-history' = 'bug') {
    if (!images.value.length) return []
    if (!ossReady) throw new Error('缺少图片上传配置，无法上传图片')
    const attachments: ProductBugAttachment[] = []
    for (const image of images.value) {
      if (image.uploadedAttachment) {
        attachments.push(image.uploadedAttachment)
        continue
      }
      image.status = 'uploading'
      image.error = ''
      try {
        const uploaded = await uploadImageToOss(imageObjectKey(scopeId, image), image.file, image.name, purpose)
        image.status = 'uploaded'
        image.uploadedAttachment = {
          id: `att-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          name: image.name,
          objectKey: uploaded.objectKey,
          url: uploaded.url,
          mimeType: image.mimeType,
          size: image.size,
          originalSize: image.originalSize,
          uploaderName,
          createdAt: new Date().toISOString(),
        }
        attachments.push(image.uploadedAttachment)
      } catch (error) {
        image.status = 'error'
        image.error = error instanceof Error ? error.message : '上传失败'
        throw error
      }
    }
    return attachments
  }

  return { images, notice, addFiles, handleInput, handlePaste, remove, clear, uploadAll }
}
