<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Minus, Plus, RotateCcw, X } from '@lucide/vue'
import { usePanZoom } from '../../prototype/usePanZoom'
import type { ProductBugAttachment } from './types'

const props = defineProps<{
  attachments: ProductBugAttachment[]
  index: number
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  'update:index': [index: number]
}>()

const closeButton = ref<HTMLButtonElement | null>(null)
let triggerEl: HTMLElement | null = null
const { zoom, offset, drag, reset, changeZoom, startDrag, moveDrag, stopDrag } = usePanZoom({
  initialZoom: 1, minZoom: 0.5, maxZoom: 4, step: 0.25, requireZoomedToPan: true,
})

const activeAttachment = computed(() => (props.open ? props.attachments[props.index] ?? null : null))

watch(() => props.open, (isOpen) => {
  if (isOpen) {
    triggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null
    reset()
    void nextTick(() => closeButton.value?.focus({ preventScroll: true }))
  } else {
    drag.value = null
    const trigger = triggerEl
    triggerEl = null
    if (trigger) void nextTick(() => trigger.focus({ preventScroll: true }))
  }
})

watch(() => props.index, () => reset())

function step(direction: number) {
  const next = props.index + direction
  if (next >= 0 && next < props.attachments.length) emit('update:index', next)
}

function handleKeydown(event: KeyboardEvent) {
  if (!activeAttachment.value) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    event.stopPropagation()
    step(event.key === 'ArrowLeft' ? -1 : 1)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', handleKeydown, true))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown, true))
</script>

<template>
  <div v-if="activeAttachment" class="bug-image-preview-backdrop" @click.self="emit('close')">
    <section class="bug-image-preview-dialog" role="dialog" aria-label="截图预览">
      <div class="bug-image-preview-toolbar">
        <p>{{ activeAttachment.name }}</p>
        <span>{{ index + 1 }} / {{ attachments.length }}</span>
        <div class="bug-image-preview-controls">
          <button type="button" aria-label="缩小图片" title="缩小图片" :disabled="zoom <= 0.5" @click="changeZoom(-1)"><Minus class="h-4 w-4" /></button>
          <span>{{ Math.round(zoom * 100) }}%</span>
          <button type="button" aria-label="放大图片" title="放大图片" :disabled="zoom >= 4" @click="changeZoom(1)"><Plus class="h-4 w-4" /></button>
          <button type="button" aria-label="重置缩放" title="重置缩放" @click="reset"><RotateCcw class="h-4 w-4" /></button>
          <button ref="closeButton" type="button" aria-label="关闭图片预览" title="关闭图片预览" @click="emit('close')"><X class="h-5 w-5" /></button>
        </div>
      </div>
      <div class="bug-image-preview-stage" @wheel.prevent="changeZoom($event.deltaY < 0 ? 1 : -1)" @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="stopDrag" @pointercancel="stopDrag" @lostpointercapture="stopDrag">
        <button v-if="attachments.length > 1" class="bug-image-preview-nav is-previous" type="button" aria-label="上一张截图" title="上一张截图" :disabled="index === 0" @click="step(-1)"><ChevronLeft class="h-5 w-5" /></button>
        <img :src="activeAttachment.url" :alt="activeAttachment.name" draggable="false" :class="{ 'is-draggable': zoom > 1, 'is-dragging': drag }" :style="{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }" />
        <button v-if="attachments.length > 1" class="bug-image-preview-nav is-next" type="button" aria-label="下一张截图" title="下一张截图" :disabled="index === attachments.length - 1" @click="step(1)"><ChevronRight class="h-5 w-5" /></button>
      </div>
    </section>
  </div>
</template>
