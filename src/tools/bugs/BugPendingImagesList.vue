<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import { formatFileSize, type PendingBugImage } from './useImageUploadQueue'

defineProps<{
  images: PendingBugImage[]
  disabled?: boolean
  showOriginalSize?: boolean
  removeAriaLabel?: string
  disableWhenUploading?: boolean
}>()

const emit = defineEmits<{ remove: [id: string] }>()
</script>

<template>
  <div v-if="images.length" class="bug-pending-images">
    <article v-for="image in images" :key="image.id" :class="`is-${image.status}`">
      <img :src="image.previewUrl" :alt="image.name" />
      <div>
        <b>{{ image.name }}</b>
        <span>
          {{ formatFileSize(image.size) }}
          <template v-if="showOriginalSize && image.originalSize !== image.size">
            / 原图 {{ formatFileSize(image.originalSize) }}
          </template>
        </span>
        <small v-if="image.error">{{ image.error }}</small>
      </div>
      <button
        type="button"
        :aria-label="removeAriaLabel"
        :disabled="disabled || (disableWhenUploading && image.status === 'uploading')"
        @click="emit('remove', image.id)"
      >
        <Trash2 class="h-4 w-4" />
      </button>
    </article>
  </div>
</template>
